import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { CredError, GOOGLE_ENV, takeGroup } from './creds.ts'
import type { GoogleStatus } from '../../shared/protocol.ts'

// Setup OAuth2 Google dari halaman Cred: pemilik mengunggah berkas client OAuth (client_secret_*.json dari Google Cloud Console),
// lalu login sekali. Hasilnya disimpan sebagai variabel sistem di google.env (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, ...),
// bukan grup kredensial: tidak tampil di `itsvibes cred list` dan tidak ikut disuntikkan `itsvibes cred run`, karena jarang dipakai.
// Alamat Google selalu yang resmi (bukan dari isi berkas); variabel lingkungan hanya untuk pengujian.

const AUTH_URL = process.env.ITSVIBES_GOOGLE_AUTH_URL ?? 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = process.env.ITSVIBES_GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token'
// Drive penuh: memilih folder tujuan di Drive Saya dan membuat/memindahkan spreadsheet kredensial ke sana; email untuk memastikan akunnya
const SCOPES = (process.env.ITSVIBES_GOOGLE_SCOPES ?? 'openid email https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive').split(/\s+/).filter(Boolean)
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive'
const PENDING_MS = 10 * 60_000

// jalur balik otomatis: client jenis Web dengan alamat balik <origin>/google/callback; client Desktop hanya bisa ke localhost (cara tempel)
export const CALLBACK_PATH = '/google/callback'
const isAuto = (redirect?: string) => !!redirect && new URL(redirect).pathname === CALLBACK_PATH

// isi google.env: KUNCI tanpa awalan GOOGLE_ (CLIENT_ID, CLIENT_SECRET, REDIRECT_URI, REFRESH_TOKEN, EMAIL)
type Env = Record<string, string>
const PREFIX = 'GOOGLE_'

function readEnv(): Env {
  let text: string
  try {
    text = fs.readFileSync(GOOGLE_ENV, 'utf8')
  } catch {
    // belum ada: pindahkan koneksi lama yang dulu tersimpan sebagai grup kredensial "google", sekali saja
    const old = takeGroup('google')
    if (old) writeEnv(old)
    return old ?? {}
  }
  const out: Env = {}
  for (const line of text.split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (!m || !m[1].startsWith(PREFIX)) continue
    let v = m[2]
    try { if (v.startsWith('"')) v = JSON.parse(v) } catch { /* biarkan apa adanya */ }
    out[m[1].slice(PREFIX.length)] = v
  }
  return out
}

function writeEnv(env: Env) {
  fs.mkdirSync(path.dirname(GOOGLE_ENV), { recursive: true })
  const tmp = `${GOOGLE_ENV}.tmp`
  const body = Object.entries(env).map(([k, v]) => `${PREFIX}${k}=${JSON.stringify(v)}`).join('\n')
  fs.writeFileSync(tmp, `# Koneksi Google itsvibes (OAuth2). Diisi lewat halaman Cred, jangan disunting tangan.\n${body}\n`, { mode: 0o600 })
  fs.renameSync(tmp, GOOGLE_ENV)
}

function mergeEnv(set: Env, drop: string[] = []) {
  const next = readEnv()
  for (const k of drop) delete next[k]
  writeEnv(Object.assign(next, set))
}

interface Pending { state: string; verifier: string; expires: number }
const pending = new Map<string, Pending>() // state -> login yang sedang berjalan
const lastPending = () => [...pending.values()].filter(p => p.expires > Date.now()).pop()
const dropPending = () => pending.clear()

const b64url = (b: Buffer) => b.toString('base64url')

function parseClient(text: string): { id: string; secret: string; redirect: string } {
  let j: Record<string, any>
  try {
    j = JSON.parse(text)
  } catch {
    throw new CredError('Berkas bukan JSON yang valid')
  }
  if (j?.type === 'service_account') throw new CredError('Ini kunci service account, bukan client OAuth. Buat "OAuth client ID" di Google Cloud Console lalu unduh JSON-nya')
  const c = j?.installed ?? j?.web
  if (!c || typeof c.client_id !== 'string' || typeof c.client_secret !== 'string' || !c.client_id || !c.client_secret) {
    throw new CredError('Ini bukan berkas client OAuth Google. Unduh dari Google Cloud Console: APIs & Services, Credentials, OAuth client ID, Download JSON')
  }
  // utamakan alamat balik ke itsvibes; tanpa alamat balik terdaftar, klien jenis desktop memakai http://localhost
  const uris: string[] = (Array.isArray(c.redirect_uris) ? c.redirect_uris : []).filter((u: unknown): u is string => typeof u === 'string')
  const redirect = uris.find((u: string) => { try { return isAuto(u) } catch { return false } }) ?? uris[0] ?? 'http://localhost'
  return { id: c.client_id, secret: c.client_secret, redirect }
}

export function googleStatus(): GoogleStatus {
  const g = readEnv()
  const redirect = g.REDIRECT_URI ?? null
  let auto = false
  try { auto = isAuto(redirect ?? undefined) } catch { /* alamat rusak: anggap cara tempel */ }
  const drive = (g.SCOPE ?? '').split(' ').includes(DRIVE_SCOPE)
  return { name: 'google', client: !!g.CLIENT_ID && !!g.CLIENT_SECRET, connected: !!g.REFRESH_TOKEN, email: g.EMAIL ?? null, redirect, auto, drive }
}

// berkas client diunggah: simpan, dan buang login lama kalau client-nya berganti (token lama tidak berlaku untuk client lain)
export function googleClient(text: string): GoogleStatus {
  const c = parseClient(text)
  const same = readEnv().CLIENT_ID === c.id
  mergeEnv({ CLIENT_ID: c.id, CLIENT_SECRET: c.secret, REDIRECT_URI: c.redirect }, same ? [] : ['REFRESH_TOKEN', 'EMAIL', 'SCOPE'])
  access = null
  dropPending()
  return googleStatus()
}

// alamat login Google (PKCE + state). Setelah menyetujui, browser dialihkan ke alamat balik dari berkas client; alamat lengkapnya yang ditempel ke halaman
export function googleAuthUrl(): { url: string; redirect: string } {
  const g = readEnv()
  if (!g.CLIENT_ID || !g.CLIENT_SECRET || !g.REDIRECT_URI) throw new CredError('Unggah berkas client OAuth dulu', 409)
  dropPending()
  const p: Pending = { state:b64url(crypto.randomBytes(16)), verifier: b64url(crypto.randomBytes(32)), expires: Date.now() + PENDING_MS }
  pending.set(p.state, p)
  const q = new URLSearchParams({
    client_id: g.CLIENT_ID,
    redirect_uri: g.REDIRECT_URI,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent', // supaya refresh token selalu diberikan, juga saat akun ini pernah menyetujui client yang sama
    state: p.state,
    code_challenge: b64url(crypto.createHash('sha256').update(p.verifier).digest()),
    code_challenge_method: 'S256',
  })
  return { url: `${AUTH_URL}?${q}`, redirect: g.REDIRECT_URI }
}

// access token untuk Google API (Drive, Sheets) dari refresh token; disimpan di memori saja, diperbarui 5 menit sebelum habis
let access: { token: string; expires: number } | null = null
let refreshing: Promise<string> | null = null

export async function googleAccessToken(): Promise<string> {
  if (access && access.expires - Date.now() > 5 * 60_000) return access.token
  refreshing ??= (async () => {
    const g = readEnv()
    if (!g.CLIENT_ID || !g.CLIENT_SECRET || !g.REFRESH_TOKEN) throw new CredError('Google belum terhubung. Buka Settings di tab Cred lalu Hubungkan', 409)
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: g.REFRESH_TOKEN, client_id: g.CLIENT_ID, client_secret: g.CLIENT_SECRET }),
      signal: AbortSignal.timeout(20_000),
    })
    const t = (await res.json().catch(() => ({}))) as Record<string, any>
    // invalid_grant: dicabut, kata sandi diganti, atau kedaluwarsa (client berstatus Testing hanya 7 hari)
    if (!res.ok || !t.access_token) throw new CredError(`Login Google tidak berlaku lagi (${t.error ?? res.status}). Buka Settings lalu Hubungkan ulang`, 401)
    access = { token: String(t.access_token), expires: Date.now() + Number(t.expires_in ?? 3600) * 1000 }
    return access.token
  })().finally(() => { refreshing = null })
  return refreshing
}

// sinkronisasi spreadsheet mendaftar di sini supaya langsung jalan begitu Google terhubung
let googleConnected: (() => void) | null = null
export const onGoogleConnected = (fn: () => void) => { googleConnected = fn }

// isi yang ditempel bisa alamat lengkap, bagian query-nya saja, atau kodenya saja
function parsePasted(text: string): { code: string; state: string | null; error: string | null } {
  const t = text.trim()
  let q: URLSearchParams
  try {
    q = new URL(t).searchParams
  } catch {
    q = new URLSearchParams(t.replace(/^[?#]/, ''))
    if (!t.includes('=')) return { code: t, state: null, error: null }
  }
  return { code: q.get('code') ?? '', state: q.get('state'), error: q.get('error') }
}

function emailOf(idToken: unknown): string | undefined {
  try {
    return JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8')).email
  } catch {
    return undefined
  }
}

// tukar kode dengan token lalu simpan; dipakai jalur balik otomatis dan cara tempel
async function finish(p: Pending, code: string): Promise<GoogleStatus> {
  const g = readEnv()
  if (!g.CLIENT_ID || !g.CLIENT_SECRET || !g.REDIRECT_URI) throw new CredError('Unggah berkas client OAuth dulu', 409)
  pending.delete(p.state) // sekali pakai, berhasil atau tidak
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, client_id: g.CLIENT_ID, client_secret: g.CLIENT_SECRET, redirect_uri: g.REDIRECT_URI, code_verifier: p.verifier,
    }),
    signal: AbortSignal.timeout(20_000),
  })
  const t = (await res.json().catch(() => ({}))) as Record<string, any>
  if (!res.ok || !t.access_token) throw new CredError(`Google menolak kodenya: ${t.error_description ?? t.error ?? res.status}. Coba hubungkan lagi`)
  if (!t.refresh_token) throw new CredError('Google tidak memberi refresh token, login tidak bisa dipertahankan. Coba hubungkan lagi')
  // pada persetujuan terperinci, pengguna bisa mencentang sebagian izin saja
  if (!String(t.scope ?? '').includes('/auth/spreadsheets')) throw new CredError('Izin Google Sheets tidak dicentang di layar persetujuan. Hubungkan lagi dan centang semuanya')
  const email = emailOf(t.id_token)
  mergeEnv({ REFRESH_TOKEN: String(t.refresh_token), SCOPE: String(t.scope ?? ''), ...(email ? { EMAIL: email } : {}) }, email ? [] : ['EMAIL'])
  access = { token: String(t.access_token), expires: Date.now() + Number(t.expires_in ?? 3600) * 1000 }
  googleConnected?.()
  return googleStatus()
}

// cara tempel (client Desktop): alamat localhost yang gagal terbuka ditempel ke halaman Cred
export async function googleExchange(pasted: string): Promise<GoogleStatus> {
  const r = parsePasted(pasted)
  if (r.error) throw new CredError(`Google menolak: ${r.error}`)
  const p = r.state !== null ? pending.get(r.state) : lastPending()
  if (!p || p.expires < Date.now()) throw new CredError('Alamat ini bukan dari langkah Hubungkan yang terakhir, atau sudah lewat 10 menit. Ulangi', 409)
  if (!r.code) throw new CredError('Kode tidak ditemukan. Tempel alamat lengkap dari bilah alamat setelah menyetujui di Google')
  return finish(p, r.code)
}

// jalur balik otomatis (client Web): Google mengarahkan browser ke sini tanpa token itsvibes, jadi yang menjaga adalah state
// (acak, sekali pakai, 10 menit, hanya dibuat lewat API yang butuh token) dan PKCE. Hasilnya diteruskan ke halaman Cred.
export async function googleCallback(q: URLSearchParams): Promise<string> {
  const p = pending.get(q.get('state') ?? '')
  const back = (extra: Record<string, string>) => `/cred?${new URLSearchParams({ settings: '1', ...extra })}`
  if (!p || p.expires < Date.now()) return back({ google_error: 'Login Google ini sudah kedaluwarsa atau bukan dari itsvibes. Klik Hubungkan lagi' })
  if (q.get('error')) {
    pending.delete(p.state)
    return back({ google_error: q.get('error') === 'access_denied' ? 'Persetujuan dibatalkan di Google' : `Google menolak: ${q.get('error')}` })
  }
  try {
    await finish(p, q.get('code') ?? '')
    return back({ google: 'ok' })
  } catch (e) {
    if (e instanceof CredError) return back({ google_error: e.message })
    throw e
  }
}

export async function googleApi(method: string, action: string, input: Record<string, unknown>): Promise<[number, unknown]> {
  try {
    if (method === 'GET' && !action) return [200, googleStatus()]
    if (method !== 'POST') return [405, { error: 'Metode tidak didukung' }]
    if (action === 'client') return [200, googleClient(typeof input.json === 'string' ? input.json : '')]
    if (action === 'auth-url') return [200, googleAuthUrl()]
    if (action === 'exchange') return [200, await googleExchange(typeof input.pasted === 'string' ? input.pasted : '')]
    return [404, { error: 'Tidak ada' }]
  } catch (e) {
    if (e instanceof CredError) return [e.status, { error: e.message }]
    throw e
  }
}
