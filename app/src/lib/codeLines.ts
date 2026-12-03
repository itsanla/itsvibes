import type { Element, ElementContent, Root } from 'hast'
import { common, createLowlight } from 'lowlight'

// Berkas kode jadi baris-baris berisi potongan berwarna (kelas hljs-* yang sama dengan blok kode di chat), untuk tampilan Kode.

export interface Tok { cls?: string; text: string }
export type Line = Tok[]

const low = createLowlight(common)
const BY_EXT: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  json: 'json', jsonc: 'json', css: 'css', scss: 'scss', less: 'less',
  html: 'xml', htm: 'xml', xml: 'xml', svg: 'xml', vue: 'xml',
  md: 'markdown', mdx: 'markdown', yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', conf: 'ini', env: 'ini',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift', php: 'php',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', cs: 'csharp', lua: 'lua', r: 'r', pl: 'perl', sql: 'sql',
  sh: 'bash', bash: 'bash', zsh: 'bash', diff: 'diff', patch: 'diff', graphql: 'graphql', gql: 'graphql',
}
const BY_NAME: Record<string, string> = { makefile: 'makefile', dockerfile: 'bash', '.bashrc': 'bash', '.zshrc': 'bash', '.env': 'ini', '.gitignore': 'bash' }

// terlalu besar = tanpa warna (pewarnaan di browser memakan waktu); tampilan tetap berbaris dan bernomor
const HIGHLIGHT_MAX = 400_000

export function languageOf(path: string): string | undefined {
  const name = (path.split('/').pop() ?? '').toLowerCase()
  const lang = BY_NAME[name] ?? BY_EXT[name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '']
  return lang && low.registered(lang) ? lang : undefined
}

function flatten(nodes: ElementContent[], cls: string | undefined, out: Line[]) {
  for (const n of nodes) {
    if (n.type === 'text') {
      n.value.split('\n').forEach((part, i) => {
        if (i) out.push([])
        if (part) out[out.length - 1].push({ cls, text: part })
      })
    } else if (n.type === 'element') {
      const own = (n as Element).properties?.className
      flatten(n.children, Array.isArray(own) && own.length ? own.join(' ') : cls, out)
    }
  }
}

export function toLines(text: string, path: string): Line[] {
  return highlight(text, languageOf(path))
}

// blok kode berpagar di chat: bahasanya dari label pagar (```ts), bukan dari nama berkas
export function fenceLines(text: string, fence?: string): Line[] {
  const name = fence?.toLowerCase()
  return highlight(text, name && low.registered(name) ? name : undefined)
}

function highlight(text: string, language?: string): Line[] {
  const lang = text.length <= HIGHLIGHT_MAX ? language : undefined
  const out: Line[] = [[]]
  if (lang) {
    try {
      flatten((low.highlight(lang, text) as Root).children as ElementContent[], undefined, out)
    } catch {
      // bahasa gagal diwarnai: tampil polos
      return highlight(text)
    }
  } else {
    text.split('\n').forEach((part, i) => {
      if (i) out.push([])
      if (part) out[out.length - 1].push({ text: part })
    })
  }
  // baris kosong terakhir akibat newline penutup tidak ditampilkan
  if (out.length > 1 && !out[out.length - 1].length) out.pop()
  return out
}
