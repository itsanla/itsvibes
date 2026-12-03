// Zoom sendiri, bukan zoom bawaan halaman: ctrl + roda dan cubit trackpad di web, cubit dua jari di HP.
// apply(faktor, x, y) dipanggil dengan faktor perubahan relatif dan titik layar yang harus tetap di tempat.
export function listenZoom(apply: (factor: number, x: number, y: number) => void) {
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no')
  addEventListener(
    'wheel',
    e => {
      if (!e.ctrlKey) return
      e.preventDefault()
      // satu klik roda tetikus (delta besar) = sekitar 20%, cubit trackpad (delta kecil beruntun) mengikuti jari
      const d = Math.abs(e.deltaY) >= 50 ? Math.sign(e.deltaY) * 20 : e.deltaY
      apply(Math.exp(-d * 0.01), e.clientX, e.clientY)
    },
    { passive: false },
  )
  let last = 0
  const span = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
  addEventListener(
    'touchstart',
    e => {
      if (e.touches.length === 2) last = span(e.touches)
    },
    { passive: true },
  )
  addEventListener(
    'touchmove',
    e => {
      if (!last || e.touches.length !== 2) return
      e.preventDefault()
      const t = e.touches
      const now = span(t)
      apply(now / last, (t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2)
      last = now
    },
    { passive: false },
  )
  addEventListener('touchend', e => {
    if (e.touches.length < 2) last = 0
  })
}

// pesan ke aplikasi: WebView Android lewat ReactNativeWebView, web lewat postMessage ke halaman induk (asal yang sama)
export function tell(type: 'open' | 'close') {
  const rn = (window as unknown as { ReactNativeWebView?: { postMessage(m: string): void } }).ReactNativeWebView
  if (rn) rn.postMessage(type)
  else if (parent !== window) parent.postMessage({ iv: type }, location.origin)
}

// tampilan biasa (drawer/sheet): klik isi dokumen, bukan seret atau pilih teks, meminta layar penuh
export function clickToFull(el: HTMLElement) {
  el.classList.add('clickable')
  el.addEventListener('click', () => {
    if (!getSelection()?.toString()) tell('open')
  })
}

// layar penuh: bilah − / persen / + di bawah tengah, ctrl + / ctrl − / ctrl 0, dan Esc menutup.
// Mengembalikan fungsi untuk memperbarui angka persen.
export function fullControls(by: (factor: number) => void, reset: () => void): (ratio: number) => void {
  const el = document.createElement('div')
  el.className = 'zoombar'
  const btn = (text: string, title: string, fn: () => void) => {
    const b = document.createElement('button')
    b.textContent = text
    b.title = title
    b.addEventListener('click', fn)
    el.append(b)
    return b
  }
  btn('−', 'Perkecil', () => by(1 / 1.25))
  const label = btn('100%', 'Ukuran semula', reset)
  btn('+', 'Perbesar', () => by(1.25))
  document.body.append(el)
  addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey
    if (e.key === 'Escape') tell('close')
    else if (mod && (e.key === '=' || e.key === '+')) (e.preventDefault(), by(1.25))
    else if (mod && e.key === '-') (e.preventDefault(), by(1 / 1.25))
    else if (mod && e.key === '0') (e.preventDefault(), reset())
  })
  focus()
  return ratio => {
    label.textContent = `${Math.round(ratio * 100)}%`
  }
}
