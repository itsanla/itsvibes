import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist'
import { clickToFull, fullControls, listenZoom } from './zoom'

// alamat worker (nama berkasnya ber-hash) ditulis build.mjs ke viewer.html
GlobalWorkerOptions.workerSrc = document.querySelector<HTMLMetaElement>('meta[name="pdf-worker"]')?.content ?? ''

// Semua halaman disusun ke bawah selebar layar. Kotak tiap halaman langsung dibuat dengan rasio aslinya,
// tapi gambarnya baru digambar saat mendekati layar, jadi dokumen panjang tetap cepat terbuka.
// Zoom (ctrl + roda, cubit trackpad, cubit dua jari di HP) mengubah lebar halaman lalu menggambar ulang supaya tetap tajam.
const MAX_PIXELS = 16_000_000
const MIN = 0.5
const MAX = 5

export async function render(data: ArrayBuffer, root: HTMLElement, full: boolean) {
  const doc = await getDocument({ data }).promise
  const box = document.createElement('div')
  box.className = 'pages'
  const pages: HTMLElement[] = []
  let first = 0
  for (let n = 1; n <= doc.numPages; n++) {
    const vp = (await doc.getPage(n)).getViewport({ scale: 1 })
    const el = document.createElement('div')
    el.className = 'page'
    el.style.aspectRatio = `${vp.width} / ${vp.height}`
    if (n === 1) first = vp.width / vp.height
    el.dataset.n = String(n)
    pages.push(el)
  }
  box.append(...pages)
  root.replaceChildren(box)

  const io = new IntersectionObserver(
    entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        io.unobserve(e.target)
        void draw(doc, e.target as HTMLElement)
      }
    },
    { rootMargin: '150% 0px' },
  )
  for (const el of pages) io.observe(el)

  // ---------- zoom ----------
  // layar penuh: satu halaman pas setinggi layar di tengah; 100% berarti ukuran pas itu
  const fit = full ? Math.min(1, ((innerHeight - 16) * first + 16) / innerWidth) : 1
  let zoom = fit
  box.style.width = `${zoom * 100}%`
  const mid = (z: number) => setZoom(z, innerWidth / 2, innerHeight / 2)
  const label = full ? fullControls(f => mid(zoom * f), () => mid(fit)) : null
  let redraw = 0
  function setZoom(next: number, px: number, py: number) {
    const nz = Math.min(MAX, Math.max(MIN * fit, next))
    if (nz === zoom) return
    const se = document.scrollingElement as HTMLElement
    const cx = se.scrollLeft + px
    const cy = se.scrollTop + py
    const k = nz / zoom
    zoom = nz
    box.style.width = `${zoom * 100}%`
    se.scrollLeft = cx * k - px
    se.scrollTop = cy * k - py
    label?.(zoom / fit)
    // gambar ulang halaman yang sudah tergambar setelah zoom berhenti
    clearTimeout(redraw)
    redraw = window.setTimeout(() => {
      for (const el of pages) {
        if (!el.firstChild) continue
        io.unobserve(el)
        io.observe(el)
      }
    }, 250)
  }

  // zoom sendiri (bukan zoom bawaan halaman) supaya halaman digambar ulang dengan tajam
  listenZoom((f, x, y) => setZoom(zoom * f, x, y))

  if (!full) clickToFull(box)
}

async function draw(doc: PDFDocumentProxy, el: HTMLElement) {
  const page = await doc.getPage(Number(el.dataset.n))
  const base = page.getViewport({ scale: 1 })
  const ratio = Math.min(3, devicePixelRatio || 1)
  let scale = (el.clientWidth * ratio) / base.width
  const area = base.width * base.height * scale * scale
  if (area > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / area)
  const old = el.firstChild as HTMLCanvasElement | null
  // sudah cukup tajam untuk ukuran sekarang
  if (old && Math.abs(old.width - base.width * scale) / old.width < 0.15) return
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  await page.render({ canvas, viewport }).promise
  el.replaceChildren(canvas)
}
