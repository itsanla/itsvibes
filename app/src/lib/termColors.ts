import { type Line, type Tok, fenceLines, languageOf } from './codeLines'

// Warna untuk perintah shell dan keluarannya di rincian langkah, dengan kelas hljs-* yang sama seperti blok kode.
// Bahasa bash milik highlight.js hampir tidak mewarnai perintah satu baris (nama program, opsi, path), jadi dipecah sendiri di sini.

const KEYWORD = new Set(['if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'until', 'case', 'esac', 'function', 'select'])
const BEFORE_CMD = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', 'sudo', 'time', 'nohup', 'exec', '!'])

const looksPath = (w: string) => /^(~|\.{1,2})?\//.test(w) || /^[\w.@-]+(\/[\w.@*[\]-]+)+\/?$/.test(w) || /^[\w@-][\w.@-]*\.[a-z]\w{0,4}$/i.test(w)

// isi heredoc diwarnai sesuai penerimanya: python3 - <<EOF, node <<EOF, atau cat > berkas.ts <<EOF
function heredocLang(line: string): string | undefined {
  const file = />>?\s*(\S+\.\w+)/.exec(line)?.[1]
  if (file) return languageOf(file)
  if (/\bpython3?\b/.test(line)) return 'python'
  if (/\bnode\b/.test(line)) return 'typescript'
  if (/\b(bash|sh)\b/.test(line)) return 'bash'
  return undefined
}

export function commandLines(text: string): Line[] {
  const out: Line[] = [[]]
  const push = (t: string, cls?: string) => t.split('\n').forEach((part, i) => {
    if (i) out.push([])
    if (part) out[out.length - 1].push({ cls, text: part })
  })
  let i = 0
  let cmd = true // kata berikutnya adalah nama program
  let assign = false // di dalam nilai NAMA=...
  let lineAt = 0
  let heredocs: string[] = []
  const take = (re: RegExp) => {
    re.lastIndex = i
    const m = re.exec(text)
    if (m) i = re.lastIndex
    return m?.[0]
  }
  while (i < text.length) {
    let t: string | undefined
    if (text[i] === '\n') {
      push('\n')
      i++
      const lang = heredocLang(text.slice(lineAt, i - 1))
      for (const tag of heredocs.splice(0)) {
        const end = new RegExp(`^\\t*${tag}$`, 'm')
        const rest = text.slice(i)
        const m = end.exec(rest)
        const body = rest.slice(0, m ? m.index : undefined)
        if (body) {
          fenceLines(body.replace(/\n$/, ''), lang).forEach((l, k) => {
            if (k) out.push([])
            out[out.length - 1].push(...l)
          })
          if (body.endsWith('\n')) out.push([])
        }
        i += body.length
        if (m) {
          push(m[0], 'hljs-keyword')
          i += m[0].length
        }
      }
      lineAt = i
      cmd = true
      assign = false
    } else if ((t = take(/(?:[ \t]|\\\n)+/y))) {
      push(t)
      assign = false
    } else if ((t = take(/<<-?\s*(['"]?)\w+\1/y)) && !t.startsWith('<<<')) {
      push(t, 'hljs-keyword')
      heredocs.push(/\w+/.exec(t)![0])
    } else if ((i === 0 || /[\s;(]/.test(text[i - 1])) && (t = take(/#[^\n]*/y))) push(t, 'hljs-comment')
    else if ((t = take(/\d*(?:>>?|<{1,3})(?:&\d?-?)?|&>>?/y))) push(t, 'hljs-keyword')
    else if ((t = take(/&&|\|\|?|;;?|&|\$\(|[(`{}]/y))) {
      push(t, 'hljs-keyword')
      if (t !== '}') cmd = true
      assign = false
    } else if ((t = take(/\)/y))) push(t, 'hljs-keyword')
    else if ((t = take(/'[^']*'?|"(?:\\[\s\S]|[^"\\])*"?/y))) {
      push(t, 'hljs-string')
      if (!assign) cmd = false
    } else if ((t = take(/\$\{[^}]*\}|\$\w+|\$[?!@#*$-]/y))) {
      push(t, 'hljs-variable')
      if (!assign) cmd = false
    } else if ((t = take(/(?:[^\s;|&()<>'"`$\\{}]|\\[^\n])+/y))) {
      const name = cmd && !assign ? /^\w+\+?=/.exec(t)?.[0] : undefined
      if (name) {
        push(name, 'hljs-variable')
        push(t.slice(name.length))
        assign = true
      } else if (assign) push(t)
      else if (cmd && (KEYWORD.has(t) || t === '!')) {
        push(t, 'hljs-keyword')
        cmd = BEFORE_CMD.has(t)
      } else if (cmd) {
        push(t, 'hljs-title')
        cmd = BEFORE_CMD.has(t)
      } else if (/^--?[\w]/.test(t)) push(t, 'hljs-attr')
      else if (/^\d+(?:[.,:]\d+)*[a-z%]?$/i.test(t)) push(t, 'hljs-number')
      else push(t, KEYWORD.has(t) && /^(in|do|done|then|fi)$/.test(t) ? 'hljs-keyword' : looksPath(t) ? 'hljs-path' : undefined)
    } else push(text[i++])
  }
  return out
}

// nomor baris atau nama berkas di depan baris hasil grep -n, sed, dan Read
const PREFIX = /^(?:[\w./@[\]-]+\.\w+[:-](?=\d+[:-]))?\d+[:-]|^ *\d+[\t→]/
const PLAIN = /(https?:\/\/[^\s"'<>)]+)|("(?:\\.|[^"\\])*"|(?<!\w)'[^'\n]*')|(\b(?:error|errors|fail|failed|failure|gagal|fatal|denied|exception|traceback|not found)\b)|(\b(?:ok|success|succeeded|passed|berhasil|lulus|done|selesai)\b|[✓✔])|((?:(?<![\w.])(?:~|\.{1,2})?\/[\w.@+-]+|\b[\w@-]+\/[\w.@+-]+)(?:\/[\w.@+-]+)*\/?)|(\b\d+(?:[.,:]\d+)*(?:%|[kKMG]B?|ms|s)?\b)/gi
const PLAIN_CLS = ['hljs-path', 'hljs-string', 'hljs-bad', 'hljs-good', 'hljs-path', 'hljs-number']

function plainLine(line: string): Tok[] {
  const out: Tok[] = []
  let last = 0
  for (const m of line.matchAll(PLAIN)) {
    if (m.index > last) out.push({ text: line.slice(last, m.index) })
    out.push({ cls: PLAIN_CLS[m.slice(1).findIndex(g => g !== undefined)], text: m[0] })
    last = m.index + m[0].length
  }
  if (last < line.length) out.push({ text: line.slice(last) })
  return out
}

// source: perintah yang dijalankan atau path berkas yang dibaca; dari situ bahasa keluarannya ditebak
export function outputLines(text: string, source: string): Line[] {
  if (/^(?:diff --git |@@ -\d)/m.test(text)) return fenceLines(text, 'diff')
  if (/^\s*[[{]/.test(text) && /"[^"\n]+"\s*:/.test(text)) return fenceLines(text, 'json')
  const reads = !/\s/.test(source.trim()) || /\b(?:cat|sed|grep|rg|head|tail|awk)\b/.test(source)
  const lang = reads ? (source.match(/[\w./@[\]-]+\.\w+/g) ?? []).map(languageOf).find(Boolean) : undefined
  // per baris: potongan berkas sering terpotong di tengah string atau komentar, warnanya tidak boleh merembet ke bawah
  return text.split('\n').map(line => {
    const head = PREFIX.exec(line)?.[0] ?? ''
    const body = line.slice(head.length)
    return [...(head ? [{ cls: 'hljs-lnum', text: head }] : []), ...(lang ? fenceLines(body, lang)[0] ?? [] : plainLine(body))]
  })
}
