import fs from 'node:fs'
import path from 'node:path'
import { CONFIG_DIR } from './config.ts'
import { CredError, credsForSync, onCredChange } from './creds.ts'
import { googleAccessToken, onGoogleConnected } from './googleoauth.ts'
import type { CredSync, DriveFolder } from '../../shared/protocol.ts'

// Sinkronisasi kredensial ke spreadsheet Google: satu berkas di folder Drive pilihan pemilik (menu Settings di tab Cred), satu sheet
// per jenis (PAT, MCP, OAuth, ...), satu baris per kunci. Nilai ikut ditulis (keputusan pemilik). Berjalan otomatis beberapa detik
// setelah kredensial berubah, setelah folder dipilih, dan setelah Google terhubung. Isi sheet ditulis ulang utuh tiap sinkronisasi,
// jadi suntingan tangan di spreadsheet akan tertimpa: sumber kebenarannya tetap Bima.

const DRIVE = process.env.ITSVIBES_GOOGLE_DRIVE_API ?? 'https://www.googleapis.com/drive/v3'
const SHEETS = process.env.ITSVIBES_GOOGLE_SHEETS_API ?? 'https://sheets.googleapis.com/v4'
const SETTINGS = path.join(CONFIG_DIR, 'cred-sync.json')
const TITLE = 'itsvibes-kredensial'
const HEADER = ['Grup', 'Kunci', 'Variabel', 'Nilai', 'Diubah']
const DEBOUNCE_MS = Number(process.env.ITSVIBES_CRED_SYNC_DELAY ?? 3000)

interface Settings { folderId?: string; folderPath?: string; spreadsheetId?: string; lastSync?: string; lastError?: string }

function load(): Settings {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) as Settings
  } catch {
    return {}
  }
}

function save(patch: Settings) {
  const next = { ...load(), ...patch }
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  fs.writeFileSync(`${SETTINGS}.tmp`, JSON.stringify(next, null, 2), { mode: 0o600 })
  fs.renameSync(`${SETTINGS}.tmp`, SETTINGS)
}

async function gapi<T = any>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers: { authorization: `Bearer ${await googleAccessToken()}`, 'content-type': 'application/json', accept: 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(30_000),
  })
  const j = (await res.json().catch(() => ({}))) as Record<string, any>
  if (!res.ok) {
    const msg = j.error?.message ?? res.statusText
    if (res.status === 403 && /scope|insufficient/i.test(msg)) throw new CredError('Izin Google belum mencakup Drive. Buka Settings lalu Hubungkan ulang', 403)
    throw new CredError(`Google ${res.status}: ${msg}`, 502)
  }
  return j as T
}

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
const sheetRange = (title: string) => `'${title.replace(/'/g, "''")}'`

// folder di Drive Saya untuk pemilih folder; parent 'root' = akar Drive Saya
export async function listFolders(parent: string): Promise<DriveFolder[]> {
  const query = `'${q(parent || 'root')}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  const out: DriveFolder[] = []
  let page = ''
  do {
    const j = await gapi<{ files?: DriveFolder[]; nextPageToken?: string }>(
      `${DRIVE}/files?${new URLSearchParams({ q: query, fields: 'nextPageToken,files(id,name)', orderBy: 'name', pageSize: '200', ...(page ? { pageToken: page } : {}) })}`,
    )
    out.push(...(j.files ?? []))
    page = j.nextPageToken ?? ''
  } while (page && out.length < 1000)
  return out
}

// spreadsheet yang dipakai: yang lama kalau masih ada (dipindah kalau folder berganti), selain itu dibuat baru di folder tujuan
async function ensureSpreadsheet(folderId: string, id?: string): Promise<string> {
  if (id) {
    const f = await gapi<{ id: string; parents?: string[]; trashed?: boolean }>(`${DRIVE}/files/${id}?fields=id,parents,trashed`).catch(e => {
      if (e instanceof CredError && /Google 404/.test(e.message)) return null
      throw e
    })
    if (f && !f.trashed) {
      if (!f.parents?.includes(folderId)) {
        await gapi(`${DRIVE}/files/${id}?${new URLSearchParams({ addParents: folderId, removeParents: (f.parents ?? []).join(','), fields: 'id' })}`, { method: 'PATCH', body: {} })
      }
      return id
    }
  }
  const f = await gapi<{ id: string }>(`${DRIVE}/files?fields=id`, {
    method: 'POST',
    body: { name: TITLE, mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folderId] },
  })
  return f.id
}

async function writeAll(id: string) {
  const groups = credsForSync()
  const byType = new Map<string, string[][]>()
  for (const g of groups) {
    const rows = byType.get(g.type) ?? []
    for (const f of g.fields) rows.push([g.name, f.key, f.variable, f.value, g.updated])
    byType.set(g.type, rows)
  }
  if (!byType.size) byType.set('Lainnya', [])
  const titles = [...byType.keys()].sort((a, b) => a.localeCompare(b))

  // sheet: tambah yang belum ada dulu, baru hapus yang jenisnya sudah tidak dipakai (spreadsheet wajib punya minimal satu sheet)
  const meta = await gapi<{ sheets?: { properties: { sheetId: number; title: string } }[] }>(`${SHEETS}/spreadsheets/${id}?fields=sheets.properties(sheetId,title)`)
  const existing = (meta.sheets ?? []).map(s => s.properties)
  const add = titles.filter(t => !existing.some(e => e.title === t))
  const drop = existing.filter(e => !titles.includes(e.title))
  const requests = [
    ...add.map(title => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })),
    ...drop.map(e => ({ deleteSheet: { sheetId: e.sheetId } })),
  ]
  if (requests.length) await gapi(`${SHEETS}/spreadsheets/${id}:batchUpdate`, { method: 'POST', body: { requests } })

  // isi ditulis ulang utuh: kosongkan, lalu tulis tajuk + baris. RAW supaya nilai yang diawali "=" tidak dianggap rumus
  await gapi(`${SHEETS}/spreadsheets/${id}/values:batchClear`, { method: 'POST', body: { ranges: titles.map(sheetRange) } })
  await gapi(`${SHEETS}/spreadsheets/${id}/values:batchUpdate`, {
    method: 'POST',
    body: { valueInputOption: 'RAW', data: titles.map(t => ({ range: `${sheetRange(t)}!A1`, values: [HEADER, ...(byType.get(t) ?? [])] })) },
  })
}

let running = false
let again = false
let timer: NodeJS.Timeout | null = null

export async function syncNow(): Promise<CredSync> {
  if (running) {
    again = true
    return syncStatus()
  }
  const s = load()
  if (!s.folderId) return syncStatus()
  running = true
  try {
    const id = await ensureSpreadsheet(s.folderId, s.spreadsheetId)
    save({ spreadsheetId: id })
    await writeAll(id)
    save({ lastSync: new Date().toISOString(), lastError: '' })
  } catch (e) {
    save({ lastError: (e as Error).message })
    console.error(`[credsync] ${(e as Error).message}`)
  } finally {
    running = false
  }
  if (again) {
    again = false
    return syncNow()
  }
  return syncStatus()
}

// beberapa perubahan beruntun (simpan beberapa grup) cukup satu sinkronisasi
function schedule() {
  if (!load().folderId) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void syncNow()
  }, DEBOUNCE_MS)
  timer.unref()
}

export function startCredSync() {
  onCredChange(schedule)
  onGoogleConnected(schedule)
  schedule() // perubahan selama server mati (mis. lewat berkas) ikut terkirim saat menyala
}

export function syncStatus(): CredSync {
  const s = load()
  return {
    folderId: s.folderId ?? null,
    folderPath: s.folderPath ?? null,
    spreadsheetId: s.spreadsheetId ?? null,
    url: s.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${s.spreadsheetId}/edit` : null,
    lastSync: s.lastSync ?? null,
    lastError: s.lastError || null,
    running,
  }
}

export async function credSyncApi(method: string, action: string, input: Record<string, unknown>): Promise<[number, unknown]> {
  try {
    if (method === 'GET' && action === 'folders') return [200, await listFolders(typeof input.parent === 'string' ? input.parent : 'root')]
    if (method === 'GET' && !action) return [200, syncStatus()]
    if (method !== 'POST') return [405, { error: 'Metode tidak didukung' }]
    if (action === 'folder') {
      const folderId = typeof input.folderId === 'string' ? input.folderId.trim() : ''
      if (!folderId) throw new CredError('Pilih folder dulu')
      save({ folderId, folderPath: typeof input.folderPath === 'string' ? input.folderPath.slice(0, 300) : '' })
      return [200, await syncNow()]
    }
    if (action === 'run') return [200, await syncNow()]
    return [404, { error: 'Tidak ada' }]
  } catch (e) {
    if (e instanceof CredError) return [e.status, { error: e.message }]
    throw e
  }
}
