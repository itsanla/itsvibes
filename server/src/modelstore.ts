import fs from 'node:fs'
import path from 'node:path'
import { STATE_DIR } from './config.ts'
import type { ModelOption, SourceId } from '../../shared/protocol.ts'

// Daftar model yang benar-benar tersedia di tiap sumber, hasil bacaan terakhir yang berhasil (diisi modelregistry.ts), plus model
// yang terakhir dipilih pengguna di sumber itu. Tidak ada nama model yang ditulis di kode: bawaan selalu berasal dari sini.

const FILE = path.join(STATE_DIR, 'model-registry.json')
// model yang tercantum di daftar tetapi ditolak saat dipakai disembunyikan selama ini, lalu boleh dicoba lagi
const REJECT_MS = 24 * 3600_000

interface Saved {
  lists: Record<SourceId, { at: number; models: ModelOption[] }>
  last: Record<SourceId, string>
  rejected: Record<SourceId, Record<string, number>>
}

function load(): Saved {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Partial<Saved>
    return { lists: s.lists ?? {}, last: s.last ?? {}, rejected: s.rejected ?? {} }
  } catch {
    return { lists: {}, last: {}, rejected: {} }
  }
}

const data = load()

function save() {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(data, null, 1))
  fs.renameSync(FILE + '.tmp', FILE)
}

export const listAge = (id: SourceId) => (data.lists[id] ? Date.now() - data.lists[id].at : Infinity)
export const readAt = (id: SourceId) => data.lists[id]?.at || null

export function modelsOf(id: SourceId): ModelOption[] {
  const all = data.lists[id]?.models ?? []
  const bad = data.rejected[id] ?? {}
  const ok = all.filter(m => !(Date.now() - (bad[m.value] ?? 0) < REJECT_MS))
  return ok.some(m => m.value !== 'default') ? ok : all // semuanya ditolak berarti masalahnya bukan di model
}

export const hasModel = (id: SourceId, value: string) => modelsOf(id).some(m => m.value === value)

// mengembalikan true kalau isi daftar berubah
export function setModels(id: SourceId, models: ModelOption[]): boolean {
  const changed = JSON.stringify(data.lists[id]?.models) !== JSON.stringify(models)
  data.lists[id] = { at: Date.now(), models }
  save()
  return changed
}

// daftar lama tetap dipakai sampai yang baru terbaca, tetapi dianggap basi (mis. akun login ulang atau alamat diganti)
export function markStale(id: SourceId) {
  if (!data.lists[id] && !data.rejected[id]) return
  if (data.lists[id]) data.lists[id].at = 0
  delete data.rejected[id]
  save()
}

export function forgetSources(keep: SourceId[]) {
  let gone = false
  for (const part of [data.lists, data.last, data.rejected]) {
    for (const id of Object.keys(part)) if (!keep.includes(id)) gone = delete part[id]
  }
  if (gone) save()
}

export function rememberLast(id: SourceId, value: string) {
  if (data.last[id] === value) return
  data.last[id] = value
  save()
}

export function rejectModel(id: SourceId, value: string) {
  ;(data.rejected[id] ??= {})[value] = Date.now()
  save()
  onReject(id, value)
}
let onReject: (id: SourceId, value: string) => void = () => undefined
export const setRejectHandler = (fn: typeof onReject) => { onReject = fn }

// Model bila sesi tidak memilih: pilihan terakhir pengguna di sumber ini, lalu "default" (Claude Code), lalu urutan pertama dari provider.
// Kosong berarti daftar belum pernah terbaca.
export function defaultOf(id: SourceId): string {
  const list = modelsOf(id)
  const last = data.last[id]
  if (last && (!list.length || list.some(m => m.value === last))) return last
  return (list.find(m => m.value === 'default') ?? list.find(m => !m.more) ?? list[0])?.value ?? ''
}

// jawaban provider yang berarti "model itu tidak ada / tidak boleh dipakai akun ini"
const MODEL_ERROR = /model_not_found|unknown model|invalid model|no such model|\bmodels?\b[^\n]{0,160}(not found|does ?n[o']t exist|may not exist|not available|not supported|is not valid|not have access)/i
export const isModelError = (text: string) => MODEL_ERROR.test(text)
