import fs from 'node:fs'
import path from 'node:path'
import { CONFIG_DIR } from './config.ts'

// Tata letak spreadsheet kredensial (credsync.ts): kolom (urutan, judul, lebar, mana yang tampil), warna, huruf, tinggi baris,
// gabung sel per grup, filter, garis kisi, dan belang per grup. Tidak berisi rahasia, jadi agen boleh mengubahnya lewat
// `itsvibes cred layout set '<json>'`; server memantau berkasnya dan menyinkronkan ulang spreadsheet beberapa detik kemudian.

export const LAYOUT_FILE = path.join(CONFIG_DIR, 'cred-layout.json')

export const FIELDS = ['group', 'type', 'key', 'variable', 'value', 'updated'] as const
export type Field = (typeof FIELDS)[number]
// kolom yang nilainya sama untuk semua kunci dalam satu grup: yang boleh digabung
export const GROUP_FIELDS: Field[] = ['group', 'type', 'updated']

export interface Column { field: Field; title: string; width: number }
export interface Layout {
  columns: Column[]
  headerColor: string
  headerTextColor: string
  borderColor: string
  stripeColor: string | null // latar belang selang-seling per grup; null = putih semua
  fontSize: number
  headerHeight: number
  rowHeight: number
  monoFields: Field[]
  mergeGroups: boolean
  groupBold: boolean
  filter: boolean
  gridlines: boolean
  wrap: boolean
}

export const DEFAULT_LAYOUT: Layout = {
  columns: [
    { field: 'group', title: 'Grup', width: 190 },
    { field: 'key', title: 'Kunci', width: 150 },
    { field: 'variable', title: 'Variabel', width: 280 },
    { field: 'value', title: 'Nilai', width: 340 },
    { field: 'updated', title: 'Diubah', width: 150 },
  ],
  headerColor: '#2e5e3e',
  headerTextColor: '#ffffff',
  borderColor: '#d9d9d9',
  stripeColor: null,
  fontSize: 10,
  headerHeight: 34,
  rowHeight: 28,
  monoFields: ['variable', 'value'],
  mergeGroups: true,
  groupBold: true,
  filter: true,
  gridlines: false,
  wrap: false,
}

export const LAYOUT_HELP = `Kunci tata letak (semua opsional di "set"; columns diganti utuh bila dikirim):
  columns       daftar kolom berurutan: {"field": ${FIELDS.join('|')}, "title": teks, "width": 40-800 px}; kolom yang tidak disebut tidak tampil
  headerColor, headerTextColor, borderColor   warna #rrggbb
  stripeColor   #rrggbb untuk belang selang-seling per grup, atau null
  fontSize 6-24, headerHeight 18-120, rowHeight 18-120
  monoFields    field yang memakai huruf monospace
  mergeGroups   gabung sel ${GROUP_FIELDS.join('/')} untuk semua kunci dalam satu grup
  groupBold, filter (panah filter di tajuk), gridlines (garis kisi bawaan), wrap (teks panjang turun baris)`

class LayoutError extends Error {}

const color = (v: unknown, name: string) => {
  if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) throw new LayoutError(`${name} harus warna #rrggbb`)
  return v.toLowerCase()
}
const num = (v: unknown, name: string, min: number, max: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new LayoutError(`${name} harus angka ${min}-${max}`)
  return Math.round(v)
}
const bool = (v: unknown, name: string) => {
  if (typeof v !== 'boolean') throw new LayoutError(`${name} harus true atau false`)
  return v
}
const field = (v: unknown, name: string): Field => {
  if (!FIELDS.includes(v as Field)) throw new LayoutError(`${name}: field "${String(v)}" tidak dikenal (${FIELDS.join(', ')})`)
  return v as Field
}

function validate(x: Record<string, unknown>): Layout {
  const known = new Set(Object.keys(DEFAULT_LAYOUT))
  for (const k of Object.keys(x)) if (!known.has(k)) throw new LayoutError(`kunci "${k}" tidak dikenal`)
  const l = { ...DEFAULT_LAYOUT, ...x } as Record<string, unknown>
  if (!Array.isArray(l.columns) || !l.columns.length) throw new LayoutError('columns minimal satu kolom')
  const seen = new Set<Field>()
  const columns = (l.columns as Record<string, unknown>[]).map((c, i) => {
    const f = field(c?.field, `columns[${i}]`)
    if (seen.has(f)) throw new LayoutError(`kolom ${f} dobel`)
    seen.add(f)
    const title = typeof c.title === 'string' && c.title.trim() ? c.title.trim().slice(0, 40) : (DEFAULT_LAYOUT.columns.find(d => d.field === f)?.title ?? f)
    return { field: f, title, width: c.width === undefined ? 150 : num(c.width, `columns[${i}].width`, 40, 800) }
  })
  if (!Array.isArray(l.monoFields)) throw new LayoutError('monoFields harus daftar field')
  return {
    columns,
    headerColor: color(l.headerColor, 'headerColor'),
    headerTextColor: color(l.headerTextColor, 'headerTextColor'),
    borderColor: color(l.borderColor, 'borderColor'),
    stripeColor: l.stripeColor === null ? null : color(l.stripeColor, 'stripeColor'),
    fontSize: num(l.fontSize, 'fontSize', 6, 24),
    headerHeight: num(l.headerHeight, 'headerHeight', 18, 120),
    rowHeight: num(l.rowHeight, 'rowHeight', 18, 120),
    monoFields: [...new Set((l.monoFields as unknown[]).map((f, i) => field(f, `monoFields[${i}]`)))],
    mergeGroups: bool(l.mergeGroups, 'mergeGroups'),
    groupBold: bool(l.groupBold, 'groupBold'),
    filter: bool(l.filter, 'filter'),
    gridlines: bool(l.gridlines, 'gridlines'),
    wrap: bool(l.wrap, 'wrap'),
  }
}

// berkas rusak atau isinya tidak lolos: pakai bawaan supaya sinkronisasi tetap jalan
export function loadLayout(): Layout {
  try {
    return validate(JSON.parse(fs.readFileSync(LAYOUT_FILE, 'utf8')) as Record<string, unknown>)
  } catch {
    return DEFAULT_LAYOUT
  }
}

function store(l: Layout) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  fs.writeFileSync(`${LAYOUT_FILE}.tmp`, JSON.stringify(l, null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(`${LAYOUT_FILE}.tmp`, LAYOUT_FILE)
}

// patch JSON: kunci yang dikirim menimpa yang tersimpan, sisanya tetap. Galat validasi dilempar sebagai Error biasa berpesan jelas
export function setLayout(patch: string): Layout {
  let p: unknown
  try {
    p = JSON.parse(patch)
  } catch {
    throw new Error('Bukan JSON yang valid. Contoh: itsvibes cred layout set \'{"headerColor":"#1f4e79"}\'')
  }
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('Isinya harus objek JSON')
  try {
    const next = validate({ ...loadLayout(), ...(p as Record<string, unknown>) })
    store(next)
    return next
  } catch (e) {
    if (e instanceof LayoutError) throw new Error(`Tata letak ditolak: ${e.message}`)
    throw e
  }
}

export function resetLayout(): Layout {
  store(DEFAULT_LAYOUT)
  return DEFAULT_LAYOUT
}
