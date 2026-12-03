import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CONFIG_DIR, GROK_DEFAULT_MODEL, GROK_PROXY_PORT, GROK_PROXY_SECRET } from './config.ts'
import type { SourceId, SourceInfo } from '../../shared/protocol.ts'

// Sumber AI. Personal = login Claude Code bawaan di mesin ini. Produk = login kedua di folder config
// sendiri. Akun tambahan (`itsvibes auth login --type=claude|grok`) = login lain di folder sendiri, daftarnya di accounts.json.
// Merapi = gateway AI perusahaan yang berbicara format Anthropic. Isi kunci tidak pernah ada di repo.

export const CLAUDE_DIR = path.join(os.homedir(), '.claude')
export const ACCOUNTS_DIR = path.join(CONFIG_DIR, 'accounts')
export const PRODUK_DIR = path.join(ACCOUNTS_DIR, 'produk')
const ACCOUNTS_FILE = path.join(CONFIG_DIR, 'accounts.json')
export const RESERVED_IDS = ['personal', 'produk', 'merapi']

export type AccountType = 'claude' | 'grok'
export interface ExtraAccount { id: string; label: string; type: AccountType }

// akun tambahan di luar personal dan produk; dibaca tiap kali supaya akun baru langsung dikenal tanpa restart
export function extraAccounts(): ExtraAccount[] {
  try {
    const list = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8')) as (Omit<ExtraAccount, 'type'> & { type?: AccountType })[]
    return list
      .filter(a => typeof a?.id === 'string' && /^[a-z0-9-]{2,20}$/.test(a.id) && !RESERVED_IDS.includes(a.id))
      .map(a => ({ id: a.id, label: String(a.label || a.id), type: a.type === 'grok' ? ('grok' as const) : ('claude' as const) }))
  } catch {
    return []
  }
}

export function saveExtraAccounts(list: ExtraAccount[]) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(list, null, 2), { mode: 0o600 })
}

export function sourceType(id: SourceId): SourceInfo['type'] {
  if (id === 'merapi') return 'merapi'
  return extraAccounts().find(a => a.id === id)?.type ?? 'claude'
}

// folder config milik sumber berbasis login (Claude Code: ~/.claude atau folder akun; Grok: GROK_HOME)
export function accountDir(id: string): string {
  return id === 'personal' ? CLAUDE_DIR : id === 'produk' ? PRODUK_DIR : path.join(ACCOUNTS_DIR, id)
}
const MERAPI_ENV = path.join(CONFIG_DIR, 'merapi.env')
const MERAPI_URL = process.env.ITSVIBES_MERAPI_URL ?? 'https://ai.merapi.javan.id'
// model Claude di gateway ditolak untuk key ini, jadi sumber Merapi memakai satu model tetap yang terbukti bisa memanggil tool
export const MERAPI_MODEL = process.env.ITSVIBES_MERAPI_MODEL ?? 'gpt-6-luna'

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

// berkas hasil login: grok-auth.json (xai.ts) untuk Grok, .credentials.json milik Claude Code
export function hasLogin(type: AccountType, id: SourceId): boolean {
  return fs.existsSync(path.join(accountDir(id), type === 'grok' ? 'grok-auth.json' : '.credentials.json'))
}

export function sourceReady(id: SourceId): boolean {
  if (id === 'merapi') return !!merapiKey()
  if (id === 'personal') return true
  return hasLogin(sourceType(id) === 'grok' ? 'grok' : 'claude', id)
}

export function sourceList(): SourceInfo[] {
  return [
    {
      id: 'produk', label: 'Produk', type: 'claude', ready: sourceReady('produk'),
      hint: sourceReady('produk') ? 'Akun Claude Code perusahaan' : `Belum ada kredensial. Login di Bima (CLAUDE_CONFIG_DIR=${PRODUK_DIR} claude auth login) atau pasang berkas yang sudah ada: node server/src/index.ts gateway-import produk <.credentials.json>`,
    },
    { id: 'personal', label: 'Personal', type: 'claude', ready: true, hint: 'Akun Claude Code pribadi' },
    ...extraAccounts().map(a => ({
      id: a.id, label: a.label, type: a.type, ready: sourceReady(a.id),
      hint: sourceReady(a.id)
        ? a.type === 'grok' ? `Akun Grok (xAI), dijalankan Claude Code lewat penerjemah lokal, model ${GROK_DEFAULT_MODEL}` : 'Akun Claude Code tambahan'
        : `Belum login. Di Bima: itsvibes auth login --type=${a.type} --name=${a.id}`,
    })),
    {
      id: 'merapi', label: 'Merapi', type: 'merapi', ready: sourceReady('merapi'),
      hint: sourceReady('merapi') ? `Gateway AI perusahaan, model ${MERAPI_MODEL}, tanpa kuota 5 jam` : `Key belum ada di ${MERAPI_ENV}`,
    },
  ]
}

// variabel tambahan untuk proses claude sesuai sumber
export function sourceEnv(id: SourceId): Record<string, string> {
  if (id !== 'personal' && id !== 'merapi' && sourceType(id) === 'grok') {
    // Claude Code tetap yang menjalankan agen; permintaannya dibelokkan ke penerjemah lokal (grokproxy.ts) yang memakai login xAI akun ini
    return {
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${GROK_PROXY_PORT}/${id}`,
      ANTHROPIC_AUTH_TOKEN: GROK_PROXY_SECRET,
      ANTHROPIC_DEFAULT_OPUS_MODEL: GROK_DEFAULT_MODEL,
      ANTHROPIC_DEFAULT_SONNET_MODEL: GROK_DEFAULT_MODEL,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: GROK_DEFAULT_MODEL,
      CLAUDE_CODE_SUBAGENT_MODEL: GROK_DEFAULT_MODEL,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    }
  }
  if (id !== 'personal' && id !== 'merapi') return { CLAUDE_CONFIG_DIR: accountDir(id) }
  if (id === 'merapi') {
    return {
      ANTHROPIC_BASE_URL: MERAPI_URL,
      ANTHROPIC_AUTH_TOKEN: merapiKey(),
      // alias model dan panggilan latar belakang harus jatuh ke model yang tersedia di gateway
      ANTHROPIC_DEFAULT_OPUS_MODEL: MERAPI_MODEL,
      ANTHROPIC_DEFAULT_SONNET_MODEL: MERAPI_MODEL,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: MERAPI_MODEL,
      CLAUDE_CODE_SUBAGENT_MODEL: MERAPI_MODEL,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    }
  }
  return {}
}
