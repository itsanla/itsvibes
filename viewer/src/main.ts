// Penampil pdf, docx, pptx, xlsx/xls, dan berkas teks (kode, markdown, log): dibuka di drawer web (iframe) dan di sheet aplikasi Android (WebView).
// docx dan pptx diubah server ke PDF (LibreOffice lewat Gotenberg), pdf dibaca apa adanya; keduanya digambar pdf.js.
// xlsx/xls digambar sebagai lembar kerja (sel, warna, lebar kolom) langsung dari berkasnya.
// Selain itu dibaca sebagai teks dengan pewarnaan sintaks; server menolak berkas biner.
// Parameter lewat fragmen URL (#path=..&cwd=..&token=..&full=1) supaya token tidak terkirim ke server atau tercatat di log proxy.
// full=1: tampilan layar penuh (bilah zoom, Esc menutup); tanpa itu, klik isi dokumen meminta layar penuh ke aplikasi.

const params = new URLSearchParams(location.hash.slice(1))
history.replaceState(null, '', location.pathname)
const file = params.get('path') ?? ''
const cwd = params.get('cwd') ?? ''
const token = params.get('token') ?? ''
const full = params.get('full') === '1'
const root = document.getElementById('root') as HTMLElement

function status(text: string, err = false) {
  root.replaceChildren()
  const p = document.createElement('p')
  p.className = err ? 'status err' : 'status'
  p.textContent = text
  root.append(p)
}

async function request(endpoint: string) {
  const q = new URLSearchParams({ path: file })
  if (cwd) q.set('cwd', cwd)
  const res = await fetch(`${endpoint}?${q}`, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' })
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`)
  return res
}
const get = (endpoint: string) => request(endpoint).then(r => r.arrayBuffer())

async function main() {
  const ext = file.split('.').pop()?.toLowerCase() ?? ''
  if (!file || !token) return status('Berkas tidak disebutkan', true)
  if (ext === 'xlsx' || ext === 'xls') {
    status('Memuat…')
    // library lembar kerja diunduh bersamaan dengan berkasnya
    const [data, sheet] = await Promise.all([get('/api/file'), import('./sheet')])
    return sheet.render(data, ext, root, full)
  }
  if (ext !== 'pdf' && ext !== 'docx' && ext !== 'pptx') {
    status('Memuat…')
    const [res, text] = await Promise.all([request('/api/text'), import('./text')])
    return text.render(await res.arrayBuffer(), file, res.headers.get('x-truncated') === '1', root)
  }
  status(ext === 'pdf' ? 'Memuat…' : 'Menyiapkan dokumen…')
  const [data, pdf] = await Promise.all([get(ext === 'pdf' ? '/api/file' : '/api/preview'), import('./pdf')])
  await pdf.render(data, root, full)
}

main().catch(e => status('Gagal menampilkan berkas: ' + (e instanceof Error ? e.message : String(e)), true))
