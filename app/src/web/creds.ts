import { useEffect, useSyncExternalStore } from 'react'
import type { CredGroup, CredReveal } from '../../../shared/protocol'
import type { client } from '../lib/client'
import { kv } from '../lib/kv'

// Daftar grup kredensial yang dipakai bersama oleh tab Cred di sidebar dan formulirnya di area utama.
// Hanya nama grup dan variabel; nilainya tidak pernah sampai ke browser.

// revealed: nilai terbuka (grup -> KUNCI -> nilai) setelah password halaman benar; hanya di memori dan ditutup saat meninggalkan halaman Cred
interface State { list: CredGroup[] | null; err: string; missing: boolean; revealed: Record<string, Record<string, string>> | null }
let state: State = { list: null, err: '', missing: false, revealed: null }
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}

export const setCreds = (list: CredGroup[]) => set({ list, err: '', missing: false })

export const setRevealed = (data: CredReveal[] | null) =>
  set({ revealed: data && Object.fromEntries(data.map(g => [g.name, Object.fromEntries(g.fields.map(f => [f.key, f.value]))])) })

export function loadCreds(c: typeof client) {
  c.creds().then(setCreds, e => {
    // server lama tanpa /api/creds (belum di-restart)
    if ((e as { status?: number }).status === 404) set({ missing: true })
    else set({ err: e instanceof Error ? e.message : String(e) })
  })
}

// bentuk daftar (grup, jenis, kunci): nilai terbuka hanya valid selama bentuk ini sama
const shape = (l: CredGroup[] | null) => JSON.stringify((l ?? []).map(g => [g.name, g.type, g.fields.map(f => f.key)]))

function refreshCreds(c: typeof client) {
  c.creds().then(next => {
    const changed = shape(next) !== shape(state.list)
    set({ list: next, err: '', missing: false, ...(changed ? { revealed: null } : {}) })
  }, () => {})
}

export function useCreds(c: typeof client): State {
  const s = useSyncExternalStore(cb => {
    listeners.add(cb)
    return () => {
      listeners.delete(cb)
    }
  }, () => state)
  useEffect(() => {
    if (c.ready && c.paired && s.list === null && !s.missing) loadCreds(c)
  }, [c, c.ready, c.paired, s.list, s.missing])
  useEffect(() => c.onCredsChanged(() => refreshCreds(c)), [c])
  return s
}

// sama dengan varName di server/src/creds.ts: nama variabel yang dipakai agen
export const varName = (group: string, key: string) => `${group}_${key}`.toUpperCase().replace(/-/g, '_')

// jenis bawaan (folder di sidebar, sheet di spreadsheet); jenis lain boleh diketik sendiri
export const DEFAULT_TYPE = 'JAVAN'
// server lama (sebelum restart) masih mengirim nama bawaan lama
export const typeOf = (t?: string) => (!t || t === 'Lainnya' ? DEFAULT_TYPE : t)
// jenis umum: selalu tampil sebagai folder di sidebar walau masih kosong (semuanya, supaya selalu bisa jadi tujuan seret-lepas)
// jenis TOTP: grup berisi kunci SEED (base32 atau otpauth://), kodenya dihitung di tab Cred
export const TOTP_TYPE = 'TOTP'
export const TYPES = ['PAT', 'MCP', 'OAuth', 'SSH', 'TOTP', 'Database', 'Email', DEFAULT_TYPE]

// folder buatan pengguna disimpan di perangkat ini: folder baru langsung tampil sebelum ada grup di dalamnya
const EXTRA_KEY = 'itsvibes.cred-folders'
export function extraTypes(): string[] {
  try {
    const d = JSON.parse(kv.get(EXTRA_KEY) ?? '[]')
    return Array.isArray(d) ? d.filter((t): t is string => typeof t === 'string') : []
  } catch {
    return []
  }
}
// nama jenis juga jadi nama sheet di spreadsheet, jadi karakter yang ditolak Google Sheets dibuang
export const cleanType = (s: string) => s.replace(/[[\]*?:/\\']/g, '').trim().slice(0, 24)
export function addExtraType(t: string) {
  const cur = extraTypes()
  if (cur.some(x => x.toLowerCase() === t.toLowerCase())) return
  kv.set(EXTRA_KEY, JSON.stringify([...cur, t]))
}
export function removeExtraType(t: string) {
  kv.set(EXTRA_KEY, JSON.stringify(extraTypes().filter(x => x.toLowerCase() !== t.toLowerCase())))
}

// isian awal untuk grup baru
export const PRESETS: { label: string; name: string; type: string; keys: string[] }[] = [
  { label: 'Odoo', name: 'odoo', type: DEFAULT_TYPE, keys: ['URL', 'DB', 'USER', 'PASSWORD'] },
  { label: 'Email', name: 'email', type: DEFAULT_TYPE, keys: ['HOST', 'USER', 'PASSWORD'] },
  { label: 'API token', name: 'api', type: 'PAT', keys: ['URL', 'TOKEN'] },
  { label: 'TOTP', name: 'akun', type: 'TOTP', keys: ['USER', 'SEED'] },
]
