import type { EffortLevel, ModelOption, SourceId } from '../../../shared/protocol'

export const EFFORTS: { value: EffortLevel; label: string; hint: string }[] = [
  { value: 'low', label: 'Rendah', hint: 'Paling cepat dan hemat' },
  { value: 'medium', label: 'Sedang', hint: 'Seimbang' },
  { value: 'high', label: 'Tinggi', hint: 'Berpikir lebih dalam' },
  { value: 'xhigh', label: 'Ekstra', hint: 'Untuk tugas yang rumit' },
  { value: 'max', label: 'Maks', hint: 'Paling teliti, paling lambat' },
]

export const effortLabel = (e?: EffortLevel) => EFFORTS.find(x => x.value === e)?.label

// model yang sedang berlaku: pilihan sesi, atau yang ditandai server sebagai bawaan sumber itu
export const currentModel = (value: string | undefined, models: ModelOption[]) => value ?? models.find(m => m.preferred)?.value ?? 'default'

// "claude-opus-5-5" -> "Opus 5.5", "claude-haiku-4-5-20251001" -> "Haiku 4.5"
export function modelLabel(value: string | undefined, models: ModelOption[]): string {
  const cur = currentModel(value, models)
  const known = models.find(m => m.value === cur)
  if (known) return known.displayName
  if (cur === 'default') return 'Default'
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(cur)
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}`
  return cur
}

// yang tampil di daftar utama; sisanya di bawah "Versi lain"
export const isMainModel = (m: ModelOption) => m.latest || (!m.more && !m.value.startsWith('claude-'))

// keterangan saat sumber belum punya daftar model
export const noModelsText = (error?: string) => `Daftar model belum terbaca${error ? `: ${error}` : '. Coba lagi sebentar.'}`

export const needsCredit = (m: ModelOption) => /fable/i.test(m.value) || /kredit|usage credit/i.test(m.description)

// daftar model sesuai sumber: tiap akun punya daftar sendiri (ModelOption.source)
export const modelsFor = (models: ModelOption[], source?: SourceId) => {
  const own = new Set(models.map(m => m.source).filter(Boolean))
  own.add('merapi')
  return models.filter(m => (source !== undefined && own.has(source) ? m.source === source : !m.source))
}
