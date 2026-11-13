import { spawn } from 'node:child_process'
import type { SearchHit, SearchResult, SearchSession } from '../../shared/protocol.ts'
import { type SessionFile, meta } from './sessions.ts'

// Pencarian lanjutan: ripgrep menyaring baris JSONL yang memuat kata kunci (cepat, di luar proses Node), lalu tiap baris
// diurai dan hanya teks jawaban Claude yang dihitung, supaya hasilnya bisa langsung dipahami sebagai percakapan.
// Kecocokan di pesan pengguna, perintah dan hasil tool, atau metadata (cwd, uuid, versi) diabaikan.

const MAX_HITS = 150 // per sesi, yang terbaru
const MAX_SESSIONS = 60
const TIMEOUT_MS = 20_000

// bagian-bagian baris yang bisa dicari, masing-masing dengan id item chat tujuannya
function parts(d: any): { kind: SearchHit['kind']; target: string; text: string }[] {
  const c = d.message?.content
  if (d.type !== 'assistant' || d.isSidechain || !Array.isArray(c)) return []
  const out: { kind: SearchHit['kind']; target: string; text: string }[] = []
  c.forEach((b: any, i: number) => {
    if (b?.type === 'text') out.push({ kind: 'assistant', target: `${d.uuid}-${i}`, text: String(b.text ?? '') })
  })
  return out
}

function countIn(hay: string, needle: string): number {
  let n = 0
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) n++
  return n
}

function snippet(text: string, lower: string, needle: string): string {
  const i = lower.indexOf(needle)
  const from = Math.max(0, i - 70)
  const s = text.slice(from, i + needle.length + 110).replace(/\s+/g, ' ').trim()
  return (from > 0 ? '…' : '') + s + (i + needle.length + 110 < text.length ? '…' : '')
}

export function searchSessions(q: string, files: SessionFile[]): Promise<SearchResult> {
  const started = Date.now()
  const needle = q.toLowerCase()
  const byFile = new Map(files.map(f => [f.file, f]))
  const found = new Map<string, SearchSession>()
  let total = 0
  let truncated = false
  return new Promise(resolve => {
    if (!files.length || !needle.trim()) return resolve({ q, total: 0, sessions: [], ms: 0, truncated: false })
    const rg = spawn('rg', ['--json', '-i', '-F', '--no-messages', '--', q, ...files.map(f => f.file)], { stdio: ['ignore', 'pipe', 'ignore'] })
    const timer = setTimeout(() => {
      truncated = true
      rg.kill()
    }, TIMEOUT_MS)
    let buf = ''
    const onEvent = (raw: string) => {
      let ev: any
      try {
        ev = JSON.parse(raw)
      } catch {
        return
      }
      if (ev.type !== 'match') return
      const file = ev.data?.path?.text as string | undefined
      const line = ev.data?.lines?.text as string | undefined
      const f = file ? byFile.get(file) : undefined
      if (!f || !line) return
      let d: any
      try {
        d = JSON.parse(line)
      } catch {
        return
      }
      for (const p of parts(d)) {
        const lower = p.text.toLowerCase()
        const n = countIn(lower, needle)
        if (!n) continue
        let s = found.get(f.id)
        if (!s) found.set(f.id, (s = { id: f.id, title: meta(f).title || '(tanpa judul)', count: 0, messages: 0, hits: [] }))
        s.count += n
        s.messages++
        total += n
        s.hits.push({ uuid: String(d.uuid ?? ''), target: p.target, ts: String(d.timestamp ?? ''), kind: p.kind, snippet: snippet(p.text, lower, needle), offset: Number(ev.data.absolute_offset ?? 0), count: n })
        if (s.hits.length > MAX_HITS * 2) s.hits.splice(0, s.hits.length - MAX_HITS)
      }
    }
    rg.stdout.setEncoding('utf8')
    rg.stdout.on('data', (chunk: string) => {
      buf += chunk
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        onEvent(buf.slice(0, nl))
        buf = buf.slice(nl + 1)
      }
    })
    rg.on('close', () => {
      clearTimeout(timer)
      if (buf) onEvent(buf)
      const sessions = [...found.values()]
        .map(s => ({ ...s, hits: s.hits.slice(-MAX_HITS).reverse() }))
        .sort((a, b) => b.count - a.count)
      if (sessions.length > MAX_SESSIONS) truncated = true
      resolve({ q, total, sessions: sessions.slice(0, MAX_SESSIONS), ms: Date.now() - started, truncated })
    })
    rg.on('error', () => {
      clearTimeout(timer)
      resolve({ q, total: 0, sessions: [], ms: Date.now() - started, truncated: true })
    })
  })
}
