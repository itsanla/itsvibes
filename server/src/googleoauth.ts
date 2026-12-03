import crypto from 'node:crypto'
import { CredError, mergeCred, readGroup } from './creds.ts'
import type { GoogleStatus } from '../../shared/protocol.ts'

// Setup OAuth2 Google dari halaman Cred: pemilik mengunggah berkas client OAuth (client_secret_*.json dari Google Cloud Console),
// lalu login sekali. Hasilnya disimpan sebagai grup kredensial biasa (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, ...),
// jadi tunduk pada aturan yang sama: agen hanya tahu namanya, nilainya disuntikkan lewat `itsvibes cred run` dan keluarannya disensor.
// Alamat Google selalu yang resmi (bukan dari isi berkas); variabel lingkungan hanya untuk pengujian.

const AUTH_URL = process.env.ITSVIBES_GOOGLE_AUTH_URL ?? 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = process.env.ITSVIBES_GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token'
// seminimal mungkin: spreadsheet yang ID-nya diberikan, plus email untuk memastikan akun yang terhubung
const SCOPES = (process.env.ITSVIBES_GOOGLE_SCOPES ?? 'openid email https://www.googleapis.com/auth/spreadsheets').split(/\s+/).filter(Boolean)
const PENDING_MS = 10 * 60_000

interface Pending { state: string; verifier: string; expires: number }
const pending = new Map<string, Pending>()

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
  // tanpa alamat balik terdaftar, klien jenis desktop memakai http://localhost
  const redirect = Array.isArray(c.redirect_uris) && typeof c.redirect_uris[0] === 'string' ? c.redirect_uris[0] : 'http://localhost'
  return { id: c.client_id, secret: c.client_secret, redirect }
}

export function googleStatus(name: string): GoogleStatus {
  const g = readGroup(name)
  return { name, client: !!g?.CLIENT_ID && !!g?.CLIENT_SECRET, connected: !!g?.REFRESH_TOKEN, email: g?.EMAIL ?? null }
}

// berkas client diunggah: simpan, dan buang login lama kalau client-nya berganti (token lama tidak berlaku untuk client lain)
export function googleClient(name: string, text: string): GoogleStatus {
  const c = parseClient(text)
  const same = readGroup(name)?.CLIENT_ID === c.id
  mergeCred(name, { CLIENT_ID: c.id, CLIENT_SECRET: c.secret, REDIRECT_URI: c.redirect }, same ? [] : ['REFRESH_TOKEN', 'EMAIL'])
  pending.delete(name)
  return googleStatus(name)
}

// alamat login Google (PKCE + state). Setelah menyetujui, browser dialihkan ke alamat balik dari berkas client; alamat lengkapnya yang ditempel ke halaman
export function googleAuthUrl(name: string): { url: string; redirect: string } {
  const g = readGroup(name)
  if (!g?.CLIENT_ID || !g.CLIENT_SECRET || !g.REDIRECT_URI) throw new CredError('Unggah berkas client OAuth dulu', 409)
  const p: Pending = { state: b64url(crypto.randomBytes(16)), verifier: b64url(crypto.randomBytes(32)), expires: Date.now() + PENDING_MS }
  pending.set(name, p)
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

export async function googleExchange(name: string, pasted: string): Promise<GoogleStatus> {
  const g = readGroup(name)
  const p = pending.get(name)
  if (!g?.CLIENT_ID || !g.CLIENT_SECRET || !g.REDIRECT_URI) throw new CredError('Unggah berkas client OAuth dulu', 409)
  if (!p || p.expires < Date.now()) throw new CredError('Langkah "Buka Google" belum dilakukan atau sudah lewat 10 menit. Ulangi dari awal', 409)
  const r = parsePasted(pasted)
  if (r.error) throw new CredError(`Google menolak: ${r.error}`)
  if (r.state !== null && r.state !== p.state) throw new CredError('Alamat ini bukan hasil dari langkah "Buka Google" yang terakhir. Ulangi dari awal')
  if (!r.code) throw new CredError('Kode tidak ditemukan. Tempel alamat lengkap dari bilah alamat setelah menyetujui di Google')
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code: r.code, client_id: g.CLIENT_ID, client_secret: g.CLIENT_SECRET, redirect_uri: g.REDIRECT_URI, code_verifier: p.verifier,
    }),
    signal: AbortSignal.timeout(20_000),
  })
  const t = (await res.json().catch(() => ({}))) as Record<string, any>
  if (!res.ok || !t.access_token) throw new CredError(`Google menolak kodenya: ${t.error_description ?? t.error ?? res.status}. Ulangi dari "Buka Google"`)
  if (!t.refresh_token) throw new CredError('Google tidak memberi refresh token, login tidak bisa dipertahankan. Ulangi dari "Buka Google"')
  // pada persetujuan terperinci, pengguna bisa mencentang sebagian izin saja
  if (!String(t.scope ?? '').includes('/auth/spreadsheets')) throw new CredError('Izin Google Sheets tidak dicentang di layar persetujuan. Ulangi dan centang semuanya')
  pending.delete(name)
  const email = emailOf(t.id_token)
  mergeCred(name, { REFRESH_TOKEN: String(t.refresh_token), ...(email ? { EMAIL: email } : {}) }, email ? [] : ['EMAIL'])
  return googleStatus(name)
}

export async function googleApi(method: string, action: string, input: Record<string, unknown>): Promise<[number, unknown]> {
  try {
    const name = typeof input.name === 'string' && input.name ? input.name : 'google'
    if (method === 'GET' && !action) return [200, googleStatus(name)]
    if (method !== 'POST') return [405, { error: 'Metode tidak didukung' }]
    if (action === 'client') return [200, googleClient(name, typeof input.json === 'string' ? input.json : '')]
    if (action === 'auth-url') return [200, googleAuthUrl(name)]
    if (action === 'exchange') return [200, await googleExchange(name, typeof input.pasted === 'string' ? input.pasted : '')]
    return [404, { error: 'Tidak ada' }]
  } catch (e) {
    if (e instanceof CredError) return [e.status, { error: e.message }]
    throw e
  }
}
