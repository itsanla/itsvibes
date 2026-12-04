import { useEffect, useSyncExternalStore } from 'react'
import type { CredGroup, CredReveal } from '../../../shared/protocol'
import type { client } from '../lib/client'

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
  return s
}

// sama dengan varName di server/src/creds.ts: nama variabel yang dipakai agen
export const varName = (group: string, key: string) => `${group}_${key}`.toUpperCase().replace(/-/g, '_')

// jenis bawaan (folder di sidebar, sheet di spreadsheet); jenis lain boleh diketik sendiri
export const DEFAULT_TYPE = 'Lainnya'
// jenis umum: selalu tampil sebagai folder di sidebar walau masih kosong (Lainnya hanya bila ada isinya)
export const TYPES = ['PAT', 'MCP', 'OAuth', 'SSH', 'TOTP', 'Database', 'Email', DEFAULT_TYPE]

// isian awal untuk grup baru
export const PRESETS: { label: string; name: string; type: string; keys: string[] }[] = [
  { label: 'Odoo', name: 'odoo', type: DEFAULT_TYPE, keys: ['URL', 'DB', 'USER', 'PASSWORD'] },
  { label: 'Email', name: 'email', type: DEFAULT_TYPE, keys: ['HOST', 'USER', 'PASSWORD'] },
  { label: 'API token', name: 'api', type: 'PAT', keys: ['URL', 'TOKEN'] },
]
