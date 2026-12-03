import hljs from 'highlight.js/lib/common'

// Berkas teks (kode, markdown, log, konfigurasi) dengan nomor baris dan pewarnaan sintaks.
// Bahasa dipilih dari ekstensi atau nama berkas, tidak ditebak dari isinya (lambat dan sering salah).
// Berkas besar ditampilkan polos supaya tetap cepat terbuka.
const HIGHLIGHT_MAX = 500_000
const BY_NAME: Record<string, string> = { makefile: 'makefile', dockerfile: 'bash', '.env': 'ini', '.bashrc': 'bash', '.profile': 'bash', '.zshrc': 'bash' }
const BY_EXT: Record<string, string> = { mjs: 'javascript', cjs: 'javascript', jsonl: 'json', toml: 'ini', conf: 'ini', service: 'ini', env: 'ini', svg: 'xml', vue: 'xml', bpmn: 'xml', prisma: 'graphql' }

function language(file: string): string | undefined {
  const name = file.split('/').pop()?.toLowerCase() ?? ''
  if (BY_NAME[name]) return BY_NAME[name]
  if (name.startsWith('.env')) return 'ini'
  const ext = name.includes('.') ? name.split('.').pop()! : ''
  const lang = BY_EXT[ext] ?? ext
  return lang && hljs.getLanguage(lang) ? lang : undefined
}

export function render(data: ArrayBuffer, file: string, truncated: boolean, root: HTMLElement) {
  const text = new TextDecoder('utf-8').decode(data).replace(/\r\n?/g, '\n')
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n')
  const box = document.createElement('div')
  box.className = 'text'
  if (truncated) {
    const note = document.createElement('p')
    note.className = 'note'
    note.textContent = `Berkas terlalu besar, hanya 2 MB pertama (${lines.length.toLocaleString('id-ID')} baris) yang ditampilkan`
    box.append(note)
  }
  const body = document.createElement('div')
  body.className = 'code'
  const gutter = document.createElement('pre')
  gutter.className = 'gutter'
  gutter.textContent = lines.map((_, i) => i + 1).join('\n')
  const pre = document.createElement('pre')
  const code = document.createElement('code')
  const lang = text.length <= HIGHLIGHT_MAX ? language(file) : undefined
  if (lang) code.innerHTML = hljs.highlight(lines.join('\n'), { language: lang, ignoreIllegals: true }).value
  else code.textContent = lines.join('\n')
  pre.append(code)
  body.append(gutter, pre)
  box.append(body)
  root.replaceChildren(box)
  if (!text.length) {
    const empty = document.createElement('p')
    empty.className = 'status'
    empty.textContent = 'Berkas kosong'
    box.append(empty)
  }
}
