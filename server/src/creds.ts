import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { CONFIG_DIR } from './config.ts'
import type { CredGroup, CredImport, CredReveal, CredTotpFeed } from '../../shared/protocol.ts'
import { parseSeed, totpAt, windowEnd } from './totp.ts'

// Kredensial untuk agen AI (halaman Cred): disimpan di Bima, tidak pernah masuk percakapan. Agen hanya tahu NAMA variabel
// (ODOO_URL, ODOO_PASSWORD, ...); nilainya baru disuntikkan saat perintah dijalankan lewat `itsvibes cred run`, dan keluaran perintah
// disensor sebelum dibaca agen. Ini penjaga, bukan sandbox: agen berjalan sebagai user yang sama dengan server.

export const CRED_FILE = path.join(CONFIG_DIR, 'creds.json')
// hash password halaman Cred (scrypt); password aslinya tidak pernah disimpan
export const LOCK_FILE = path.join(CONFIG_DIR, 'cred-lock.json')
// koneksi Google (OAuth2) sengaja di luar berkas grup: variabel sistem yang tidak ikut `itsvibes cred list/run` (lihat googleoauth.ts)
export const GOOGLE_ENV = path.join(CONFIG_DIR, 'google.env')

// jenis tiap grup (PAT, MCP, OAuth, SSH, TOTP, ...) dan waktu terakhir diubah; bukan rahasia, jadi di berkas terpisah
export const META_FILE = path.join(CONFIG_DIR, 'cred-meta.json')
// cadangan sebelum tiap perubahan struktur lewat CLI (ganti nama, pindah, hapus) untuk `itsvibes cred undo`; berisi nilai, jadi dijaga hook
export const HISTORY_DIR = path.join(CONFIG_DIR, 'cred-history')
const HISTORY_KEEP = 30
export const DEFAULT_TYPE = 'JAVAN'
const TOTP_TYPE = 'TOTP' // grup jenis ini berisi kunci SEED; tab Cred menghitung kode 6 digitnya
const SEED_MASK = '(seed TOTP: tidak ditulis ke spreadsheet)'

export class CredError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

type Store = Record<string, Record<string, string>> // grup -> KUNCI -> nilai

const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/
// nilai sependek ini (db "odoo", user "admin") bukan rahasia dan akan merusak keluaran kalau disensor
const MIN_MASK = 6

export const varName = (group: string, key: string) => `${group}_${key}`.toUpperCase().replace(/-/g, '_')

function read(): Store {
  const out: Store = {}
  try {
    const data = JSON.parse(fs.readFileSync(CRED_FILE, 'utf8')) as Record<string, unknown>
    for (const [g, fields] of Object.entries(data)) {
      if (!NAME.test(g) || !fields || typeof fields !== 'object') continue
      out[g] = {}
      for (const [k, v] of Object.entries(fields)) if (KEY.test(k) && typeof v === 'string') out[g][k.toUpperCase()] = v
    }
  } catch {
    // belum ada atau rusak: mulai kosong
  }
  return out
}

function write(all: Store) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  const tmp = `${CRED_FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, CRED_FILE)
}

type Meta = Record<string, { type: string; updated: string }>

function readMeta(): Meta {
  try {
    const d = JSON.parse(fs.readFileSync(META_FILE, 'utf8')) as Meta
    if (!d || typeof d !== 'object') return {}
    for (const m of Object.values(d)) if (m?.type === 'Lainnya') m.type = DEFAULT_TYPE // nama bawaan lama, diganti 4 Des
    return d
  } catch {
    return {}
  }
}

function writeMeta(m: Meta) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  fs.writeFileSync(`${META_FILE}.tmp`, JSON.stringify(m, null, 2), { mode: 0o600 })
  fs.renameSync(`${META_FILE}.tmp`, META_FILE)
}

// nama jenis jadi nama folder di sidebar dan nama sheet di spreadsheet: dipangkas, tanpa karakter yang ditolak Google Sheets
const normType = (t: unknown) => (typeof t === 'string' ? t.replace(/[[\]*?:/\\']/g, '').trim().slice(0, 24) : '') || DEFAULT_TYPE

// sinkronisasi otomatis (credsync.ts) mendaftar di sini, supaya modul ini tidak bergantung padanya
let changed: (() => void) | null = null
export const onCredChange = (fn: () => void) => { changed = fn }

// daftar untuk UI dan agen: nama grup, jenis, dan variabel saja, tidak pernah nilainya
export function listCreds(): CredGroup[] {
  const meta = readMeta()
  return Object.entries(read())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, f]) => ({ name, type: meta[name]?.type ?? DEFAULT_TYPE, fields: Object.entries(f).map(([key, v]) => ({ key, variable: varName(name, key), ...(v === '' ? { empty: true } : {}) })) }))
}

// isi lengkap untuk spreadsheet (pilihan pemilik: nilai ikut ditulis); hanya dipakai sinkronisasi di server
export function credsForSync(): { name: string; type: string; updated: string; fields: { key: string; variable: string; value: string }[] }[] {
  const meta = readMeta()
  return Object.entries(read())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, f]) => ({
      name,
      type: meta[name]?.type ?? DEFAULT_TYPE,
      updated: meta[name]?.updated ?? '',
      // seed TOTP tidak ikut ke spreadsheet: bocornya seed sama dengan bocornya faktor kedua, dan kodenya cukup dilihat di tab Cred
      fields: Object.entries(f).map(([key, value]) => ({ key, variable: varName(name, key), value: key === 'SEED' && meta[name]?.type === TOTP_TYPE ? SEED_MASK : value })),
    }))
}

// isi satu grup. Nilai kosong pada kunci yang sudah ada berarti "tetap seperti tersimpan"; kunci yang tidak dikirim dihapus
export function saveCred(name: string, fields: { key: string; value?: string }[], type?: unknown): CredGroup[] {
  if (!NAME.test(name)) throw new CredError('Nama grup hanya huruf kecil, angka, - dan _ (maksimal 32 karakter, diawali huruf atau angka)')
  if (name === 'google') throw new CredError('Nama google dipakai koneksi Google. Pilih nama lain')
  const all = read()
  const old = all[name] ?? {}
  const next: Record<string, string> = {}
  for (const f of fields) {
    const key = String(f.key ?? '').trim()
    if (!KEY.test(key)) throw new CredError(`Nama kunci "${key}" tidak valid: huruf, angka, dan _ (diawali huruf)`)
    const up = key.toUpperCase()
    if (up in next) throw new CredError(`Kunci ${up} dobel`)
    const value = typeof f.value === 'string' && f.value !== '' ? f.value : old[up]
    if (value === undefined) throw new CredError(`Kunci ${up} belum ada isinya`)
    next[up] = value
  }
  if (!Object.keys(next).length) throw new CredError('Isi minimal satu kunci')
  all[name] = next
  write(all)
  const meta = readMeta()
  meta[name] = { type: type === undefined ? (meta[name]?.type ?? DEFAULT_TYPE) : normType(type), updated: new Date().toISOString() }
  writeMeta(meta)
  changed?.()
  return listCreds()
}

// kode TOTP berjalan untuk semua grup jenis TOTP yang punya SEED. Tanpa password halaman: yang keluar hanya kode 6 digit yang berlaku
// sekitar 30 detik, seed-nya tetap di server. Seed yang tidak valid dikirim sebagai code null supaya UI bisa menandainya
export function totpFeed(now = Date.now()): CredTotpFeed {
  const meta = readMeta()
  const items: CredTotpFeed['items'] = []
  for (const [name, f] of Object.entries(read()).sort(([a], [b]) => a.localeCompare(b))) {
    if (meta[name]?.type !== TOTP_TYPE || !f.SEED) continue
    const p = parseSeed(f.SEED)
    items.push(p ? { name, code: totpAt(p, now), period: p.period, expires: windowEnd(p, now) } : { name, code: null, period: 30, expires: 0 })
  }
  return { now, items }
}

// untuk migrasi koneksi Google lama (dulu grup kredensial biasa): ambil satu grup sekaligus menghapusnya
export function takeGroup(name: string): Record<string, string> | undefined {
  const all = read()
  const g = all[name]
  if (!g) return undefined
  delete all[name]
  write(all)
  return g
}

// pindahkan grup ke jenis (kategori) lain; jenis baru terbentuk dengan sendirinya. Hanya label, nilai tidak disentuh, jadi agen boleh
// memakainya lewat `itsvibes cred type`. Waktu "Diubah" tetap, karena isinya tidak berubah.
export function setCredType(names: string[], type: string): CredGroup[] {
  const all = read()
  const missing = names.filter(n => !(n in all))
  if (!names.length) throw new CredError('Sebutkan minimal satu grup')
  if (missing.length) throw new CredError(`Grup tidak ada: ${missing.join(', ')}. Lihat: itsvibes cred type`, 404)
  if (!type.trim()) throw new CredError('Nama jenis kosong')
  const meta = readMeta()
  snapshot(`type ${names.join(',')} ${normType(type)}`) // jenis juga bisa dibatalkan dengan `itsvibes cred undo`
  for (const n of names) meta[n] = { type: normType(type), updated: meta[n]?.updated ?? '' }
  writeMeta(meta)
  changed?.()
  return listCreds()
}

// ---- Struktur lewat CLI (agen boleh): ganti nama grup/kunci, pindah kunci antar grup, tambah kunci kosong, hapus.
// Nilai tidak pernah keluar dari sini: dipindah apa adanya di dalam berkas. Tiap operasi menyimpan cadangan dulu (`itsvibes cred undo`).

interface Snapshot { at: string; label: string; creds: Store; meta: Meta }

function snapshot(label: string) {
  fs.mkdirSync(HISTORY_DIR, { recursive: true, mode: 0o700 })
  const at = new Date().toISOString()
  const file = path.join(HISTORY_DIR, `${at.replace(/[:.]/g, '-')}.json`)
  fs.writeFileSync(file, JSON.stringify({ at, label, creds: read(), meta: readMeta() } satisfies Snapshot), { mode: 0o600 })
  const all = fs.readdirSync(HISTORY_DIR).filter(f => f.endsWith('.json')).sort()
  for (const old of all.slice(0, Math.max(0, all.length - HISTORY_KEEP))) fs.rmSync(path.join(HISTORY_DIR, old), { force: true })
}

const now = () => new Date().toISOString()
const groupName = (n: string) => {
  if (!NAME.test(n)) throw new CredError(`Nama grup "${n}" tidak valid: huruf kecil, angka, - dan _ (maksimal 32, diawali huruf/angka)`)
  return n
}
const keyName = (k: string) => {
  if (!KEY.test(k)) throw new CredError(`Nama kunci "${k}" tidak valid: huruf, angka, dan _ (diawali huruf, maksimal 40)`)
  return k.toUpperCase()
}
function need(all: Store, g: string) {
  if (!(g in all)) throw new CredError(`Grup ${g} tidak ada. Lihat: itsvibes cred list`, 404)
  return all[g]
}

// satu perubahan struktur: cadangan, ubah salinan, tulis berkas dan meta, beri tahu sinkronisasi
function mutate(label: string, fn: (all: Store, meta: Meta) => void): CredGroup[] {
  const all = read()
  const meta = readMeta()
  fn(all, meta)
  snapshot(label)
  write(all)
  for (const g of Object.keys(meta)) if (!(g in all)) delete meta[g]
  writeMeta(meta)
  changed?.()
  return listCreds()
}

export function renameGroup(from: string, to: string): CredGroup[] {
  return mutate(`rename ${from} ${to}`, (all, meta) => {
    need(all, from)
    groupName(to)
    if (to === 'google') throw new CredError('Nama google dipakai koneksi Google. Pilih nama lain')
    if (to in all) throw new CredError(`Grup ${to} sudah ada. Pindahkan kuncinya dengan: itsvibes cred key move ${from} <KUNCI...> ${to}`, 409)
    all[to] = all[from]
    delete all[from]
    meta[to] = { type: meta[from]?.type ?? DEFAULT_TYPE, updated: meta[from]?.updated ?? now() }
  })
}

export function renameKey(group: string, from: string, to: string): CredGroup[] {
  return mutate(`key rename ${group} ${from} ${to}`, (all, meta) => {
    const g = need(all, group)
    const a = keyName(from)
    const b = keyName(to)
    if (!(a in g)) throw new CredError(`Kunci ${a} tidak ada di grup ${group}`, 404)
    if (b in g) throw new CredError(`Kunci ${b} sudah ada di grup ${group}`, 409)
    // urutan kunci dipertahankan
    all[group] = Object.fromEntries(Object.entries(g).map(([k, v]) => (k === a ? [b, v] : [k, v])))
    meta[group] = { type: meta[group]?.type ?? DEFAULT_TYPE, updated: now() }
  })
}

// pindah satu atau beberapa kunci ke grup lain (dibuat bila belum ada); grup asal yang jadi kosong dihapus
export function moveKeys(from: string, keys: string[], to: string, opts: { as?: string; type?: string } = {}): CredGroup[] {
  return mutate(`key move ${from} ${keys.join(',')} ${to}`, (all, meta) => {
    const src = need(all, from)
    groupName(to)
    if (from === to) throw new CredError('Grup asal dan tujuan sama. Untuk ganti nama kunci pakai: itsvibes cred key rename')
    if (to === 'google') throw new CredError('Nama google dipakai koneksi Google. Pilih nama lain')
    const ks = keys.map(keyName)
    if (!ks.length) throw new CredError('Sebutkan minimal satu kunci')
    if (opts.as !== undefined && ks.length !== 1) throw new CredError('--as hanya untuk memindahkan satu kunci')
    const fresh = !(to in all)
    const dst = all[to] ?? {}
    for (const k of ks) {
      if (!(k in src)) throw new CredError(`Kunci ${k} tidak ada di grup ${from}`, 404)
      const target = opts.as !== undefined ? keyName(opts.as) : k
      if (target in dst) throw new CredError(`Kunci ${target} sudah ada di grup ${to}. Pakai --as=NAMA_LAIN atau ganti namanya dulu`, 409)
      dst[target] = src[k]
      delete src[k]
    }
    all[to] = dst
    meta[to] = { type: fresh ? normType(opts.type ?? meta[from]?.type) : opts.type !== undefined ? normType(opts.type) : (meta[to]?.type ?? DEFAULT_TYPE), updated: now() }
    if (Object.keys(src).length) meta[from] = { type: meta[from]?.type ?? DEFAULT_TYPE, updated: now() }
    else delete all[from]
  })
}

// kunci baru tanpa nilai (Aan yang mengisinya di tab Cred); grup dibuat bila belum ada
export function addKeys(group: string, keys: string[], type?: string): CredGroup[] {
  return mutate(`key add ${group} ${keys.join(',')}`, (all, meta) => {
    groupName(group)
    if (group === 'google') throw new CredError('Nama google dipakai koneksi Google. Pilih nama lain')
    const ks = keys.map(keyName)
    if (!ks.length) throw new CredError('Sebutkan minimal satu kunci')
    const fresh = !(group in all)
    const g = all[group] ?? {}
    for (const k of ks) {
      if (k in g) throw new CredError(`Kunci ${k} sudah ada di grup ${group}`, 409)
      g[k] = ''
    }
    all[group] = g
    meta[group] = { type: type !== undefined ? normType(type) : fresh ? DEFAULT_TYPE : (meta[group]?.type ?? DEFAULT_TYPE), updated: now() }
  })
}

export function deleteKeys(group: string, keys: string[]): CredGroup[] {
  return mutate(`key delete ${group} ${keys.join(',')}`, (all, meta) => {
    const g = need(all, group)
    const ks = keys.map(keyName)
    if (!ks.length) throw new CredError('Sebutkan minimal satu kunci')
    for (const k of ks) {
      if (!(k in g)) throw new CredError(`Kunci ${k} tidak ada di grup ${group}`, 404)
      delete g[k]
    }
    if (!Object.keys(g).length) delete all[group]
    else meta[group] = { type: meta[group]?.type ?? DEFAULT_TYPE, updated: now() }
  })
}

export function removeGroup(group: string): CredGroup[] {
  return mutate(`delete ${group}`, all => {
    need(all, group)
    delete all[group]
  })
}

// impor massal beserta nilainya (mis. migrasi dari Vaultwarden oleh skrip yang nilainya tidak pernah dicetak): grup baru sekaligus,
// satu cadangan untuk semuanya jadi `itsvibes cred undo` membatalkan seluruh impor. Grup yang sudah ada tidak ditimpa: ditolak semua
export function importGroups(label: string, groups: { name: string; type: string; fields: Record<string, string> }[]): number {
  mutate(label, (all, meta) => {
    for (const g of groups) {
      if (!NAME.test(g.name) || g.name === 'google') throw new CredError(`Nama grup ${g.name} tidak valid`)
      if (all[g.name]) throw new CredError(`Grup ${g.name} sudah ada`)
      const fields: Record<string, string> = {}
      for (const [k, v] of Object.entries(g.fields)) {
        if (!KEY.test(k)) throw new CredError(`Nama kunci ${k} di grup ${g.name} tidak valid`)
        if (typeof v !== 'string') throw new CredError(`Isi kunci ${k} di grup ${g.name} harus teks`)
        fields[k.toUpperCase()] = v
      }
      if (!Object.keys(fields).length) throw new CredError(`Grup ${g.name} tanpa kunci`)
      all[g.name] = fields
      meta[g.name] = { type: normType(g.type), updated: now() }
    }
  })
  return groups.length
}

// Impor satu berkas JSON dari tab Cred: { "grup": { "KUNCI": "nilai" } }. Seluruh berkas masuk ke satu jenis (folder).
// Nama dirapikan (grup huruf kecil, kunci huruf besar, spasi jadi - atau _). Semua yang salah dikumpulkan jadi satu pesan yang hanya
// menyebut nama grup dan kunci, tidak pernah nilainya.
const IMPORT_GROUPS = 500
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export function parseImport(text: string): { name: string; fields: Record<string, string> }[] {
  let data: unknown
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (e) {
    // pesan asli JSON.parse bisa memuat potongan isi berkas, jadi hanya letaknya yang diambil
    const at = /line (\d+) column (\d+)/.exec((e as Error).message)
    throw new CredError(`Berkas ini bukan JSON yang valid${at ? ` (periksa baris ${at[1]}, kolom ${at[2]})` : ''}`)
  }
  if (!isObject(data)) throw new CredError('Isi berkas harus objek: { "nama-grup": { "KUNCI": "nilai" } }')
  const entries = Object.entries(data)
  if (!entries.length) throw new CredError('Berkas ini tidak berisi grup')
  if (entries.length > IMPORT_GROUPS) throw new CredError(`Terlalu banyak grup (maksimal ${IMPORT_GROUPS} per berkas)`)
  const existing = read()
  const errors: string[] = []
  const out = new Map<string, Record<string, string>>()
  for (const [rawName, rawFields] of entries) {
    const name = rawName.trim().toLowerCase().replace(/\s+/g, '-')
    const label = `Grup "${rawName.slice(0, 40)}"`
    if (!NAME.test(name)) errors.push(`${label}: nama hanya huruf, angka, - dan _ (maksimal 32 karakter)`)
    else if (name === 'google') errors.push(`${label}: nama ini dipakai koneksi Google`)
    else if (Object.hasOwn(existing, name)) errors.push(`${label}: sudah ada di Cred`)
    else if (out.has(name)) errors.push(`${label}: dobel di berkas ini`)
    if (!isObject(rawFields) || !Object.keys(rawFields).length) {
      errors.push(`${label}: isinya harus { "KUNCI": "nilai" }, minimal satu kunci`)
      continue
    }
    const fields: Record<string, string> = {}
    for (const [rawKey, v] of Object.entries(rawFields)) {
      const key = rawKey.trim().toUpperCase().replace(/[\s-]+/g, '_')
      if (!KEY.test(key)) errors.push(`${label}: kunci "${rawKey.slice(0, 40)}" hanya huruf, angka, dan _ (diawali huruf, maksimal 40)`)
      else if (Object.hasOwn(fields, key)) errors.push(`${label}: kunci ${key} dobel`)
      else if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') errors.push(`${label}: nilai ${key} harus teks`)
      else fields[key] = String(v)
    }
    out.set(name, fields)
  }
  if (errors.length) throw new CredError([...errors.slice(0, 8), ...(errors.length > 8 ? [`dan ${errors.length - 8} masalah lain`] : [])].join('\n'))
  return [...out].map(([name, fields]) => ({ name, fields }))
}

// check: hanya memeriksa dan mengembalikan nama grup dan variabelnya untuk pratinjau. Impor ditolak utuh kalau ada satu saja yang salah.
export function importCreds(text: string, type: string, check: boolean): CredImport | CredGroup[] {
  const groups = parseImport(text)
  if (check) {
    return { groups: groups.map(g => ({ name: g.name, fields: Object.entries(g.fields).map(([key, v]) => ({ key, variable: varName(g.name, key), ...(v === '' ? { empty: true } : {}) })) })) }
  }
  const folder = type.trim() ? normType(type) : ''
  if (!folder || (folder === DEFAULT_TYPE && type.trim().toUpperCase() !== DEFAULT_TYPE)) throw new CredError('Nama folder kosong atau tidak valid')
  importGroups(`import ${folder} (${groups.length} grup)`, groups.map(g => ({ ...g, type: folder })))
  return listCreds()
}

// daftar cadangan terbaru dulu (tanpa isi), dan pemulihan cadangan terakhir. Cadangan yang dipulihkan dihapus,
// jadi undo berulang mundur satu langkah tiap kali.
export function credHistory(): { at: string; label: string }[] {
  try {
    return fs.readdirSync(HISTORY_DIR).filter(f => f.endsWith('.json')).sort().reverse().map(f => {
      const s = JSON.parse(fs.readFileSync(path.join(HISTORY_DIR, f), 'utf8')) as Snapshot
      return { at: s.at, label: s.label }
    })
  } catch {
    return []
  }
}

export function undoCred(): { label: string; groups: CredGroup[] } {
  const files = fs.existsSync(HISTORY_DIR) ? fs.readdirSync(HISTORY_DIR).filter(f => f.endsWith('.json')).sort() : []
  const last = files.pop()
  if (!last) throw new CredError('Tidak ada perubahan yang bisa dibatalkan', 404)
  const file = path.join(HISTORY_DIR, last)
  const s = JSON.parse(fs.readFileSync(file, 'utf8')) as Snapshot
  write(s.creds)
  writeMeta(s.meta)
  fs.rmSync(file, { force: true })
  changed?.()
  return { label: s.label, groups: listCreds() }
}

export function deleteCred(name: string): CredGroup[] {
  const all = read()
  if (!(name in all)) throw new CredError('Grup tidak ada', 404)
  delete all[name]
  write(all)
  const meta = readMeta()
  delete meta[name]
  writeMeta(meta)
  changed?.()
  return listCreds()
}

export function credsApi(method: string, name: string, input: Record<string, unknown>): [number, unknown] {
  try {
    if (!name) return method === 'GET' ? [200, listCreds()] : [405, { error: 'Gunakan GET' }]
    if (method === 'PUT') return [200, saveCred(name, Array.isArray(input.fields) ? (input.fields as { key: string; value?: string }[]) : [], input.type)]
    if (method === 'DELETE') return [200, deleteCred(name)]
    return [405, { error: 'Gunakan PUT atau DELETE' }]
  } catch (e) {
    if (e instanceof CredError) return [e.status, { error: e.message }]
    throw e
  }
}

// Tombol Tampilkan di halaman Cred: nilai hanya dikirim ke browser setelah password halaman benar, tiap kali diminta.
// Password dibuat sendiri oleh pemilik di halaman itu; yang tersimpan hanya hash scrypt-nya.
interface Lock { salt: string; hash: string }

function readLock(): Lock | null {
  try {
    const d = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')) as Partial<Lock>
    return typeof d.salt === 'string' && typeof d.hash === 'string' ? { salt: d.salt, hash: d.hash } : null
  } catch {
    return null
  }
}

const hashPassword = (password: string, salt: Buffer) => crypto.scryptSync(password, salt, 32)

export function setLock(password: string): { set: boolean } {
  if (readLock()) throw new CredError('Password halaman Cred sudah dibuat', 409)
  if (password.length < 6) throw new CredError('Password minimal 6 karakter')
  const salt = crypto.randomBytes(16)
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  const tmp = `${LOCK_FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ salt: salt.toString('hex'), hash: hashPassword(password, salt).toString('hex') }), { mode: 0o600 })
  fs.renameSync(tmp, LOCK_FILE)
  return { set: true }
}

// salah 5 kali berturut-turut: ditutup semenit, supaya tebakan lewat API tidak murah
let fails = 0
let blockedUntil = 0

function checkPassword(password: string) {
  const lock = readLock()
  if (!lock) throw new CredError('Password halaman Cred belum dibuat', 409)
  if (Date.now() < blockedUntil) throw new CredError('Terlalu banyak salah. Coba lagi satu menit lagi', 429)
  if (!crypto.timingSafeEqual(hashPassword(password, Buffer.from(lock.salt, 'hex')), Buffer.from(lock.hash, 'hex'))) {
    if (++fails >= 5) {
      fails = 0
      blockedUntil = Date.now() + 60_000
    }
    throw new CredError('Password salah', 403)
  }
  fails = 0
}

// hapus banyak grup sekaligus (juga untuk hapus folder): wajib password halaman, satu cadangan sehingga `itsvibes cred undo` memulihkan semuanya
export function deleteGroups(names: string[], password: string): CredGroup[] {
  checkPassword(password)
  return mutate(`delete ${names.join(',')}`, all => {
    for (const n of names) need(all, n)
    for (const n of names) delete all[n]
  })
}

// aksi massal dari sidebar: impor JSON, pindah jenis (tanpa password, hanya label), dan hapus (dengan password)
export function credBulkApi(method: string, action: string, input: Record<string, unknown>): [number, unknown] {
  try {
    if (method !== 'POST') return [405, { error: 'Gunakan POST' }]
    if (action === 'import') return [200, importCreds(String(input.json ?? ''), String(input.type ?? ''), input.check === true)]
    const groups = [...new Set(Array.isArray(input.groups) ? input.groups.filter((g): g is string => typeof g === 'string') : [])]
    if (!groups.length) throw new CredError('Pilih minimal satu grup')
    if (groups.length > 500) throw new CredError('Terlalu banyak grup sekaligus')
    if (action === 'move') return [200, setCredType(groups, typeof input.type === 'string' ? input.type : '')]
    if (action === 'delete') return [200, deleteGroups(groups, typeof input.password === 'string' ? input.password : '')]
    return [404, { error: 'Aksi tidak dikenal' }]
  } catch (e) {
    if (e instanceof CredError) return [e.status, { error: e.message }]
    throw e
  }
}

export function revealCreds(password: string): CredReveal[] {
  checkPassword(password)
  return Object.entries(read())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, f]) => ({ name, fields: Object.entries(f).map(([key, value]) => ({ key, variable: varName(name, key), value })) }))
}

export function credLockApi(method: string, input: Record<string, unknown>, reveal: boolean): [number, unknown] {
  try {
    const password = typeof input.password === 'string' ? input.password : ''
    if (reveal) return method === 'POST' ? [200, revealCreds(password)] : [405, { error: 'Gunakan POST' }]
    if (method === 'GET') return [200, { set: !!readLock() }]
    if (method === 'POST') return [200, setLock(password)]
    return [405, { error: 'Gunakan GET atau POST' }]
  } catch (e) {
    if (e instanceof CredError) return [e.status, { error: e.message }]
    throw e
  }
}

// variabel lingkungan untuk satu perintah; use = nama grup yang dipakai (kosong = semua)
export function credEnv(use?: string[]): Record<string, string> {
  const all = read()
  const env: Record<string, string> = {}
  for (const [g, f] of Object.entries(all)) {
    if (use?.length && !use.includes(g)) continue
    for (const [k, v] of Object.entries(f)) env[varName(g, k)] = v
  }
  return env
}

// ganti nilai rahasia di teks dengan namanya: bentuk mentah, JSON, URL, dan base64 (yang paling sering muncul di keluaran curl/log)
export function scrub(text: string, env: Record<string, string>): string {
  const rules: [string, string][] = []
  for (const [name, v] of Object.entries(env)) {
    if (v.length < MIN_MASK) continue
    const forms = new Set([v, JSON.stringify(v).slice(1, -1), encodeURIComponent(v), Buffer.from(v).toString('base64'), Buffer.from(`${v}\n`).toString('base64')])
    for (const f of forms) if (f.length >= MIN_MASK) rules.push([f, `«${name}»`])
  }
  rules.sort((a, b) => b[0].length - a[0].length) // yang panjang dulu, supaya nilai yang memuat nilai lain tersensor utuh
  let out = text
  for (const [from, to] of rules) out = out.split(from).join(to)
  return out
}

// berkas kredensial beserta salinannya; unduhan melewatinya karena ZIP mudah berpindah tangan
export const isCredPath = (abs: string) =>
  [CRED_FILE, LOCK_FILE, GOOGLE_ENV].some(f => abs === f || abs.startsWith(f + '.')) || abs === HISTORY_DIR || abs.startsWith(HISTORY_DIR + path.sep)

// Penjaga di runner: tolak alat agen yang membaca berkas kredensial langsung. Berlaku juga di mode bypass karena lewat hook.
const CRED_NAMES = /creds\.json|cred-lock\.json|google\.env|cred-history/
export function touchesCredFile(tool: string, input: Record<string, unknown>): boolean {
  if (tool === 'Bash' || tool === 'PowerShell') return CRED_NAMES.test(String(input.command ?? ''))
  const target = [input.file_path, input.path, input.notebook_path].find((p): p is string => typeof p === 'string')
  if (!target) return CRED_NAMES.test(String(input.pattern ?? ''))
  const abs = path.resolve(target)
  // berkasnya sendiri (kredensial, hash password, koneksi Google), folder induknya (Grep/Glob menyapu isinya), atau isi folder cadangan
  return [CRED_FILE, LOCK_FILE, GOOGLE_ENV, HISTORY_DIR].some(f => abs === f || f.startsWith(abs + path.sep)) || abs.startsWith(HISTORY_DIR + path.sep)
}

export const CRED_PROMPT = `Kredensial (URL, user, password, token) tersimpan di server dan SENGAJA tidak boleh kamu baca. Jangan membuka berkas kredensial, jangan meminta pengguna menempelkannya, jangan mencetak isi variabelnya.
Untuk memakainya: \`itsvibes cred list\` menampilkan nama variabel yang tersedia (tanpa nilai, contoh ODOO_URL, ODOO_DB, ODOO_USER, ODOO_PASSWORD). \`itsvibes cred run -- <perintah>\` menjalankan perintah dengan semua variabel itu sebagai environment; keluarannya disensor otomatis.
Satu argumen = dijalankan lewat shell, jadi variabel bisa dipakai langsung: itsvibes cred run 'curl -s -u "$ODOO_USER:$ODOO_PASSWORD" "$ODOO_URL/web/session/authenticate"'. Untuk skrip: itsvibes cred run -- python3 skrip.py (skrip membaca os.environ["ODOO_PASSWORD"]) atau itsvibes cred run -- python3 - <<'EOF' ... EOF. Batasi grup dengan --use=odoo,email.
Struktur kredensial juga boleh kamu atur tanpa melihat nilainya (nilai ikut pindah di server, spreadsheet ikut berubah; jangan menulis ke spreadsheet langsung): \`itsvibes cred rename <grup> <baru>\`, \`itsvibes cred delete <grup>\`, \`itsvibes cred key add|rename|move|delete ...\` (lihat \`itsvibes\` tanpa argumen), dan \`itsvibes cred undo\` membatalkan perubahan terakhir. Nama variabel = GRUP_KUNCI, jadi ikut berubah saat grup atau kunci diganti namanya; beri tahu pengguna variabel lama yang tidak berlaku lagi. Hapus hanya bila diminta jelas.
Grup berjenis TOTP menyimpan seed di kunci SEED (base32 atau otpauth://); kode 6 digitnya dilihat Aan di tab Cred. Kalau tugas butuh kode OTP, hitung di dalam skrip yang dijalankan lewat \`itsvibes cred run\` dari \$GRUP_SEED dan jangan cetak seed-nya.
Kategori (jenis) grup juga boleh kamu atur: \`itsvibes cred type\` menampilkan grup per jenis, \`itsvibes cred type <grup...> <jenis>\` memindahkan grup ke jenis itu (jenis baru terbentuk sendiri; nilai tidak disentuh).
Tata letak spreadsheet kredensial di Google Drive (kolom, warna, lebar, gabung sel, filter) boleh kamu ubah: \`itsvibes cred layout\` menampilkan JSON dan penjelasannya, \`itsvibes cred layout set '{"headerColor":"#1f4e79"}'\` mengubah sebagian, server lalu menyinkronkan ulang spreadsheet; isi sel jangan dibaca.`
