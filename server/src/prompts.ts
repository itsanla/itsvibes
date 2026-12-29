import fs from 'node:fs'
import path from 'node:path'
import { STATE_DIR } from './config.ts'
import type { PromptItem, PromptList, PromptPush } from '../../shared/protocol.ts'

// Cadangan prompt dari kolom ketik web. Yang terkirim dan versi lama yang terhapus ditambahkan ke log.jsonl (tidak pernah
// dipotong), draf yang sedang diketik satu per sesi di drafts.json. Isinya hanya hilang kalau dihapus dari overlay riwayat.

const DIR = path.join(STATE_DIR, 'prompts')
const LOG = path.join(DIR, 'log.jsonl')
const DRAFTS = path.join(DIR, 'drafts.json')
export const PROMPTS_MAX = 8 * 1024 * 1024 // satu kiriman, klien mengirim bertahap
const LIMIT = 200

type Draft = { text: string; at: number }
let log: PromptItem[] | null = null
let ids = new Set<string>()
let drafts: Record<string, Draft> | null = null

const isSession = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{0,64}$/.test(v)
const isText = (v: unknown): v is string => typeof v === 'string' && !!v.trim()
const isAt = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

function writeSafe(file: string, data: string) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  fs.writeFileSync(`${file}.tmp`, data, { mode: 0o600 })
  fs.renameSync(`${file}.tmp`, file)
}

function readFile(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw e // jangan dianggap kosong: penulisan berikutnya akan menimpa cadangan yang masih ada
  }
}

function loadLog(): PromptItem[] {
  if (log) return log
  const out: PromptItem[] = []
  for (const line of readFile(LOG).split('\n')) {
    if (!line) continue
    try {
      const v = JSON.parse(line) as PromptItem
      if (typeof v.id === 'string' && isText(v.text)) out.push(v)
    } catch {
      // baris terpotong (server mati saat menulis): lewati, sisanya tetap terbaca
    }
  }
  ids = new Set(out.map(x => x.id))
  return (log = out)
}

function loadDrafts(): Record<string, Draft> {
  if (drafts) return drafts
  const raw = readFile(DRAFTS)
  try {
    drafts = Object.assign(Object.create(null) as Record<string, Draft>, raw ? JSON.parse(raw) : {})
  } catch {
    fs.copyFileSync(DRAFTS, `${DRAFTS}.bad`)
    drafts = Object.create(null) as Record<string, Draft>
  }
  return drafts!
}

function push(input: PromptPush) {
  const list = loadLog()
  const added: PromptItem[] = []
  for (const x of Array.isArray(input.items) ? input.items : []) {
    // id dibuat klien: kiriman yang diulang karena koneksi putus tidak tercatat dua kali
    if (typeof x?.id !== 'string' || !/^[\w-]{8,64}$/.test(x.id) || ids.has(x.id) || !isSession(x.session) || !isText(x.text) || !isAt(x.at)) continue
    ids.add(x.id)
    added.push({ id: x.id, kind: x.kind === 'old' ? 'old' : 'sent', session: x.session, text: x.text, at: x.at })
  }
  if (added.length) {
    try {
      fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
      // baris kosong di depan memutus baris terakhir yang mungkin terpotong
      fs.appendFileSync(LOG, `\n${added.map(x => JSON.stringify(x)).join('\n')}\n`, { mode: 0o600 })
    } catch (e) {
      for (const x of added) ids.delete(x.id)
      throw e
    }
    list.push(...added)
  }
  if (Array.isArray(input.drafts) && input.drafts.length) {
    const next = Object.assign(Object.create(null) as Record<string, Draft>, loadDrafts())
    for (const d of input.drafts) {
      if (!isSession(d?.session) || typeof d.text !== 'string' || !isAt(d.at) || (next[d.session]?.at ?? 0) > d.at) continue
      if (d.text.trim()) next[d.session] = { text: d.text, at: d.at }
      else delete next[d.session]
    }
    writeSafe(DRAFTS, JSON.stringify(next))
    drafts = next
  }
}

// terbaru di atas; teks yang sama (misalnya "lanjut") cukup sekali
function list(q: string, sentOnly: boolean): PromptList {
  const needle = q.trim().toLowerCase()
  const live = sentOnly ? [] : Object.entries(loadDrafts()).map(([session, d]): PromptItem => ({ id: `draft:${session}`, kind: 'draft', session, ...d }))
  const rows = [...loadLog().filter(x => !sentOnly || x.kind === 'sent'), ...live].sort((a, b) => b.at - a.at)
  const seen = new Set<string>()
  const items: PromptItem[] = []
  let total = 0
  for (const x of rows) {
    const key = x.text.trim()
    if (seen.has(key)) continue
    seen.add(key)
    if (needle && !key.toLowerCase().includes(needle)) continue
    total++
    if (items.length < LIMIT) items.push(x)
  }
  return { items, total }
}

// menghapus satu entri berarti menghapus semua salinan teks yang sama, supaya tidak muncul lagi dari catatan yang lebih lama
function remove(text: string) {
  const key = text.trim()
  const kept = loadLog().filter(x => x.text.trim() !== key)
  if (kept.length !== loadLog().length) {
    writeSafe(LOG, kept.map(x => JSON.stringify(x) + '\n').join(''))
    log = kept
  }
  const next = Object.assign(Object.create(null) as Record<string, Draft>, loadDrafts())
  const hit = Object.keys(next).filter(s => next[s].text.trim() === key)
  if (!hit.length) return
  for (const s of hit) delete next[s]
  writeSafe(DRAFTS, JSON.stringify(next))
  drafts = next
}

export function promptsApi(method: string, url: URL, input: Record<string, unknown>): [number, unknown] {
  if (method === 'GET') return [200, list(url.searchParams.get('q') ?? '', url.searchParams.get('sent') === '1')]
  if (method === 'POST') {
    push(input as unknown as PromptPush)
    return [200, { ok: true }]
  }
  if (method === 'DELETE') {
    if (!isText(input.text)) return [400, { error: 'text wajib diisi' }]
    remove(input.text)
    return [200, { ok: true }]
  }
  return [405, { error: 'Gunakan GET, POST, atau DELETE' }]
}
