import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CONFIG_DIR, GPT_PROXY_PORT, GPT_PROXY_SECRET, GROK_PROXY_PORT, GROK_PROXY_SECRET } from './config.ts'
import { defaultOf } from './modelstore.ts'
import type { SourceId, SourceInfo } from '../../shared/protocol.ts'

// Sumber AI. Personal = login Claude Code bawaan di mesin ini. Produk = login kedua di folder config
// sendiri. Akun tambahan tersimpan di accounts.json, dengan berkas login masing-masing.
// Merapi = gateway AI perusahaan yang berbicara format Anthropic. Isi kunci tidak pernah ada di repo.

export const CLAUDE_DIR = path.join(os.homedir(), '.claude')
export const ACCOUNTS_DIR = path.join(CONFIG_DIR, 'accounts')
export const PRODUK_DIR = path.join(ACCOUNTS_DIR, 'produk')
const ACCOUNTS_FILE = path.join(CONFIG_DIR, 'accounts.json')
export const RESERVED_IDS = ['personal', 'produk', 'merapi']

// sumber bawaan yang dihapus dari Pengaturan: hanya tidak ditampilkan lagi, dan bisa dikembalikan dari sana
const HIDDEN_FILE = path.join(CONFIG_DIR, 'hidden-sources.json')
export const HIDEABLE_IDS = ['personal', 'produk']
export function hiddenSources(): string[] {
  try {
    const list = JSON.parse(fs.readFileSync(HIDDEN_FILE, 'utf8')) as unknown[]
    return HIDEABLE_IDS.filter(id => list.includes(id))
  } catch {
    return []
  }
}
export function setHidden(id: string, hidden: boolean) {
  const next = hiddenSources().filter(x => x !== id)
  if (hidden) next.push(id)
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  fs.writeFileSync(HIDDEN_FILE, JSON.stringify(next))
}

// semua sumber berupa akun Claude (login Claude Code) yang masih dipakai
export const claudeSources = (): SourceId[] => [
  ...HIDEABLE_IDS.filter(id => !hiddenSources().includes(id)),
  ...extraAccounts().filter(a => a.type === 'claude').map(a => a.id),
]

export type AccountType = 'claude' | 'grok' | 'gpt' | 'api'
// api: gateway lain yang berbicara format Anthropic (alamat dan key); keynya di berkas sendiri, tidak di accounts.json.
// model: hanya cadangan untuk gateway yang tidak menyediakan daftar model
export interface ExtraAccount {
  id: string
  label: string
  type: AccountType
  baseUrl?: string
  model?: string
}

// akun tambahan di luar personal dan produk; dibaca tiap kali supaya akun baru langsung dikenal tanpa restart
export function extraAccounts(): ExtraAccount[] {
  try {
    const list = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8')) as (Omit<ExtraAccount, 'type'> & { type?: AccountType })[]
    return list
      .filter(a => typeof a?.id === 'string' && /^[a-z0-9-]{2,20}$/.test(a.id) && !RESERVED_IDS.includes(a.id))
      .map((a): ExtraAccount => {
        const type: AccountType = a.type === 'grok' || a.type === 'gpt' || a.type === 'api' ? a.type : 'claude'
        return {
          id: a.id, label: String(a.label || a.id), type,
          ...(type === 'api' ? { baseUrl: String(a.baseUrl ?? ''), model: String(a.model ?? '') } : {}),
        }
      })
  } catch {
    return []
  }
}

export function saveExtraAccounts(list: ExtraAccount[]) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  const tmp = `${ACCOUNTS_FILE}.${crypto.randomUUID()}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), { mode: 0o600, flag: 'wx' })
    fs.renameSync(tmp, ACCOUNTS_FILE)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}

export function sourceType(id: SourceId): SourceInfo['type'] {
  if (id === 'merapi') return 'merapi'
  return extraAccounts().find(a => a.id === id)?.type ?? 'claude'
}

// key sumber bertipe api, satu berkas per akun (0600); tidak pernah dikirim ke klien
const KEYS_DIR = path.join(CONFIG_DIR, 'keys')
const keyFile = (id: string) => path.join(KEYS_DIR, `${id}.key`)
export function apiKey(id: string): string {
  try {
    return fs.readFileSync(keyFile(id), 'utf8').trim()
  } catch {
    return ''
  }
}
export function saveApiKey(id: string, key: string) {
  fs.mkdirSync(KEYS_DIR, { recursive: true, mode: 0o700 })
  fs.writeFileSync(keyFile(id), key.trim() + '\n', { mode: 0o600 })
}
export function removeApiKey(id: string) {
  fs.rmSync(keyFile(id), { force: true })
}
export const apiAccount = (id: SourceId) => extraAccounts().find(a => a.id === id && a.type === 'api')

// nama akun otomatis: akun3, akun4, ... untuk Claude, nama jenis dan nomor untuk sumber lain
export function nextId(type: AccountType): string {
  const used = new Set([...RESERVED_IDS, ...extraAccounts().map(a => a.id)])
  const base = type === 'claude' ? '' : type
  if (base) for (let n = 1; ; n++) if (!used.has(n === 1 ? base : `${base}${n}`)) return n === 1 ? base : `${base}${n}`
  for (let n = 3; ; n++) if (!used.has(`akun${n}`)) return `akun${n}`
}
export function defaultLabel(type: AccountType, id: string): string {
  if (type === 'grok') return `Grok${id === 'grok' ? '' : ' ' + id.replace(/^grok/, '')}`
  if (type === 'gpt') return `GPT${id === 'gpt' ? '' : ' ' + id.replace(/^gpt/, '')}`
  if (type === 'api') return `API${id === 'api' ? '' : ' ' + id.replace(/^api/, '')}`
  return `Akun ${id.replace(/^akun/, '') || id}`
}

// folder config milik sumber berbasis login (Claude Code: ~/.claude atau folder akun; Grok dan GPT: token di folder akun)
export function accountDir(id: string): string {
  return id === 'personal' ? CLAUDE_DIR : id === 'produk' ? PRODUK_DIR : path.join(ACCOUNTS_DIR, id)
}

const MERAPI_ENV = path.join(CONFIG_DIR, 'merapi.env')
const MERAPI_URL = process.env.ITSVIBES_MERAPI_URL ?? 'https://ai.merapi.javan.id'

export const MERAPI_BASE = MERAPI_URL
export function merapiKey(): string {
  try {
    return /^ITSVIBES_MERAPI_KEY=(.+)$/m.exec(fs.readFileSync(MERAPI_ENV, 'utf8'))?.[1].trim() ?? ''
  } catch {
    return ''
  }
}

// Folder akun selain personal hanya berbeda di login: riwayat sesi, memory, settings, dan skill ditautkan ke ~/.claude,
// jadi semua sesi tetap terlihat dan bisa dilanjutkan dari sumber mana pun.
export function prepareAccount(id: string) {
  const dir = accountDir(id)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  for (const name of fs.readdirSync(CLAUDE_DIR)) {
    if (name.startsWith('.')) continue // .credentials.json dan penanda milik tiap login
    const link = path.join(dir, name)
    if (!fs.existsSync(link)) fs.symlinkSync(path.join(CLAUDE_DIR, name), link)
  }
  const state = path.join(dir, '.claude.json')
  if (!fs.existsSync(state)) fs.writeFileSync(state, JSON.stringify({ hasCompletedOnboarding: true }), { mode: 0o600 })
}

// berkas hasil login: Claude Code, Grok, dan GPT masing-masing menyimpan kredensialnya di folder akun
const LOGIN_FILE: Record<'claude' | 'grok' | 'gpt', string> = { claude: '.credentials.json', grok: 'grok-auth.json', gpt: 'gpt-auth.json' }
export function hasLogin(type: AccountType, id: SourceId): boolean {
  if (type === 'api') return false
  const file = path.join(accountDir(id), LOGIN_FILE[type])
  if (type !== 'claude') return fs.existsSync(file)
  // login Claude yang tokennya habis dan tidak bisa diperpanjang sama saja dengan belum login
  try {
    const o = JSON.parse(fs.readFileSync(file, 'utf8'))?.claudeAiOauth
    if (!o?.accessToken) return false
    return Number(o.expiresAt) > Date.now() || (!!o.refreshToken && !(Number(o.refreshTokenExpiresAt) < Date.now()))
  } catch {
    return false
  }
}

// Merapi dan akun api sama-sama gateway berformat Anthropic
export const isGateway = (id: SourceId) => id === 'merapi' || sourceType(id) === 'api'

export function sourceReady(id: SourceId): boolean {
  if (id === 'merapi') return !!merapiKey()
  if (hiddenSources().includes(id)) return false
  const a = apiAccount(id)
  if (a) return !!(a.baseUrl && apiKey(id))
  const type = sourceType(id)
  return type !== 'merapi' && hasLogin(type, id)
}

export function saveMerapiKey(key: string) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  fs.writeFileSync(MERAPI_ENV, `ITSVIBES_MERAPI_KEY=${key.trim()}\n`, { mode: 0o600 })
}
export function removeMerapiKey() {
  fs.rmSync(MERAPI_ENV, { force: true })
}

export function sourceList(): SourceInfo[] {
  const hidden = hiddenSources()
  const list: SourceInfo[] = [
    {
      id: 'produk', label: 'Produk', type: 'claude', ready: sourceReady('produk'), builtin: true,
      hint: sourceReady('produk') ? 'Akun Claude Code perusahaan' : 'Belum login. Masuk lewat Pengaturan, bagian Akun AI',
    },
    {
      id: 'personal', label: 'Personal', type: 'claude', ready: sourceReady('personal'), builtin: true,
      hint: sourceReady('personal') ? 'Akun Claude Code pribadi' : 'Login Claude Code di Bima sudah habis. Login ulang lewat terminal: claude auth login',
    },
    ...extraAccounts().map((a): SourceInfo => ({
      id: a.id, label: a.label, type: a.type, ready: sourceReady(a.id),
      ...(a.type === 'api' ? { baseUrl: a.baseUrl, model: defaultOf(a.id) || a.model, hasKey: !!apiKey(a.id) } : {}),
      hint: sourceReady(a.id)
        ? a.type === 'grok' ? 'Akun Grok (xAI), dijalankan Claude Code lewat penerjemah lokal'
          : a.type === 'gpt' ? 'Akun ChatGPT, dijalankan Claude Code lewat penerjemah lokal'
            : a.type === 'api' ? `API ${a.baseUrl}` : 'Akun Claude Code tambahan'
        : a.type === 'api' ? 'Alamat atau key belum lengkap. Lengkapi di Pengaturan'
          : 'Belum login. Masuk lewat Pengaturan, bagian Akun AI',
    })),
    {
      id: 'merapi', label: 'Merapi', type: 'merapi', ready: sourceReady('merapi'), builtin: true, baseUrl: MERAPI_URL, model: defaultOf('merapi'), hasKey: !!merapiKey(),
      hint: sourceReady('merapi') ? 'Gateway AI perusahaan, tanpa kuota 5 jam' : 'Key belum diisi. Isi lewat Pengaturan, bagian Akun AI',
    },
  ]
  return list.filter(s => !hidden.includes(s.id))
}

// sumber pengganti saat sumber yang dipilih sudah tidak ada
export function fallbackSource(): SourceId {
  const list = sourceList()
  return (list.find(s => s.ready) ?? list[0]).id
}

// alias model Claude Code (opus, sonnet, haiku) dan sub-agent harus jatuh ke model yang ada di gateway
const aliasEnv = (model: string): Record<string, string> => ({
  ...(model ? {
    ANTHROPIC_DEFAULT_OPUS_MODEL: model, ANTHROPIC_DEFAULT_SONNET_MODEL: model, ANTHROPIC_DEFAULT_HAIKU_MODEL: model, CLAUDE_CODE_SUBAGENT_MODEL: model,
  } : {}),
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
})

// variabel tambahan untuk proses claude sesuai sumber; model: pilihan sesi, tanpa itu dipakai model bawaan sumber
export function sourceEnv(id: SourceId, model = defaultOf(id)): Record<string, string> {
  const type = sourceType(id)
  // Grok dan GPT: Claude Code tetap yang menjalankan agen; permintaannya dibelokkan ke penerjemah lokal (grokproxy.ts, gptproxy.ts)
  // yang memakai login akun ini
  if (type === 'gpt') return { ANTHROPIC_BASE_URL: `http://127.0.0.1:${GPT_PROXY_PORT}/${id}`, ANTHROPIC_AUTH_TOKEN: GPT_PROXY_SECRET, ...aliasEnv(model) }
  if (type === 'grok') return { ANTHROPIC_BASE_URL: `http://127.0.0.1:${GROK_PROXY_PORT}/${id}`, ANTHROPIC_AUTH_TOKEN: GROK_PROXY_SECRET, ...aliasEnv(model) }
  if (type === 'api') return { ANTHROPIC_BASE_URL: apiAccount(id)?.baseUrl ?? '', ANTHROPIC_AUTH_TOKEN: apiKey(id), ...aliasEnv(model) }
  if (id === 'merapi') return { ANTHROPIC_BASE_URL: MERAPI_URL, ANTHROPIC_AUTH_TOKEN: merapiKey(), ...aliasEnv(model) }
  if (id !== 'personal') return { CLAUDE_CONFIG_DIR: accountDir(id) }
  return {}
}
