import type { PromptItem, PromptList, PromptPush } from '../../../shared/protocol'
import { client } from '../lib/client'
import { loadPrompts, recordPrompt, savePrompts } from '../lib/promptHistory'

// Cadangan prompt web. Setiap ketikan langsung ke localStorage, lalu dikirim ke Bima setengah detik setelah berhenti mengetik.
// Yang belum diterima Bima tetap di antrean localStorage (koneksi putus, halaman ditutup, server lama) dan dikirim ulang.

const DRAFT = 'itsvibes.draft.'
const QUEUE = 'itsvibes.promptq'
const DIRTY = 'itsvibes.promptdirty'
const MIGRATED = 'itsvibes.promptmig'
const WAIT = 500
const RETRY = 15_000
const CHUNK = 1024 * 1024
const MIN_OLD = 10 // tulisan lebih pendek dari ini tidak dicatat sebagai versi lama

// cadangan di memori kalau localStorage penuh atau tidak tersedia: tetap terkirim selama halaman terbuka
const mem = new Map<string, string>()
function get(key: string): string | null {
  const m = mem.get(key)
  if (m !== undefined) return m
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}
function set(key: string, value: string) {
  try {
    if (value) window.localStorage.setItem(key, value)
    else window.localStorage.removeItem(key)
    mem.delete(key)
  } catch {
    mem.set(key, value)
  }
}
function read<T>(key: string, empty: T): T {
  try {
    return (JSON.parse(get(key) || 'null') as T | null) ?? empty
  } catch {
    return empty
  }
}
const queue = () => read<PromptItem[]>(QUEUE, [])
const dirty = () => read<Record<string, number>>(DIRTY, {}) // sesi yang drafnya belum diterima Bima: waktu diketik

export const readDraft = (key: string) => get(DRAFT + key) ?? ''

const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('')
const item = (kind: 'sent' | 'old', session: string, text: string, at = Date.now()): PromptItem => ({ id: uid(), kind, session, text, at })
const enqueue = (...x: PromptItem[]) => set(QUEUE, JSON.stringify([...queue(), ...x]))

// ---------- pengiriman ----------

let timer: ReturnType<typeof setTimeout> | undefined
let sending = false
function later(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => void flush(), ms)
}

async function flush() {
  if (sending) return
  const items: PromptItem[] = []
  let size = 0
  for (const x of queue()) {
    if (items.length && size + x.text.length > CHUNK) break
    items.push(x)
    size += x.text.length
  }
  const marks = Object.entries(dirty())
  if (!items.length && !marks.length) return
  sending = true
  let wait = 0
  try {
    const push: PromptPush = { items, drafts: marks.map(([session, at]) => ({ session, at, text: readDraft(session) })) }
    await client.pushPrompts(push)
    const done = new Set(items.map(x => x.id))
    const rest = queue().filter(x => !done.has(x.id))
    set(QUEUE, rest.length ? JSON.stringify(rest) : '')
    // draf yang berubah lagi selama pengiriman tetap ditandai
    const left = Object.fromEntries(Object.entries(dirty()).filter(([s, at]) => !marks.some(m => m[0] === s && m[1] === at)))
    set(DIRTY, Object.keys(left).length ? JSON.stringify(left) : '')
    if (rest.length || Object.keys(left).length) wait = WAIT
  } catch {
    wait = RETRY
  } finally {
    sending = false
  }
  if (wait) later(wait)
}

// ---------- draf ----------

// versi terpanjang draf per sesi sejak terakhir dicatat; dibandingkan supaya tulisan yang terhapus sekaligus maupun perlahan tidak hilang
const peaks = new Map<string, string>()

// kurang dari separuh `peak` yang masih utuh (awalan + akhiran sama) berarti tulisan itu terhapus atau tertimpa
function lost(peak: string, cur: string): boolean {
  const max = Math.min(peak.length, cur.length)
  let a = 0
  while (a < max && peak[a] === cur[a]) a++
  let b = 0
  while (b < max - a && peak[peak.length - 1 - b] === cur[cur.length - 1 - b]) b++
  return a + b < peak.length / 2
}

export function saveDraft(key: string, text: string) {
  const peak = peaks.get(key) ?? readDraft(key)
  if (lost(peak, text)) {
    // prompt dari riwayat yang hanya dilihat-lihat sudah tercatat, tidak perlu dicatat lagi
    if (peak.trim().length >= MIN_OLD && !loadPrompts().includes(peak.trim())) enqueue(item('old', key, peak))
    peaks.set(key, text)
  } else {
    peaks.set(key, text.length >= peak.length ? text : peak)
  }
  set(DRAFT + key, text)
  set(DIRTY, JSON.stringify({ ...dirty(), [key]: Date.now() }))
  later(WAIT)
}

// prompt terkirim: `key` = draf asalnya ('new' untuk sesi baru), `session` = sesi yang menerimanya
export function sentPrompt(key: string, session: string, text: string) {
  const t = text.trim()
  if (t) {
    recordPrompt(t)
    enqueue(item('sent', session, t))
  }
  peaks.set(key, '')
  later(WAIT)
}

// ---------- riwayat ----------

// sekali saat web dibuka: riwayat dan draf lama di browser ini ikut dicadangkan, lalu riwayat terkirim dari Bima
// (termasuk dari browser lain) dipakai untuk Alt+panah
let started = false
export function startPromptStore() {
  if (started) return
  started = true
  if (!get(MIGRATED)) {
    // waktu aslinya tidak tercatat: diberi nomor urut kecil supaya urutannya tetap dan tampil sebagai "sebelum dicadangkan"
    enqueue(...loadPrompts().map((t, i) => item('sent', '', t, i + 1)))
    try {
      const now = Date.now()
      const marks: Record<string, number> = {}
      for (const k of Object.keys(window.localStorage)) if (k.startsWith(DRAFT)) marks[k.slice(DRAFT.length)] = now
      set(DIRTY, JSON.stringify({ ...marks, ...dirty() }))
    } catch {
      // penyimpanan browser tidak tersedia: tidak ada draf lama
    }
    set(MIGRATED, '1')
  }
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && void flush())
  window.addEventListener('online', () => later(0))
  void flush().then(async () => {
    const { items } = await client.prompts('', true)
    if (items.length && !queue().some(x => x.kind === 'sent')) savePrompts(items.map(x => x.text.trim()).reverse())
  }).catch(() => undefined)
}

// isi overlay. Bima tidak terjangkau: yang ada di browser ini saja (`local`)
export async function findPrompts(q: string): Promise<PromptList & { local?: boolean }> {
  try {
    await flush()
    return await client.prompts(q)
  } catch {
    const drafts: PromptItem[] = []
    try {
      for (const k of Object.keys(window.localStorage)) {
        const session = k.slice(DRAFT.length)
        if (k.startsWith(DRAFT)) drafts.push({ id: `draft:${session}`, kind: 'draft', session, text: readDraft(session), at: dirty()[session] ?? 1 })
      }
    } catch {
      // penyimpanan browser tidak tersedia
    }
    const sent = loadPrompts().map((t, i): PromptItem => ({ id: `lokal:${i}`, kind: 'sent', session: '', text: t, at: i + 1 }))
    const seen = new Set<string>()
    const items = [...queue(), ...drafts, ...sent].sort((a, b) => b.at - a.at).filter(x => {
      const t = x.text.trim()
      if (!t || seen.has(t) || !t.toLowerCase().includes(q.trim().toLowerCase())) return false
      seen.add(t)
      return true
    })
    return { items: items.slice(0, 200), total: items.length, local: true }
  }
}

export async function removePrompt(text: string) {
  const t = text.trim()
  await client.deletePrompt(text)
  savePrompts(loadPrompts().filter(x => x !== t))
  const rest = queue().filter(x => x.text.trim() !== t)
  set(QUEUE, rest.length ? JSON.stringify(rest) : '')
}

// ---------- memasukkan prompt dari overlay ke kolom ketik ----------

let sink: ((t: string) => void) | null = null
let waiting: string | null = null

export function bindComposer(fn: (t: string) => void) {
  sink = fn
  if (waiting !== null) {
    const t = waiting
    waiting = null
    fn(t)
  }
  return () => {
    if (sink === fn) sink = null
  }
}

// false = tidak ada kolom ketik di layar ini; teksnya dipasang begitu kolom ketik berikutnya terbuka
export function insertPrompt(text: string): boolean {
  if (sink) {
    sink(text)
    return true
  }
  waiting = text
  return false
}
