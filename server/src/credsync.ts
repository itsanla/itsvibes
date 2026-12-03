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

// tampilan sheet: tajuk hijau tua bertulisan putih, garis tepi tipis tanpa garis kisi, filter di tajuk, Grup dan Diubah digabung per grup.
// Bukan "Tabel" bawaan Google Sheets karena Tabel tidak mengizinkan sel gabung.
const rgb = (hex: string) => ({ red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255 })
const HEAD_BG = rgb('#2e5e3e')
const LINE = { style: 'SOLID', colorStyle: { rgbColor: rgb('#d9d9d9') } }
const WIDTHS = [190, 150, 280, 340, 150]
const MONO = new Set([2, 3]) // Variabel, Nilai
const MERGED = [0, 4] // Grup, Diubah

const shown = (iso: string) =>
  iso ? new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''

interface Sheet { rows: string[][]; spans: [number, number][] } // spans: [baris awal data, jumlah baris] per grup

function formatRequests(sheetId: number, sh: Sheet): unknown[] {
  const n = sh.rows.length + 1
  const range = (r0: number, r1: number, c0 = 0, c1 = HEADER.length) => ({ sheetId, startRowIndex: r0, endRowIndex: r1, startColumnIndex: c0, endColumnIndex: c1 })
  const reqs: unknown[] = [
    { updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1, hideGridlines: true }, tabColorStyle: { rgbColor: HEAD_BG } }, fields: 'gridProperties.frozenRowCount,gridProperties.hideGridlines,tabColorStyle' } },
    // tajuk
    {
      repeatCell: {
        range: range(0, 1),
        cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: HEAD_BG }, horizontalAlignment: 'CENTER', verticalAlignment: 'MIDDLE', textFormat: { bold: true, fontSize: 10, foregroundColorStyle: { rgbColor: rgb('#ffffff') } } } },
        fields: 'userEnteredFormat(backgroundColorStyle,horizontalAlignment,verticalAlignment,textFormat)',
      },
    },
    { updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 34 }, fields: 'pixelSize' } },
    { setBasicFilter: { filter: { range: range(0, n) } } },
    ...WIDTHS.map((px, i) => ({ updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 }, properties: { pixelSize: px }, fields: 'pixelSize' } })),
  ]
  if (n > 1) {
    reqs.push(
      { updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: 1, endIndex: n }, properties: { pixelSize: 28 }, fields: 'pixelSize' } },
      {
        repeatCell: {
          range: range(1, n),
          cell: { userEnteredFormat: { verticalAlignment: 'MIDDLE', wrapStrategy: 'CLIP', padding: { left: 6, right: 6, top: 2, bottom: 2 }, textFormat: { fontSize: 10 } } },
          fields: 'userEnteredFormat(verticalAlignment,wrapStrategy,padding,textFormat)',
        },
      },
      ...[...MONO].map(c => ({ repeatCell: { range: range(1, n, c, c + 1), cell: { userEnteredFormat: { textFormat: { fontFamily: 'Roboto Mono', fontSize: 10 } } }, fields: 'userEnteredFormat.textFormat' } })),
      { repeatCell: { range: range(1, n, 0, 1), cell: { userEnteredFormat: { verticalAlignment: 'TOP', textFormat: { bold: true, fontSize: 10 } } }, fields: 'userEnteredFormat(verticalAlignment,textFormat)' } },
      { repeatCell: { range: range(1, n, 4, 5), cell: { userEnteredFormat: { verticalAlignment: 'TOP', textFormat: { fontSize: 10, foregroundColorStyle: { rgbColor: rgb('#6b6b6b') } } } }, fields: 'userEnteredFormat(verticalAlignment,textFormat)' } },
      ...sh.spans.filter(([, len]) => len > 1).flatMap(([start, len]) => MERGED.map(c => ({ mergeCells: { range: range(start, start + len, c, c + 1), mergeType: 'MERGE_ALL' } }))),
    )
  }
  reqs.push({ updateBorders: { range: range(0, n), top: LINE, bottom: LINE, left: LINE, right: LINE, innerHorizontal: LINE, innerVertical: LINE } })
  return reqs
}

async function writeAll(id: string) {
  const sheets = new Map<string, Sheet>()
  for (const g of credsForSync()) {
    const sh = sheets.get(g.type) ?? { rows: [], spans: [] }
    if (g.fields.length) sh.spans.push([sh.rows.length + 1, g.fields.length])
    for (const f of g.fields) sh.rows.push([g.name, f.key, f.variable, f.value, shown(g.updated)])
    sheets.set(g.type, sh)
  }
  if (!sheets.size) sheets.set('Lainnya', { rows: [], spans: [] })
  const titles = [...sheets.keys()].sort((a, b) => a.localeCompare(b))
  type Props = { sheetId: number; title: string }
  const props = async () =>
    ((await gapi<{ sheets?: { properties: Props }[] }>(`${SHEETS}/spreadsheets/${id}?fields=sheets.properties(sheetId,title)`)).sheets ?? []).map(s => s.properties)

  // sheet: tambah yang belum ada dulu, baru hapus yang jenisnya sudah tidak dipakai (spreadsheet wajib punya minimal satu sheet)
  const existing = await props()
  const add = titles.filter(t => !existing.some(e => e.title === t))
  const drop = existing.filter(e => !titles.includes(e.title))
  const requests = [
    ...add.map(title => ({ addSheet: { properties: { title } } })),
    ...drop.map(e => ({ deleteSheet: { sheetId: e.sheetId } })),
  ]
  if (requests.length) await gapi(`${SHEETS}/spreadsheets/${id}:batchUpdate`, { method: 'POST', body: { requests } })
  const now = (await props()).filter(p => titles.includes(p.title))

  // isi ditulis ulang utuh: lepas gabungan dan format lama, kosongkan, tulis tajuk + baris (RAW: nilai berawalan "=" bukan rumus), lalu format
  await gapi(`${SHEETS}/spreadsheets/${id}:batchUpdate`, {
    method: 'POST',
    body: { requests: now.flatMap(p => [{ unmergeCells: { range: { sheetId: p.sheetId } } }, { repeatCell: { range: { sheetId: p.sheetId }, cell: {}, fields: 'userEnteredFormat' } }]) },
  })
  await gapi(`${SHEETS}/spreadsheets/${id}/values:batchClear`, { method: 'POST', body: { ranges: titles.map(sheetRange) } })
  await gapi(`${SHEETS}/spreadsheets/${id}/values:batchUpdate`, {
    method: 'POST',
    body: { valueInputOption: 'RAW', data: titles.map(t => ({ range: `${sheetRange(t)}!A1`, values: [HEADER, ...(sheets.get(t)?.rows ?? [])] })) },
  })
  await gapi(`${SHEETS}/spreadsheets/${id}:batchUpdate`, {
    method: 'POST',
    body: { requests: now.flatMap(p => formatRequests(p.sheetId, sheets.get(p.title)!)) },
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
