import fs from 'node:fs'
import path from 'node:path'
import { accountDir, extraAccounts } from './sources.ts'
import type { ModelOption, PlanInfo, SourceId } from '../../shared/protocol.ts'

// Akun xAI (Grok) untuk sumber bertipe grok. Tanpa Grok CLI: itsvibes sendiri yang login (OIDC device code ke auth.x.ai),
// menyimpan token di folder akun, memperpanjangnya, dan memakainya untuk bicara ke proxy chat xAI (lewat grokproxy.ts).
// Identitas klien yang dipakai sama dengan CLI resmi (client id publik dan header x-grok-*), karena proxy hanya menerima itu.

const ISSUER = 'https://auth.x.ai'
const CLIENT_ID = process.env.ITSVIBES_XAI_CLIENT_ID ?? 'b1a00492-073a-47ea-816f-4c329264a828'
const SCOPE = 'openid profile email offline_access grok-cli:access api:access'
export const XAI_CHAT = process.env.ITSVIBES_XAI_CHAT ?? 'https://cli-chat-proxy.grok.com'
// proxy menolak versi di bawah 1.0.13; angka ini hanya penanda versi klien
const CLIENT_VERSION = process.env.ITSVIBES_XAI_CLIENT_VERSION ?? '1.0.89'
const RENEW_BEFORE_MS = 5 * 60_000
const KEEPALIVE_MS = 20 * 60_000

export class XaiError extends Error {
  status: number
  constructor(message: string, status = 502) {
    super(message)
    this.status = status
  }
}

interface Auth {
  accessToken: string
  refreshToken: string
  expiresAt: number // ms epoch
  userId?: string
  email?: string
}

const fileOf = (id: SourceId) => path.join(accountDir(id), 'grok-auth.json')

function readAuth(id: SourceId): Auth | null {
  try {
    const a = JSON.parse(fs.readFileSync(fileOf(id), 'utf8')) as Auth
    return typeof a.accessToken === 'string' && typeof a.refreshToken === 'string' && typeof a.expiresAt === 'number' ? a : null
  } catch {
    return null
  }
}

function writeAuth(id: SourceId, a: Auth) {
  const file = fileOf(id)
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  fs.writeFileSync(file + '.tmp', JSON.stringify(a), { mode: 0o600 })
  fs.renameSync(file + '.tmp', file)
}

async function post(url: string, form: Record<string, string>): Promise<{ status: number; body: Record<string, any> }> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(30_000),
  })
  const body = (await r.json().catch(() => ({}))) as Record<string, any>
  return { status: r.status, body }
}

function claims(jwt: unknown): { sub?: string; email?: string } {
  try {
    return JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8'))
  } catch {
    return {}
  }
}

function authFrom(t: Record<string, any>, prev?: Auth): Auth {
  const c = { ...claims(t.access_token), ...claims(t.id_token) }
  return {
    accessToken: String(t.access_token),
    refreshToken: String(t.refresh_token ?? prev?.refreshToken ?? ''),
    expiresAt: Date.now() + Number(t.expires_in ?? 3600) * 1000,
    userId: c.sub ?? prev?.userId,
    email: c.email ?? prev?.email,
  }
}

// Login device code: onCode menerima alamat dan kode yang harus dikonfirmasi pengguna di browser, lalu fungsi menunggu persetujuan
export async function deviceLogin(id: SourceId, onCode: (url: string, code: string) => void): Promise<void> {
  const start = await post(`${ISSUER}/oauth2/device/code`, { client_id: CLIENT_ID, scope: SCOPE })
  if (!start.body.device_code) throw new XaiError(`xAI menolak permintaan login: ${start.body.error_description ?? start.body.error ?? start.status}`)
  onCode(String(start.body.verification_uri_complete ?? start.body.verification_uri), String(start.body.user_code))
  const deadline = Date.now() + Number(start.body.expires_in ?? 600) * 1000
  let wait = Number(start.body.interval ?? 5)
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, wait * 1000))
    const t = await post(`${ISSUER}/oauth2/token`, {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: String(start.body.device_code), client_id: CLIENT_ID,
    })
    if (t.body.access_token) {
      if (!t.body.refresh_token) throw new XaiError('xAI tidak memberi refresh token, login tidak bisa dipertahankan')
      writeAuth(id, authFrom(t.body))
      return
    }
    if (t.body.error === 'authorization_pending') continue
    if (t.body.error === 'slow_down') wait += 5
    else if (t.body.error === 'expired_token') throw new XaiError('Kode login kedaluwarsa. Ulangi perintahnya.')
    else if (t.body.error === 'access_denied') throw new XaiError('Login ditolak di browser.')
    else throw new XaiError(`Login gagal: ${t.body.error_description ?? t.body.error ?? t.status}`)
  }
  throw new XaiError('Kode login kedaluwarsa. Ulangi perintahnya.')
}

const inflight = new Map<SourceId, Promise<Auth>>()

// token yang masih berlaku; diperpanjang lebih dulu kalau tinggal sebentar. Refresh token berotasi, jadi satu pembaruan per akun pada satu waktu.
async function validAuth(id: SourceId): Promise<Auth> {
  const a = readAuth(id)
  if (!a) throw new XaiError(`Akun Grok ${id} belum login. Jalankan: itsvibes auth login --type=grok --name=${id}`, 401)
  if (a.expiresAt - Date.now() > RENEW_BEFORE_MS) return a
  let p = inflight.get(id)
  if (!p) {
    p = (async () => {
      const t = await post(`${ISSUER}/oauth2/token`, { grant_type: 'refresh_token', refresh_token: a.refreshToken, client_id: CLIENT_ID })
      if (!t.body.access_token) {
        throw new XaiError(`Login Grok ${id} sudah tidak berlaku (${t.body.error ?? t.status}). Login ulang: itsvibes auth login --type=grok --name=${id}`, 401)
      }
      const next = authFrom(t.body, a)
      writeAuth(id, next)
      console.log(`[xai] ${id}: token diperbarui, berlaku ${Math.round((next.expiresAt - Date.now()) / 60_000)} mnt`)
      return next
    })().finally(() => inflight.delete(id))
    inflight.set(id, p)
  }
  return p
}

export async function xaiHeaders(id: SourceId): Promise<Record<string, string>> {
  const a = await validAuth(id)
  return {
    authorization: `Bearer ${a.accessToken}`,
    'x-xai-token-auth': 'xai-grok-cli',
    'x-grok-client-version': CLIENT_VERSION,
    'x-grok-client-identifier': 'grok-shell',
    'x-grok-client-mode': 'headless',
    'user-agent': `grok-shell/${CLIENT_VERSION} (linux; x86_64)`,
    ...(a.userId ? { 'x-userid': a.userId } : {}),
    ...(a.email ? { 'x-email': a.email } : {}),
  }
}

// daftar model akun ini dari proxy chat xAI; tidak memakai token model
export async function xaiModels(id: SourceId): Promise<ModelOption[]> {
  const r = await fetch(`${XAI_CHAT}/v1/models`, { headers: await xaiHeaders(id), signal: AbortSignal.timeout(20_000) })
  if (!r.ok) throw new XaiError(`Daftar model xAI: ${r.status}`)
  const j = (await r.json()) as { data?: { id: string; name?: string; description?: string }[] }
  return (j.data ?? []).map(m => ({ value: m.id, displayName: m.name ?? m.id, description: m.description ?? '', source: id }))
}

// kuota paket akun ini (SuperGrok), dibaca dari proxy chat xAI yang sama dengan yang dipakai Grok CLI untuk /usage; bukan API resmi,
// jadi bentuk jawabannya bisa berubah. Satu periode (mingguan) berisi persen pemakaian dan waktu reset.
export async function xaiPlan(id: SourceId): Promise<PlanInfo | null> {
  const headers = { ...(await xaiHeaders(id)), accept: 'application/json' }
  const [b, s] = await Promise.all([
    fetch(`${XAI_CHAT}/v1/billing?format=credits`, { headers, signal: AbortSignal.timeout(15_000) }),
    fetch(`${XAI_CHAT}/v1/settings`, { headers, signal: AbortSignal.timeout(15_000) }).catch(() => null),
  ])
  if (!b.ok) throw new XaiError(`Kuota xAI: ${b.status}`)
  const c = ((await b.json()) as { config?: Record<string, any> }).config
  const used = Number(c?.creditUsagePercent)
  if (!c || !Number.isFinite(used)) return null
  const period = c.currentPeriod as { type?: string; end?: string } | undefined
  const end = period?.end ?? c.billingPeriodEnd
  const label = period?.type === 'USAGE_PERIOD_TYPE_MONTHLY' ? 'Bulanan' : 'Mingguan'
  const tier = s?.ok ? ((await s.json().catch(() => ({}))) as { subscription_tier_display?: string }).subscription_tier_display : undefined
  return {
    subscription: tier || 'Grok',
    session: null,
    weekly: [{ label, utilization: Math.min(100, Math.max(0, used)), resetsAt: end ? new Date(end).toISOString() : null }],
  }
}

// menjaga token tetap segar walau tidak ada yang memakai, supaya refresh token tidak kedaluwarsa karena diam
export function startXaiKeepalive() {
  const tick = async () => {
    for (const a of extraAccounts()) {
      if (a.type !== 'grok' || !readAuth(a.id)) continue
      try {
        await validAuth(a.id)
      } catch (e) {
        console.error(`[xai] keepalive ${a.id}: ${(e as Error).message}`)
      }
    }
  }
  setTimeout(tick, 20_000).unref()
  setInterval(tick, KEEPALIVE_MS).unref()
}
