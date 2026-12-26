import type { ModelOption, PlanInfo, PlanWindow } from '../../shared/protocol.ts'
import { MERAPI_BASE, merapiKey } from './sources.ts'

// Kuota dan daftar model gateway Merapi. Keduanya dibaca dengan key milik Aan; isi key tidak pernah dicatat.

interface Quota { used_usd: number; limit_usd: number; remaining_usd: number; resets_at?: string }

const usd = (n: number) => `$${+n.toFixed(2)}`

function window(label: string, q: Quota | undefined): PlanWindow | null {
  if (!q) return null
  return {
    label: `${label} · ${usd(q.used_usd)} dari ${usd(q.limit_usd)} (sisa ${usd(q.remaining_usd)})`,
    utilization: q.limit_usd > 0 ? Math.min(100, (q.used_usd / q.limit_usd) * 100) : null,
    resetsAt: q.resets_at ? new Date(q.resets_at).toISOString() : null,
  }
}

export async function merapiPlan(): Promise<PlanInfo | null> {
  const key = merapiKey()
  if (!key) return null
  const r = await fetch(`${MERAPI_BASE}/usage`, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' }, signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw new Error(`Merapi /usage HTTP ${r.status}`)
  const j = (await r.json()) as { daily?: Quota; weekly?: Quota }
  const daily = window('Harian', j.daily)
  const weekly = window('Mingguan', j.weekly)
  if (!daily && !weekly) return null
  return { subscription: 'Merapi', session: daily, weekly: weekly ? [weekly] : [] }
}

// bukan model chat: gambar, embedding, dan peninjau kode
const SKIP = /image|embed|review/

export async function merapiModels(): Promise<ModelOption[]> {
  const r = await fetch(`${MERAPI_BASE}/v1/models`, { headers: { authorization: `Bearer ${merapiKey()}` }, signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw new Error(`Merapi /v1/models HTTP ${r.status}`)
  const ids = ((await r.json()) as { data?: { id: string }[] }).data?.map(m => m.id) ?? []
  return ids.filter(id => !SKIP.test(id)).sort().map((id): ModelOption => ({ value: id, displayName: id, description: '', supportsEffort: false }))
}
