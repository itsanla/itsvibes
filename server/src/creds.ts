import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { CONFIG_DIR } from './config.ts'
import type { CredGroup, CredReveal } from '../../shared/protocol.ts'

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
export const DEFAULT_TYPE = 'Lainnya'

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
    return d && typeof d === 'object' ? d : {}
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
    .map(([name, f]) => ({ name, type: meta[name]?.type ?? DEFAULT_TYPE, fields: Object.keys(f).map(key => ({ key, variable: varName(name, key) })) }))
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
      fields: Object.entries(f).map(([key, value]) => ({ key, variable: varName(name, key), value })),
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
  for (const n of names) meta[n] = { type: normType(type), updated: meta[n]?.updated ?? '' }
  writeMeta(meta)
  changed?.()
  return listCreds()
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

export function revealCreds(password: string): CredReveal[] {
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

// Penjaga di runner: tolak alat agen yang membaca berkas kredensial langsung. Berlaku juga di mode bypass karena lewat hook.
const CRED_NAMES = /creds\.json|cred-lock\.json|google\.env/
export function touchesCredFile(tool: string, input: Record<string, unknown>): boolean {
  if (tool === 'Bash' || tool === 'PowerShell') return CRED_NAMES.test(String(input.command ?? ''))
  const target = [input.file_path, input.path, input.notebook_path].find((p): p is string => typeof p === 'string')
  if (!target) return CRED_NAMES.test(String(input.pattern ?? ''))
  const abs = path.resolve(target)
  // berkasnya sendiri (kredensial atau hash password), atau folder induknya (Grep/Glob menyapu isinya)
  return [CRED_FILE, LOCK_FILE, GOOGLE_ENV].some(f => abs === f || f.startsWith(abs + path.sep))
}

export const CRED_PROMPT = `Kredensial (URL, user, password, token) tersimpan di server dan SENGAJA tidak boleh kamu baca. Jangan membuka berkas kredensial, jangan meminta pengguna menempelkannya, jangan mencetak isi variabelnya.
Untuk memakainya: \`itsvibes cred list\` menampilkan nama variabel yang tersedia (tanpa nilai, contoh ODOO_URL, ODOO_DB, ODOO_USER, ODOO_PASSWORD). \`itsvibes cred run -- <perintah>\` menjalankan perintah dengan semua variabel itu sebagai environment; keluarannya disensor otomatis.
Satu argumen = dijalankan lewat shell, jadi variabel bisa dipakai langsung: itsvibes cred run 'curl -s -u "$ODOO_USER:$ODOO_PASSWORD" "$ODOO_URL/web/session/authenticate"'. Untuk skrip: itsvibes cred run -- python3 skrip.py (skrip membaca os.environ["ODOO_PASSWORD"]) atau itsvibes cred run -- python3 - <<'EOF' ... EOF. Batasi grup dengan --use=odoo,email.
Kategori (jenis) grup juga boleh kamu atur: \`itsvibes cred type\` menampilkan grup per jenis, \`itsvibes cred type <grup...> <jenis>\` memindahkan grup ke jenis itu (jenis baru terbentuk sendiri; nilai tidak disentuh).
Tata letak spreadsheet kredensial di Google Drive (kolom, warna, lebar, gabung sel, filter) boleh kamu ubah: \`itsvibes cred layout\` menampilkan JSON dan penjelasannya, \`itsvibes cred layout set '{"headerColor":"#1f4e79"}'\` mengubah sebagian, server lalu menyinkronkan ulang spreadsheet; isi sel jangan dibaca.`
