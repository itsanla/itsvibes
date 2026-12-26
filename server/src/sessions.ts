import fs from 'node:fs'
import readline from 'node:readline'
import path from 'node:path'
import { LIVE_DIR, PROJECTS_DIR, STATE_DIR } from './config.ts'
import type { AgentInfo, ChatItem, HistoryPage } from '../../shared/protocol.ts'

// Membaca sesi Claude Code langsung dari ~/.claude/projects/<proyek>/<id>.jsonl, sama seperti menu /resume.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SDK_ENTRYPOINTS = new Set(['sdk-cli', 'sdk-ts', 'sdk-py'])

export interface SessionFile { id: string; file: string; project: string; size: number; mtime: number }
interface Meta { size: number; mtime: number; title: string; source: 'custom' | 'ai' | 'prompt'; cwd: string; sdk: boolean; lastAt?: number; ctx?: number; compactAt?: number }

const META_FILE = path.join(STATE_DIR, 'meta-cache.json')
const CREATED_FILE = path.join(STATE_DIR, 'created.json')

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

function writeJson(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file + '.tmp', JSON.stringify(data))
  fs.renameSync(file + '.tmp', file)
}

const metaCache: Record<string, Meta> = readJson(META_FILE, {})
let metaDirty = false
setInterval(() => {
  if (metaDirty) {
    metaDirty = false
    writeJson(META_FILE, metaCache)
  }
}, 10_000).unref()

// Sesi yang dibuat dari itsvibes tercatat sebagai sdk-ts oleh Claude Code; dicatat di sini supaya tidak
// ikut disembunyikan bersama sesi otomatis (Hermes dan sejenisnya)
const created = new Set<string>(readJson<string[]>(CREATED_FILE, []))
export function markCreated(id: string) {
  created.add(id)
  writeJson(CREATED_FILE, [...created])
}

export function listFiles(): SessionFile[] {
  const byId = new Map<string, SessionFile>()
  let dirs: fs.Dirent[] = []
  try {
    dirs = fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })
  } catch {
    return []
  }
  for (const d of dirs) {
    if (!d.isDirectory()) continue
    const dir = path.join(PROJECTS_DIR, d.name)
    let names: string[] = []
    try {
      names = fs.readdirSync(dir)
    } catch {
      continue
    }
    for (const n of names) {
      if (!n.endsWith('.jsonl') || !UUID.test(n.slice(0, -6))) continue
      const file = path.join(dir, n)
      let st: fs.Stats
      try {
        st = fs.statSync(file)
      } catch {
        continue
      }
      const id = n.slice(0, -6)
      const prev = byId.get(id)
      if (!prev || prev.mtime < st.mtimeMs) byId.set(id, { id, file, project: d.name, size: st.size, mtime: st.mtimeMs })
    }
  }
  return [...byId.values()]
}

// Menghapus sesi sungguhan: berkas JSONL dan folder pendampingnya (subagent, hasil tool). Id sudah lolos UUID lewat findFile.
export function deleteSessionFiles(f: SessionFile) {
  fs.rmSync(f.file, { force: true })
  fs.rmSync(path.join(path.dirname(f.file), f.id), { recursive: true, force: true })
  delete metaCache[f.file]
  metaDirty = true
}

export function findFile(id: string): SessionFile | undefined {
  if (!UUID.test(id)) return undefined
  return listFiles().find(f => f.id === id)
}

// Gambar yang diunggah ke satu pesan user (base64 di JSONL), dicari lewat uuid barisnya
export async function userImages(f: SessionFile, uuid: string): Promise<{ mediaType: string; data: string }[]> {
  if (!UUID.test(uuid)) return []
  const rl = readline.createInterface({ input: fs.createReadStream(f.file, { encoding: 'utf8' }), crlfDelay: Infinity })
  try {
    for await (const line of rl) {
      if (!line.includes(uuid) || !line.includes('"type":"image"')) continue
      try {
        const d = JSON.parse(line)
        if (d.uuid !== uuid || d.type !== 'user' || !Array.isArray(d.message?.content)) continue
        return d.message.content
          .filter((b: any) => b?.type === 'image' && b.source?.type === 'base64' && /^image\/(png|jpeg|webp|gif)$/.test(b.source.media_type))
          .map((b: any) => ({ mediaType: b.source.media_type as string, data: b.source.data as string }))
      } catch {
        // baris rusak: lanjut
      }
    }
    return []
  } finally {
    rl.close()
  }
}

function readHead(file: string, bytes = 256 * 1024): string {
  const fd = fs.openSync(file, 'r')
  try {
    const buf = Buffer.alloc(bytes)
    const n = fs.readSync(fd, buf, 0, bytes, 0)
    return buf.subarray(0, n).toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}

function firstString(text: string, key: string): string | undefined {
  const m = new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`).exec(text)
  if (!m) return undefined
  try {
    return JSON.parse(`"${m[1]}"`) as string
  } catch {
    return m[1]
  }
}

// Judul seperti menu /resume: hasil /rename (customTitle) didahulukan, lalu judul buatan AI, lalu pesan pertama.
// Dicari dari ujung berkas per potongan 4 MB, karena baris judul ditambahkan belakangan.
// `from` > 0: cukup pindai bagian yang baru ditambahkan sejak cache terakhir (sesi yang sedang berjalan)
function findTitle(file: string, size: number, from = 0): { custom?: string; ai?: string } {
  const custom = /"customTitle":"((?:[^"\\]|\\.)*)"/g
  const ai = /"aiTitle":"((?:[^"\\]|\\.)*)"/g
  const chunk = 4 << 20
  const overlap = 1 << 16
  let aiTitle: string | undefined
  const fd = fs.openSync(file, 'r')
  try {
    let end = size
    while (end > from) {
      const start = Math.max(0, end - chunk)
      const len = Math.min(size, end + overlap) - start
      const buf = Buffer.alloc(len)
      fs.readSync(fd, buf, 0, len, start)
      const s = buf.toString('latin1')
      const last = (re: RegExp) => {
        let m: RegExpExecArray | null, found: string | undefined
        re.lastIndex = 0
        while ((m = re.exec(s))) found = m[1]
        return found
      }
      const decode = (raw: string) => {
        try {
          return JSON.parse(`"${Buffer.from(raw, 'latin1').toString('utf8')}"`) as string
        } catch {
          return raw
        }
      }
      const c = last(custom)
      if (c !== undefined) return { custom: decode(c), ai: aiTitle }
      if (aiTitle === undefined) {
        const a = last(ai)
        if (a !== undefined) aiTitle = decode(a)
      }
      end = start
    }
  } finally {
    fs.closeSync(fd)
  }
  return { ai: aiTitle }
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.filter(b => b && b.type === 'text').map(b => String(b.text ?? '')).join(' ')
  }
  return ''
}

function firstPrompt(head: string): string {
  for (const line of head.split('\n')) {
    if (!line.includes('"type":"user"')) continue
    try {
      const d = JSON.parse(line)
      if (d.type !== 'user' || d.isMeta) continue
      const t = textOf(d.message?.content).trim()
      if (t && !t.startsWith('<')) return t.replace(/\s+/g, ' ').slice(0, 80)
    } catch {
      // baris terakhir head bisa terpotong
    }
  }
  return ''
}

function sideTitle(f: SessionFile): string | undefined {
  try {
    return JSON.parse(fs.readFileSync(path.join(path.dirname(f.file), f.id, 'custom-title.json'), 'utf8')).customTitle || undefined
  } catch {
    return undefined // tidak semua sesi punya custom-title.json
  }
}

export function meta(f: SessionFile): Meta {
  const cached = metaCache[f.file]
  // cwd kosong = dihitung saat berkas masih terlalu pendek (belum ada baris dengan cwd): jangan dipercaya, hitung ulang
  if (cached && cached.cwd && cached.lastAt !== undefined && cached.compactAt !== undefined && cached.size === f.size && cached.mtime === f.mtime) return cached
  // custom-title.json (ditulis sebagian versi Claude Code) hanya cadangan: baris customTitle terakhir di JSONL
  // selalu yang terbaru, karena /rename dan ganti nama dari itsvibes sama-sama menambah baris di sana
  let m: Meta
  if (cached?.source && cached.cwd && f.size >= cached.size) {
    // berkas hanya bertambah: judul lama tetap berlaku kecuali ada /rename atau judul AI baru di bagian tambahan
    const t = findTitle(f.file, f.size, Math.max(0, cached.size - (1 << 16)))
    m = { ...cached, size: f.size, mtime: f.mtime }
    if (t.custom) Object.assign(m, { title: t.custom, source: 'custom' })
    else if (t.ai && cached.source !== 'custom') Object.assign(m, { title: t.ai, source: 'ai' })
  } else {
    const head = readHead(f.file)
    const found = findTitle(f.file, f.size)
    const t = { ...found, custom: found.custom ?? sideTitle(f) }
    const entry = firstString(head, 'entrypoint')
    m = {
      size: f.size,
      mtime: f.mtime,
      title: t.custom ?? t.ai ?? firstPrompt(head),
      source: t.custom ? 'custom' : t.ai ? 'ai' : 'prompt',
      cwd: firstString(head, 'cwd') ?? '',
      sdk: entry !== undefined && SDK_ENTRYPOINTS.has(entry),
    }
  }
  Object.assign(m, tailInfo(f))
  // berkas hanya bertambah: compact baru (kalau ada) pasti di bagian tambahan, jadi cukup pindai bagian itu
  const grown = cached?.compactAt !== undefined && f.size >= cached.size
  const found = lastCompact(f, grown ? Math.max(0, cached!.size - 4096) : 0)
  m.compactAt = found >= 0 ? found : grown ? cached!.compactAt : 0
  metaCache[f.file] = m
  metaDirty = true
  return m
}

export function isAutomated(id: string, m: Meta) {
  return m.sdk && !created.has(id)
}

// Sesi yang sedang terbuka di proses Claude Code lain di Bima (terminal biasa): ~/.claude/sessions/<pid>.json
// dengan proses yang masih hidup. Proses anak itsvibes sendiri tidak dihitung.
function procStat(pid: number): string[] | null {
  try {
    return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').pop()!.split(' ')
  } catch {
    return null
  }
}

function isOurs(pid: number): boolean {
  for (let p = pid, i = 0; p > 1 && i < 8; i++) {
    if (p === process.pid) return true
    const st = procStat(p)
    if (!st) return false
    p = Number(st[1]) // ppid
  }
  return false
}

export function liveElsewhere(): Map<string, number> {
  const live = new Map<string, number>()
  let names: string[] = []
  try {
    names = fs.readdirSync(LIVE_DIR)
  } catch {
    return live
  }
  for (const n of names) {
    if (!n.endsWith('.json')) continue
    try {
      const d = JSON.parse(fs.readFileSync(path.join(LIVE_DIR, n), 'utf8'))
      const pid = Number(d.pid)
      const st = procStat(pid)
      if (!st || !d.sessionId) continue
      if (d.procStart !== undefined && String(d.procStart) !== st[19]) continue
      if (!isOurs(pid)) live.set(d.sessionId, pid)
    } catch {
      continue
    }
  }
  return live
}

// Token konteks terakhir sesi yang tidak berjalan: usage panggilan terakhir, atau hasil compact kalau lebih baru
// Dari ujung berkas: waktu pesan terakhir (pengguna atau Claude, bukan sub-agent) dan ukuran konteks saat ini
// (token setelah compact terakhir: dari baris compact_boundary atau usage balasan terakhir). 2 MB dulu, 8 MB bila belum ketemu.
function tailInfo(f: SessionFile): { lastAt: number; ctx: number } {
  let lastAt = 0
  let ctx = 0
  for (const span of [2 << 20, 8 << 20]) {
    let lines: string[]
    try {
      const fd = fs.openSync(f.file, 'r')
      try {
        const n = Math.min(f.size, span)
        const buf = Buffer.alloc(n)
        fs.readSync(fd, buf, 0, n, f.size - n)
        lines = buf.toString('utf8').split('\n')
      } finally {
        fs.closeSync(fd)
      }
    } catch {
      return { lastAt, ctx }
    }
    for (let i = lines.length - 1; i >= 0 && (!lastAt || !ctx); i--) {
      const l = lines[i]
      const msg = !lastAt && (l.startsWith('{"parentUuid"') || l.includes('"type":"user"') || l.includes('"type":"assistant"'))
      if (!msg && (ctx || (!l.includes('"compact_boundary"') && !l.includes('"cache_read_input_tokens"')))) continue
      try {
        const d = JSON.parse(l)
        if (!lastAt && (d.type === 'user' || d.type === 'assistant') && !d.isSidechain && !d.isMeta && d.timestamp) {
          const t = Date.parse(d.timestamp)
          if (t) lastAt = t
        }
        if (!ctx) {
          if (d.type === 'system' && d.subtype === 'compact_boundary' && d.compactMetadata?.postTokens) ctx = d.compactMetadata.postTokens
          const u = d.type === 'assistant' && !d.isSidechain ? d.message?.usage : null
          const total = u ? (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) : 0
          if (total) ctx = total
        }
      } catch {
        // baris pertama di jendela bisa terpotong
      }
    }
    if ((lastAt && ctx) || f.size <= span) break
  }
  return { lastAt, ctx }
}

// Posisi byte baris compact terakhir (dari belakang, per potongan 4 MB, berhenti di `from`); -1 bila tidak ada.
// Bagian setelahnya = isi sesi yang masih dipakai, karena percakapan sebelum compact sudah diringkas.
const BOUNDARY = Buffer.from('"subtype":"compact_boundary"')
function lastCompact(f: SessionFile, from: number): number {
  let fd: number
  try {
    fd = fs.openSync(f.file, 'r')
  } catch {
    return -1
  }
  try {
    const CHUNK = 4 << 20
    let end = f.size
    while (end > from) {
      const start = Math.max(from, end - CHUNK)
      // tumpang tindih sepanjang penanda supaya penanda yang terbelah di batas potongan tetap ketemu
      const n = Math.min(f.size, end + BOUNDARY.length) - start
      const buf = Buffer.alloc(n)
      fs.readSync(fd, buf, 0, n, start)
      const i = buf.lastIndexOf(BOUNDARY)
      if (i >= 0) {
        // awal baris: cari baris baru sebelumnya (bisa di potongan sebelumnya untuk baris yang sangat panjang, jarang)
        const nl = buf.lastIndexOf(10, i)
        return nl >= 0 ? start + nl + 1 : start
      }
      end = start
    }
    return -1
  } finally {
    fs.closeSync(fd)
  }
}

export function lastContextTokens(f: SessionFile): number {
  return tailInfo(f).ctx
}

// ---------- riwayat percakapan ----------

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + `… (+${s.length - n} karakter)` : s)

export function toolSummary(name: string, input: Record<string, unknown>): string {
  const pick = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : '')
  const s = pick('description') || pick('command') || pick('file_path') || pick('pattern') || pick('url') ||
    pick('query') || pick('skill') || pick('prompt') || pick('subject')
  return clip(s.replace(/\s+/g, ' ').trim(), 160) || name
}

// Isi langkah saat dibuka: judulnya sudah tampil, jadi cukup perintah atau argumen utamanya
function toolDetail(input: Record<string, unknown>, name: string): string {
  const str = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : '')
  const diff = (a: string, sign: string) => a.split('\n').map(l => `${sign} ${l}`).join('\n')
  if (name === 'Edit') return clip([str('file_path'), diff(str('old_string'), '-'), diff(str('new_string'), '+')].join('\n'), 8000)
  if (name === 'Write') return clip(`${str('file_path')}\n${str('content')}`, 8000)
  const main = str('command') || str('file_path') || str('pattern') || str('url') || str('query') || str('prompt') || str('skill')
  if (main) return clip(main, 8000)
  return clip(Object.entries(input).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n'), 8000)
}

const lineCount = (s: unknown) => (typeof s === 'string' && s.length ? s.split('\n').length : 0)

// jumlah baris ditambah/dihapus untuk label "+2 -2" pada langkah edit
function editStats(name: string, input: Record<string, unknown>): { added?: number; removed?: number } {
  if (name === 'Edit') return { added: lineCount(input.new_string), removed: lineCount(input.old_string) }
  if (name === 'Write') return { added: lineCount(input.content), removed: 0 }
  if (name === 'MultiEdit' && Array.isArray(input.edits)) {
    let added = 0, removed = 0
    for (const e of input.edits as Record<string, unknown>[]) {
      added += lineCount(e?.new_string)
      removed += lineCount(e?.old_string)
    }
    return { added, removed }
  }
  return {}
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map(b => (b?.type === 'text' ? String(b.text ?? '') : b?.type === 'image' ? '[gambar]' : '')).join('\n')
  }
  return ''
}

function commandText(s: string): string | null {
  const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(s)?.[1]
  if (name) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(s)?.[1]?.trim()
    return `${name.trim()}${args ? ' ' + args : ''}`
  }
  const out = /<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/.exec(s)?.[1]
  if (out !== undefined) return clip(out.replace(/\x1b\[[0-9;]*m/g, '').trim(), 1500) || null
  return null
}

// Satu baris JSONL (atau pesan SDK yang bentuknya sama) menjadi item chat untuk aplikasi
export function toItems(d: any): ChatItem[] {
  const ts: string = d.timestamp ?? new Date().toISOString()
  const base: string = d.uuid ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const items: ChatItem[] = []
  if (d.type === 'system' && d.subtype === 'compact_boundary') {
    return [{ k: 'system', id: base, ts, text: 'Percakapan diringkas (compact)' }]
  }
  if (d.type === 'user') {
    if (d.isMeta) return []
    const c = d.message?.content
    if (d.isCompactSummary) return [{ k: 'system', id: base, ts, text: 'Ringkasan percakapan sebelumnya dimuat' }]
    if (typeof c === 'string') {
      const cmd = c.startsWith('<') ? commandText(c) : null
      if (cmd !== null) return [{ k: 'system', id: base, ts, text: cmd }]
      if (c.startsWith('<')) return []
      return [{ k: 'user', id: base, ts, text: c }]
    }
    if (Array.isArray(c)) {
      const texts: string[] = []
      let images = 0
      c.forEach((b: any, i: number) => {
        if (b?.type === 'text') {
          const t = String(b.text ?? '')
          if (!t.startsWith('<system-reminder>') && !t.startsWith('<')) texts.push(t)
        } else if (b?.type === 'image') images++
        else if (b?.type === 'tool_result') {
          items.push({
            k: 'tool_result', id: `${base}-${i}`, ts, toolUseId: String(b.tool_use_id ?? ''),
            text: clip(resultText(b.content), 3000), isError: !!b.is_error,
          })
        }
      })
      if (texts.length || images) items.unshift({ k: 'user', id: base, ts, text: texts.join('\n'), ...(images ? { images } : {}) })
    }
    return items
  }
  if (d.type === 'assistant') {
    const c = d.message?.content
    if (!Array.isArray(c)) return []
    c.forEach((b: any, i: number) => {
      const id = `${base}-${i}`
      if (b?.type === 'text' && String(b.text ?? '').trim()) items.push({ k: 'assistant', id, ts, text: String(b.text) })
      else if (b?.type === 'thinking' && String(b.thinking ?? '').trim()) items.push({ k: 'thinking', id, ts, text: clip(String(b.thinking), 4000) })
      else if (b?.type === 'tool_use') {
        const input = (b.input ?? {}) as Record<string, unknown>
        items.push({
          k: 'tool', id: String(b.id ?? id), ts, name: String(b.name ?? 'tool'),
          summary: toolSummary(String(b.name ?? ''), input), input: clip(JSON.stringify(input, null, 1), 2000),
          detail: toolDetail(input, String(b.name ?? '')),
          ...editStats(String(b.name ?? ''), input),
        })
      }
    })
    return items
  }
  return []
}

// Baris JSONL dibaca dari belakang per potongan 1 MB, urutannya di tiap potongan tetap maju. from: offset byte baris pertama potongan
function* chunksBackward(fd: number, end: number): Generator<{ rows: any[]; from: number }> {
  let carry = Buffer.alloc(0)
  while (end > 0) {
    const start = Math.max(0, end - (1 << 20))
    const buf = Buffer.alloc(end - start)
    fs.readSync(fd, buf, 0, buf.length, start)
    const data = Buffer.concat([buf, carry])
    let cut = 0
    end = start
    if (start > 0) {
      // baris pertama potongan ini mulai sebelum `start`: simpan untuk digabung dengan potongan sebelumnya.
      // Kalau potongan tidak punya baris baru sama sekali (baris gambar base64 bisa > 1 MB), simpan semuanya.
      const nl = buf.indexOf(10)
      if (nl < 0) {
        carry = data
        continue
      }
      cut = nl + 1
    }
    carry = data.subarray(0, cut)
    const rows: any[] = []
    for (const line of data.subarray(cut).toString('utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        rows.push(JSON.parse(line))
      } catch {
        continue
      }
    }
    yield { rows, from: start + cut }
  }
}

// Batas satu respons: dimulai pesan pengguna (atau notifikasi tugas latar belakang), selesai di pesan Claude tanpa lanjutan tool
const endsTurn = (d: any) => d.type === 'assistant' && !!d.message?.stop_reason && !['tool_use', 'pause_turn'].includes(d.message.stop_reason)
const interrupted = (items: ChatItem[]) => items.some(i => i.k === 'user' && i.text.startsWith('[Request interrupted by user'))
const isPrompt = (items: ChatItem[]) => items.some(i => i.k === 'user')
const isInput = (d: any, items: ChatItem[]) => d.type === 'user' && !items.some(i => i.k === 'tool_result')

// awal respons yang masih berjalan di offset `end`; dicari paling jauh 16 MB ke belakang
function turnStart(fd: number, end: number): number | undefined {
  let next: number | undefined // waktu baris sesudahnya
  for (const { rows, from } of chunksBackward(fd, end)) {
    for (const d of rows.reverse()) {
      if (d.type !== 'user' && d.type !== 'assistant') continue
      const items = toItems(d)
      if (endsTurn(d) || interrupted(items)) return next
      next = Date.parse(d.timestamp)
      if (isPrompt(items)) return next
    }
    if (end - from > 16 << 20) return undefined
  }
  return next
}

// Mengisi `took` di pesan penutup tiap respons. before: pencari awal respons yang dimulai sebelum baris pertama
function withTook(rows: any[], before: () => number | undefined): ChatItem[] {
  const out: ChatItem[] = []
  let start: number | undefined
  let state: 'unknown' | 'open' | 'ended' = 'unknown'
  let closing: { id: string; item?: Extract<ChatItem, { k: 'assistant' }> } | undefined
  for (const d of rows) {
    const items = toItems(d)
    out.push(...items)
    if (d.type !== 'user' && d.type !== 'assistant') continue
    const at = Date.parse(d.timestamp)
    if (interrupted(items)) {
      state = 'ended'
      closing = undefined
      continue
    }
    const more = closing && d.type === 'assistant' && d.message?.id === closing.id // blok lain dari pesan penutup yang sama
    if (isPrompt(items) || (state === 'ended' && !more && (d.type === 'assistant' || isInput(d, items)))) {
      start = at
      state = 'open'
      closing = undefined
    }
    if (!endsTurn(d)) continue
    const text = items.findLast(i => i.k === 'assistant')
    if (state === 'unknown') start = before()
    state = 'ended'
    if (!more) closing = { id: String(d.message.id) }
    if (!text || start === undefined) continue
    if (closing!.item) delete closing!.item.took
    text.took = Math.max(0, at - start)
    closing!.item = text
  }
  return out
}

// Dibaca dari belakang sampai cukup item, jadi sesi ratusan MB tetap cepat dibuka
export function history(f: SessionFile, before: number | undefined, limit: number): HistoryPage {
  const fd = fs.openSync(f.file, 'r')
  try {
    let earliest = Math.min(before ?? f.size, f.size)
    const collected: any[][] = []
    let count = 0
    for (const { rows, from } of chunksBackward(fd, earliest)) {
      collected.unshift(rows)
      count += rows.reduce((n, d) => n + toItems(d).length, 0)
      earliest = from
      if (count >= limit) break
    }
    // tidak dipotong ke `limit`: halaman berikutnya mulai dari `earliest`, jadi item yang dipotong akan hilang
    return { items: withTook(collected.flat(), () => turnStart(fd, earliest)), before: earliest > 0 ? earliest : null }
  } finally {
    fs.closeSync(fd)
  }
}

// Sub-agent tersimpan Claude Code di <sesi>/subagents/agent-<id>.jsonl dengan agent-<id>.meta.json (deskripsi, tipe, toolUseId).
// toolUseId = id pemanggilan Task, sama dengan parent_tool_use_id pesan sub-agent itu (juga saat dilanjutkan lewat SendMessage).
export interface DiskAgent { info: AgentInfo; files: string[] }

export function diskAgents(f: SessionFile): DiskAgent[] {
  const dir = path.join(path.dirname(f.file), f.id, 'subagents')
  let names: string[]
  try {
    names = fs.readdirSync(dir).filter(n => n.endsWith('.meta.json'))
  } catch {
    return []
  }
  const byId = new Map<string, DiskAgent>()
  for (const n of names) {
    const m = readJson<{ toolUseId?: string; agentType?: string; description?: string } | null>(path.join(dir, n), null)
    if (!m?.toolUseId) continue
    const file = path.join(dir, n.replace(/\.meta\.json$/, '.jsonl'))
    let st: fs.Stats
    try {
      st = fs.statSync(file)
    } catch {
      continue
    }
    const cur = byId.get(m.toolUseId)
    if (cur) {
      cur.files.push(file)
      cur.info.endedAt = Math.max(cur.info.endedAt ?? 0, st.mtimeMs)
      cur.info.startedAt = Math.min(cur.info.startedAt, st.birthtimeMs || st.mtimeMs)
    } else {
      byId.set(m.toolUseId, {
        info: { id: m.toolUseId, name: m.agentType || 'agent', description: m.description || 'Sub-agent', status: 'done', startedAt: st.birthtimeMs || st.mtimeMs, endedAt: st.mtimeMs },
        files: [file],
      })
    }
  }
  return [...byId.values()]
}

export function diskAgentItems(files: string[]): ChatItem[] {
  const out: ChatItem[] = []
  for (const file of files.sort()) {
    let text: string
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch {
      continue
    }
    for (const line of text.split('\n')) {
      if (!line.trim()) continue
      try {
        out.push(...toItems(JSON.parse(line)))
      } catch { /* baris terpotong */ }
    }
  }
  return out.length > 400 ? out.slice(-400) : out
}

export function diskAgentById(sessionId: string, agentId: string): DiskAgent | undefined {
  const f = findFile(sessionId)
  return f ? diskAgents(f).find(a => a.info.id === agentId) : undefined
}

// Riwayat mulai dari satu pesan (hasil pencarian): beberapa item sebelum baris di `offset` sebagai konteks, lalu semua item
// sampai akhir berkas. `before` tetap berlaku, jadi riwayat lebih lama masih dimuat saat menggulir ke atas.
const FROM_MAX = 3000
export function historyFrom(f: SessionFile, offset: number): HistoryPage & { cut: boolean } {
  const start = Math.max(0, Math.min(offset, f.size))
  const prev = history(f, start, 12)
  const rows: any[] = []
  let count = 0
  let items: ChatItem[] = []
  let cut = false
  const fd = fs.openSync(f.file, 'r')
  try {
    let pos = start
    let carry = ''
    const CHUNK = 4 << 20
    while (pos < f.size && !cut) {
      const n = Math.min(CHUNK, f.size - pos)
      const buf = Buffer.alloc(n)
      fs.readSync(fd, buf, 0, n, pos)
      pos += n
      const lines = (carry + buf.toString('utf8')).split('\n')
      carry = pos < f.size ? (lines.pop() ?? '') : ''
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const d = JSON.parse(line)
          count += toItems(d).length
          rows.push(d)
        } catch { /* baris terpotong */ }
        if (count >= FROM_MAX) {
          cut = true
          break
        }
      }
    }
    items = [...prev.items, ...withTook(rows, () => turnStart(fd, start))]
  } finally {
    fs.closeSync(fd)
  }
  return { items, before: prev.before, cut }
}
