import type { EffortLevel, ModelOption } from '../../shared/protocol.ts'

// Model Claude yang tersedia dibaca dari akun (GET /v1/models), jadi model baru muncul tanpa mengubah kode atau memperbarui Claude Code.
// Katalog Claude Code hanya dipakai untuk melengkapi keterangan (tingkat upaya) dan untuk memetakan model yang belum dikenalnya.

export interface ApiModel { id: string; display_name?: string }

// satu baris katalog bawaan Claude Code: `value` bisa alias ("opus"), `resolved` nama model sebenarnya
export interface CatalogModel { value: string; resolved: string; displayName: string; description: string; efforts?: EffortLevel[] }

const API = process.env.ITSVIBES_ANTHROPIC_API ?? 'https://api.anthropic.com'
const ID_RE = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/

export async function fetchApiModels(token: string): Promise<ApiModel[]> {
  const res = await fetch(`${API}/v1/models?limit=1000`, {
    headers: { authorization: `Bearer ${token}`, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'oauth-2025-04-20' },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`Daftar model Claude: HTTP ${res.status}`)
  const data = ((await res.json()) as { data?: ApiModel[] }).data ?? []
  return data.filter(m => typeof m.id === 'string' && m.id).map(m => ({ id: m.id, display_name: m.display_name }))
}

// keluarga dan versi dari nama model; nama yang tidak berpola dianggap keluarga sendiri
function parse(id: string): { fam: string; v: number } {
  const p = ID_RE.exec(id)
  return p ? { fam: p[1], v: Number(p[2]) * 100 + Number(p[3] ?? 0) } : { fam: id, v: 0 }
}

// model terdekat yang dikenal Claude Code: versi tertinggi keluarga yang sama, atau versi tertinggi dari semuanya kalau keluarganya baru
function nearest(id: string, catalog: CatalogModel[]): CatalogModel | undefined {
  const top = (list: CatalogModel[]) => list.reduce<CatalogModel | undefined>((a, b) => (a && parse(a.resolved).v >= parse(b.resolved).v ? a : b), undefined)
  const rows = catalog.filter(c => c.value !== 'default')
  return top(rows.filter(c => parse(c.resolved).fam === parse(id).fam)) ?? top(rows)
}

// Daftar satu akun Claude: isi API apa adanya, urutan API (terbaru dulu). Hanya versi terbaru tiap keluarga yang tampil di daftar utama.
export function claudeModels(api: ApiModel[], catalog: CatalogModel[]): ModelOption[] {
  const newest = new Map<string, number>()
  for (const m of api) {
    const p = parse(m.id)
    newest.set(p.fam, Math.max(newest.get(p.fam) ?? 0, p.v))
  }
  const def = catalog.find(c => c.value === 'default')
  const rows = api.map((m): ModelOption => {
    const known = catalog.find(c => c.resolved === m.id && c.value !== 'default')
    const like = known ?? nearest(m.id, catalog)
    const p = parse(m.id)
    const main = p.v === newest.get(p.fam)
    return {
      value: m.id,
      displayName: (m.display_name ?? m.id).replace(/^Claude /, ''),
      description: known?.description ?? '',
      ...(like ? { supportsEffort: !!like.efforts?.length, efforts: like.efforts } : {}),
      ...(main ? { latest: true } : { more: true }),
    }
  })
  return [
    { value: 'default', displayName: 'Default', description: def?.description || 'Ikut pengaturan Claude Code di Bima', supportsEffort: true, efforts: def?.efforts },
    ...rows,
  ]
}

// akun yang daftarnya belum terbaca dari API: pakai yang dilaporkan Claude Code sendiri, dengan nama model sebenarnya
export function catalogModels(catalog: CatalogModel[]): ModelOption[] {
  const ids = [...new Set(catalog.filter(c => c.value !== 'default').map(c => c.resolved))]
  if (!ids.length) return []
  return claudeModels(ids.map(id => ({ id, display_name: catalog.find(c => c.resolved === id && c.value !== 'default')!.displayName })), catalog)
}

// Claude Code yang dikunci di versi lama menolak model yang tidak ada di katalognya. Pengaturan `modelPicker` dengan `behavesAs`
// memetakannya ke model terdekat yang dikenal, jadi tetap bisa dipilih. Katalog HARUS dibaca dari proses tanpa pemetaan ini:
// Claude Code melaporkan model yang dipetakan seolah-olah sudah dikenal, sehingga pemetaannya hilang pada pembacaan berikutnya.
export function pickerRows(models: ModelOption[], catalog: CatalogModel[]): { model: string; behavesAs: string }[] {
  const known = new Set(catalog.flatMap(c => [c.value, c.resolved]))
  return models.flatMap(m => {
    if (m.value === 'default' || known.has(m.value)) return []
    const base = nearest(m.value, catalog)
    return base ? [{ model: m.value, behavesAs: base.resolved }] : []
  })
}
