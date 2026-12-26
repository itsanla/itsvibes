import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { accountDir, extraAccounts } from './sources.ts'
import type { ModelOption, PlanInfo, SourceId } from '../../shared/protocol.ts'

// Akun ChatGPT untuk sumber bertipe gpt. Tanpa Codex CLI: itsvibes sendiri yang login (device code ke auth.openai.com, alur yang
// sama dengan "Sign in with ChatGPT"), menyimpan token di folder akun, memperpanjangnya, dan memakainya untuk bicara ke backend
// ChatGPT (lewat gptproxy.ts). Claude Code tetap yang menjalankan agen. Identitas klien (client id publik, originator) sama dengan
// klien resmi karena backend hanya menerima itu.

const ISSUER = 'https://auth.openai.com'
const CLIENT_ID = process.env.ITSVIBES_OPENAI_CLIENT_ID ?? 'app_EMoamEEZ73f0CkXaXp7hrann'
export const GPT_BASE = process.env.ITSVIBES_GPT_BASE ?? 'https://chatgpt.com/backend-api/codex'
const USAGE_URL = process.env.ITSVIBES_GPT_USAGE ?? 'https://chatgpt.com/backend-api/wham/usage'
// penanda versi klien; backend memakai angka ini untuk memilih daftar model
const CLIENT_VERSION = process.env.ITSVIBES_GPT_CLIENT_VERSION ?? '0.180.0'
const ORIGINATOR = 'codex_cli_rs'
const RENEW_BEFORE_MS = 5 * 60_000
const KEEPALIVE_MS = 30 * 60_000

export class GptError extends Error {
  status: number
  constructor(message: string, status = 502) {
    super(message)
    this.status = status
  }
}

interface Auth {
  accessToken: string
  refreshToken: string
  idToken: string
  expiresAt: number // ms epoch
  accountId: string // workspace ChatGPT, wajib dikirim di header chatgpt-account-id
  email?: string
  plan?: string
}

const fileOf = (id: SourceId) => path.join(accountDir(id), 'gpt-auth.json')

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

export const hasGptLogin = (id: SourceId) => !!readAuth(id)

export function removeGptLogin(id: SourceId) {
  fs.rmSync(fileOf(id), { force: true })
}

async function postJson(url: string, body: Record<string, string>): Promise<{ status: number; body: Record<string, any> }> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  })
  return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, any> }
}

function claims(jwt: unknown): Record<string, any> {
  try {
    return JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8'))
  } catch {
    return {}
  }
}

function authFrom(t: Record<string, any>, prev?: Auth): Auth {
  const idToken = String(t.id_token ?? prev?.idToken ?? '')
  const c = claims(idToken)
  const info = (c['https://api.openai.com/auth'] ?? {}) as Record<string, any>
  const exp = Number(claims(t.access_token).exp)
  return {
    accessToken: String(t.access_token),
    refreshToken: String(t.refresh_token ?? prev?.refreshToken ?? ''),
    idToken,
    expiresAt: Number.isFinite(exp) && exp > 0 ? exp * 1000 : Date.now() + Number(t.expires_in ?? 3600) * 1000,
    accountId: String(info.chatgpt_account_id ?? prev?.accountId ?? ''),
    email: c.email ?? prev?.email,
    plan: info.chatgpt_plan_type ?? prev?.plan,
  }
}

// Login device code. onCode menerima alamat dan kode yang harus dikonfirmasi pengguna di browser, lalu fungsi menunggu persetujuan.
// Pengguna harus mengaktifkan "device code login" di pengaturan keamanan ChatGPT bila diminta.
export async function deviceLogin(id: SourceId, onCode: (url: string, code: string) => void, signal?: AbortSignal): Promise<void> {
  const api = `${ISSUER}/api/accounts`
  const start = await postJson(`${api}/deviceauth/usercode`, { client_id: CLIENT_ID })
  if (start.status === 404) throw new GptError('Login dengan kode perangkat belum aktif untuk akun ini. Aktifkan di pengaturan keamanan ChatGPT, lalu coba lagi.')
  const userCode = String(start.body.user_code ?? start.body.usercode ?? '')
  if (!start.body.device_auth_id || !userCode) throw new GptError(`OpenAI menolak permintaan login (${start.status})`)
  onCode(`${ISSUER}/codex/device`, userCode)
  const wait = Math.max(3, Number(String(start.body.interval ?? '5').trim()) || 5)
  const deadline = Date.now() + 15 * 60_000
  let code: Record<string, any> | null = null
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, wait * 1000))
    if (signal?.aborted) throw new GptError('Dibatalkan.')
    const t = await postJson(`${api}/deviceauth/token`, { device_auth_id: String(start.body.device_auth_id), user_code: userCode })
    if (t.status >= 200 && t.status < 300 && t.body.authorization_code) {
      code = t.body
      break
    }
    if (t.status === 403 || t.status === 404) continue // belum disetujui
    throw new GptError(`Login gagal (${t.status})`)
  }
  if (!code) throw new GptError('Kode login kedaluwarsa. Mulai login lagi.')
  const r = await fetch(`${ISSUER}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: String(code.authorization_code),
      redirect_uri: `${ISSUER}/deviceauth/callback`,
      client_id: CLIENT_ID,
      code_verifier: String(code.code_verifier),
    }),
    signal: AbortSignal.timeout(30_000),
  })
  const tokens = (await r.json().catch(() => ({}))) as Record<string, any>
  if (!r.ok || !tokens.access_token || !tokens.refresh_token) throw new GptError(`Penukaran kode login gagal (${tokens.error_description ?? tokens.error ?? r.status})`)
  if (signal?.aborted) throw new GptError('Dibatalkan.')
  const auth = authFrom(tokens)
  if (!auth.accountId) throw new GptError('Login ini tidak membawa workspace ChatGPT. Pastikan akun punya langganan ChatGPT.')
  writeAuth(id, auth)
}

const inflight = new Map<SourceId, Promise<Auth>>()

// token yang masih berlaku; diperpanjang lebih dulu kalau tinggal sebentar. Refresh token berotasi, jadi satu pembaruan per akun pada satu waktu.
async function validAuth(id: SourceId, force = false): Promise<Auth> {
  const a = readAuth(id)
  if (!a) throw new GptError(`Akun GPT ${id} belum login. Login lewat Pengaturan, bagian Akun AI.`, 401)
  if (!force && a.expiresAt - Date.now() > RENEW_BEFORE_MS) return a
  let p = inflight.get(id)
  if (!p) {
    p = (async () => {
      const t = await postJson(`${ISSUER}/oauth/token`, { client_id: CLIENT_ID, grant_type: 'refresh_token', refresh_token: a.refreshToken })
      if (!t.body.access_token) throw new GptError(`Login GPT ${id} sudah tidak berlaku (${t.body.error?.code ?? t.body.error ?? t.status}). Login ulang lewat Pengaturan.`, 401)
      const next = authFrom(t.body, a)
      writeAuth(id, next)
      console.log(`[gpt] ${id}: token diperbarui, berlaku ${Math.round((next.expiresAt - Date.now()) / 60_000)} mnt`)
      return next
    })().finally(() => inflight.delete(id))
    inflight.set(id, p)
  }
  return p
}

export async function gptHeaders(id: SourceId, force = false): Promise<Record<string, string>> {
  const a = await validAuth(id, force)
  return {
    authorization: `Bearer ${a.accessToken}`,
    'chatgpt-account-id': a.accountId,
    originator: ORIGINATOR,
    version: CLIENT_VERSION,
    'user-agent': `${ORIGINATOR}/${CLIENT_VERSION} (${os.type()} ${os.release()}; ${os.arch()})`,
  }
}

// daftar model akun ini dari backend ChatGPT, urut prioritas yang ditentukan OpenAI; tidak memakai kuota
export async function gptModels(id: SourceId): Promise<ModelOption[]> {
  const r = await fetch(`${GPT_BASE}/models?client_version=${CLIENT_VERSION}`, { headers: await gptHeaders(id), signal: AbortSignal.timeout(20_000) })
  if (!r.ok) throw new GptError(`Daftar model ChatGPT: ${r.status}`)
  const j = (await r.json()) as { models?: Record<string, any>[] }
  return (j.models ?? [])
    .filter(m => typeof m.slug === 'string' && (m.visibility === undefined || m.visibility === 'list'))
    .sort((a, b) => Number(a.priority ?? 0) - Number(b.priority ?? 0))
    .map((m): ModelOption => ({ value: m.slug, displayName: m.display_name || m.slug, description: m.description ?? '', supportsEffort: false, source: id }))
}

// kuota paket ChatGPT (jendela 5 jam dan mingguan), dari titik yang sama dengan /status klien resmi; bukan API resmi, jadi
// bentuk jawabannya bisa berubah dan kegagalan cukup berarti "tidak ada info kuota"
export async function gptPlan(id: SourceId): Promise<PlanInfo | null> {
  const a = readAuth(id)
  const r = await fetch(USAGE_URL, { headers: { ...(await gptHeaders(id)), accept: 'application/json' }, signal: AbortSignal.timeout(15_000) })
  if (!r.ok) throw new GptError(`Kuota ChatGPT: ${r.status}`)
  const j = (await r.json()) as Record<string, any>
  const rl = (j.rate_limit ?? {}) as Record<string, any>
  const win = (w: Record<string, any> | undefined, label: string) => {
    const used = Number(w?.used_percent)
    if (!w || !Number.isFinite(used)) return null
    const reset = Number(w.reset_at)
    return { label, utilization: Math.min(100, Math.max(0, used)), resetsAt: Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000).toISOString() : null }
  }
  const session = win(rl.primary_window, '5 jam')
  const weekly = win(rl.secondary_window, 'Mingguan')
  if (!session && !weekly) return null
  const plan = String(j.plan_type ?? a?.plan ?? '')
  return { subscription: plan ? `ChatGPT ${plan.charAt(0).toUpperCase()}${plan.slice(1)}` : 'ChatGPT', session, weekly: weekly ? [weekly] : [] }
}

// menjaga token tetap segar walau tidak ada yang memakai, supaya refresh token tidak kedaluwarsa karena diam
export function startGptKeepalive() {
  const tick = async () => {
    for (const a of extraAccounts()) {
      if (a.type !== 'gpt' || !readAuth(a.id)) continue
      try {
        await validAuth(a.id)
      } catch (e) {
        console.error(`[gpt] keepalive ${a.id}: ${(e as Error).message}`)
      }
    }
  }
  setTimeout(tick, 25_000).unref()
  setInterval(tick, KEEPALIVE_MS).unref()
}
