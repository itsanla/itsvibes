const EXT = 'png|jpe?g|webp|pdf|docx|pptx|xlsx|xls'
// path absolut (/..., ~/...) atau relatif (a/b.png); tidak menangkap bagian dari URL
const pathSrc = (ch: string) => `(?:(?:~|\\.{1,2})?\\/[${ch}/]*|[${ch}]+(?:\\/[${ch}]+)*)\\.(?:${EXT})(?![\\w/])`
export const PATH_SRC = pathSrc('\\w.\\-@+')
export const NOT_AFTER = '(?<![\\w:/.~@+-])'
const FIND = new RegExp(`${NOT_AFTER}${PATH_SRC}`, 'gi')
const WHOLE = new RegExp(`^${PATH_SRC}$`, 'i')

export const isFilePath = (s: string) => WHOLE.test(s) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(s)
// di dalam kode inline batasnya jelas, jadi path absolut boleh berspasi (`~/uploads/User Guide.docx`);
// path relatif berspasi tidak, supaya perintah seperti `npm run a.docx` tidak ikut jadi tautan
const SPACED = new RegExp(`^(?:~|\\.{1,2})?\\/(?! )${pathSrc('\\w.\\-@+ ')}$`, 'i')
export const isCodePath = (s: string) => isFilePath(s) || SPACED.test(s)
export const isPdf = (s: string) => /\.pdf$/i.test(s)
// dokumen Office: ditampilkan lewat penampil /viewer.html (folder viewer/)
export const isOffice = (s: string) => /\.(docx|pptx|xlsx|xls)$/i.test(s)
// dibuka lewat penampil /viewer.html (pdf.js dan lembar kerja), bukan sebagai gambar
export const isDoc = (s: string) => isPdf(s) || isOffice(s)
// jenis berkas yang bisa dibuka di drawer pratinjau (sama dengan yang dilayani /api/file)
export const canPreview = (s: string) => new RegExp(`\\.(?:${EXT})$`, 'i').test(s)
// gambar ditampilkan langsung; berkas lain (dokumen, kode, teks) lewat penampil /viewer.html
export const isImage = (s: string) => /\.(png|jpe?g|webp)$/i.test(s)

// gambar buatan GPT (server/src/gptproxy.ts): tampil langsung di percakapan, bukan sebagai tautan
export const isGenerated = (s: string) => /\/generated\/gpt-[\w-]+\.(?:png|jpeg|webp)$/.test(s)

export type PathPart = string | { path: string }

export function splitPaths(text: string): PathPart[] {
  const out: PathPart[] = []
  let last = 0
  for (const m of text.matchAll(FIND)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    out.push({ path: m[0] })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

// teks markdown: path (di teks, kode inline, atau tautan) menjadi tautan ivfile:, kecuali di dalam blok kode berpagar.
// Gambar buatan GPT menjadi gambar markdown, supaya perender menampilkannya langsung
const SCAN = new RegExp(`(!?\\[[^\\]\\n]*\\]\\(([^)\\s]*)\\))|(\`([^\`\\n]+)\`)|(${NOT_AFTER}${PATH_SRC})`, 'gi')
export function linkifyMarkdown(md: string): string {
  return md
    .split(/(^```[\s\S]*?^```)/m)
    .map((seg, i) => {
      if (i % 2 === 1) return seg
      return seg.replace(SCAN, (all, link: string | undefined, href: string | undefined, _code, inner: string | undefined, plain: string | undefined) => {
        const path = href ?? inner ?? plain
        if (path && isFilePath(path) && isGenerated(path)) return `![Gambar buatan GPT](ivfile:${path})`
        if (link) return href && isFilePath(href) ? link.replace(`(${href})`, `(ivfile:${href})`) : link
        if (inner !== undefined) return isCodePath(inner) ? `[${inner}](<ivfile:${inner}>)` : all
        return plain ? `[${plain}](ivfile:${plain})` : all
      })
    })
    .join('')
}
