import { peekAccessToken } from './gateway.ts'
import { merapiModels } from './merapi.ts'
import { type CatalogModel, claudeModels, fetchApiModels } from './modellist.ts'
import { forgetSources, listAge, modelsOf, setModels, setRejectHandler } from './modelstore.ts'
import { gptModels } from './openai.ts'
import { apiAccount, apiKey, sourceList, sourceReady, sourceType } from './sources.ts'
import { xaiModels } from './xai.ts'
import type { ModelOption, SourceId } from '../../shared/protocol.ts'

// Satu mekanisme untuk semua sumber: daftar model dibaca langsung dari provider tiap akun. Disegarkan saat akun berubah, saat pemilih
// model dibuka (kalau sudah lebih tua dari FRESH_MS), saat provider menolak sebuah model, dan tiap jam sebagai cadangan. Membaca daftar
// tidak memakai kuota. Gagal dibaca = daftar terakhir yang berhasil tetap dipakai.

export const FRESH_MS = 10 * 60_000
const EVERY_MS = 3600_000
const RETRY_MS = 60_000 // jeda setelah gagal, supaya provider yang mati tidak dipanggil terus

export class NoListError extends Error {}

// GET {alamat}/v1/models: bentuk Anthropic dan OpenAI sama-sama {data: [{id}]}. NoListError = gateway hidup tetapi tidak punya daftar.
export async function gatewayModels(baseUrl: string, key: string): Promise<ModelOption[]> {
  const r = await fetch(`${baseUrl}/v1/models?limit=1000`, {
    headers: { authorization: `Bearer ${key}`, 'x-api-key': key, 'anthropic-version': '2023-06-01', accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  })
  if ([404, 405, 501].includes(r.status)) throw new NoListError('Gateway tidak menyediakan daftar model')
  if (!r.ok) throw new Error(`Daftar model: HTTP ${r.status}`)
  const j = (await r.json().catch(() => null)) as { data?: { id?: unknown; display_name?: unknown }[] } | null
  const list = (Array.isArray(j?.data) ? j.data : []).filter(m => typeof m?.id === 'string' && m.id)
  if (!list.length) throw new NoListError('Gateway tidak menyediakan daftar model')
  return list.map(m => ({ value: String(m.id), displayName: String(m.display_name || m.id), description: '', supportsEffort: false }))
}

export const typedModel = (model: string): ModelOption => ({
  value: model, displayName: model, description: 'Diketik manual, tidak terverifikasi: gateway tidak menyediakan daftar model', supportsEffort: false,
})

export class ModelRegistry {
  private inflight = new Map<SourceId, Promise<void>>()
  private failedAt = new Map<SourceId, number>()
  private errors = new Map<SourceId, string>()
  private catalog: () => CatalogModel[]
  private changed: () => void

  constructor(catalog: () => CatalogModel[], changed: () => void, rejected: (id: SourceId, model: string) => void) {
    this.catalog = catalog
    this.changed = changed
    setRejectHandler((id, model) => {
      rejected(id, model)
      this.changed()
      void this.refresh(id, RETRY_MS)
    })
  }

  private async read(id: SourceId): Promise<ModelOption[]> {
    const type = sourceType(id)
    if (type === 'grok') return xaiModels(id)
    if (type === 'gpt') return gptModels(id)
    if (type === 'merapi') return merapiModels()
    if (type === 'api') {
      const a = apiAccount(id)
      try {
        return await gatewayModels(a?.baseUrl ?? '', apiKey(id))
      } catch (e) {
        if (e instanceof NoListError && a?.model) return [typedModel(a.model)]
        throw e
      }
    }
    const token = peekAccessToken(id)
    if (!token) throw new Error('Token login akun ini belum tersedia')
    return claudeModels(await fetchApiModels(token), this.catalog())
  }

  // baca ulang satu sumber kalau daftarnya lebih tua dari maxAge; panggilan bersamaan digabung
  refresh(id: SourceId, maxAge = 0): Promise<void> {
    const busy = this.inflight.get(id)
    if (busy) return busy
    if (!sourceReady(id) || listAge(id) < maxAge) return Promise.resolve()
    if (maxAge && Date.now() - (this.failedAt.get(id) ?? 0) < RETRY_MS) return Promise.resolve()
    const p = this.read(id)
      .then(
        list => {
          if (!list.length) throw new Error('Provider mengirim daftar kosong')
          const had = this.errors.delete(id)
          this.failedAt.delete(id)
          const before = new Set(modelsOf(id).map(m => m.value))
          if (setModels(id, list.map(m => ({ ...m, source: id }))) || had) {
            const added = list.filter(m => !before.has(m.value)).map(m => m.value)
            console.log(`[models] ${id}: ${list.length} model${before.size && added.length ? `, baru: ${added.join(', ')}` : ''}`)
            this.changed()
          }
        },
      )
      .catch((e: unknown) => {
        const message = e instanceof Error ? e.message : String(e)
        this.failedAt.set(id, Date.now())
        if (this.errors.get(id) === message) return
        this.errors.set(id, message)
        console.log(`[models] ${id}: gagal membaca daftar model (${message})`)
        this.changed()
      })
      .finally(() => this.inflight.delete(id))
    this.inflight.set(id, p)
    return p
  }

  refreshAll(maxAge = 0): Promise<unknown> {
    return Promise.all(sourceList().map(s => this.refresh(s.id, maxAge)))
  }

  error(id: SourceId) {
    return this.errors.get(id)
  }

  prune() {
    forgetSources(sourceList().map(s => s.id))
  }

  start() {
    void this.refreshAll(RETRY_MS)
    setInterval(() => void this.refreshAll(RETRY_MS), EVERY_MS).unref()
  }
}
