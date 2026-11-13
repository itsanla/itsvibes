// Penampil docx, pptx, xlsx/xls: dibuka di drawer web (iframe) dan di sheet aplikasi Android (WebView).
// Berkas dibaca langsung dari Bima setiap kali dibuka, jadi isinya selalu versi terbaru.
// Parameter lewat fragmen URL (#path=..&cwd=..&token=..) supaya token tidak terkirim ke server atau tercatat di log proxy.

const params = new URLSearchParams(location.hash.slice(1))
history.replaceState(null, '', location.pathname)
const file = params.get('path') ?? ''
const cwd = params.get('cwd') ?? ''
const token = params.get('token') ?? ''
const root = document.getElementById('root') as HTMLElement

function status(text: string, err = false) {
  root.replaceChildren()
  const p = document.createElement('p')
  p.className = err ? 'status err' : 'status'
  p.textContent = text
  root.append(p)
}

async function main() {
  const ext = file.split('.').pop()?.toLowerCase() ?? ''
  if (!file || !token) return status('Berkas tidak disebutkan', true)
  status('Memuat…')
  const q = new URLSearchParams({ path: file })
  if (cwd) q.set('cwd', cwd)
  const res = await fetch(`/api/file?${q}`, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' })
  if (!res.ok) return status(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`, true)
  const data = await res.arrayBuffer()
  const box = document.createElement('div')
  root.replaceChildren(box)
  if (ext === 'docx') await (await import('./docx')).render(data, box)
  else if (ext === 'pptx') await (await import('./pptx')).render(data, box)
  else if (ext === 'xlsx' || ext === 'xls') (await import('./xlsx')).render(data, box)
  else status('Format ini belum bisa ditampilkan', true)
}

main().catch(e => status('Gagal menampilkan berkas: ' + (e instanceof Error ? e.message : String(e)), true))
