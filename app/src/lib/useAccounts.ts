import { useEffect, useRef, useState } from 'react'
import type { LoginJob, SourceInfo } from '../../../shared/protocol'
import { useClient } from './client'

// Bagian "Akun AI" di Pengaturan, dipakai web dan HP: login akun (Claude, Grok, GPT), gateway API, ganti key, ganti nama, dan hapus.
// Tampilannya di web/AccountsSection.tsx dan components/AccountsSection.tsx.

export const TYPE_NAME: Record<SourceInfo['type'], string> = { claude: 'Claude', grok: 'Grok', gpt: 'GPT', merapi: 'Gateway', api: 'API' }

export type LoginType = LoginJob['type']
export type AccountForm =
  // list: model yang dibaca dari gateway; undefined = belum dibaca, kosong = gateway tidak punya daftar
  | { kind: 'api'; id?: string; label: string; baseUrl: string; model: string; key: string; list?: string[] }
  | { kind: 'key'; id: string; key: string }
  | { kind: 'rename'; id: string; label: string }

export const isLoginType = (t: SourceInfo['type']): t is LoginType => t === 'claude' || t === 'grok' || t === 'gpt'
// Personal memakai login mesin Bima, jadi hanya Produk dan akun tambahan yang bisa login dari sini
export const canLogin = (s: SourceInfo) => (s.type === 'claude' ? s.id === 'produk' || !s.builtin : isLoginType(s.type))
export const canRemove = (s: SourceInfo) => s.id !== 'merapi' || !!s.hasKey
export const stateText = (s: SourceInfo) => (s.ready ? 'Siap' : isLoginType(s.type) ? 'Belum login' : 'Belum lengkap')
export const loginTitle = (t: LoginType) => (t === 'claude' ? 'Login Claude' : t === 'gpt' ? 'Login ChatGPT' : 'Login Grok')
export const formTitle = (f: AccountForm) => (f.kind === 'api' ? (f.id ? 'Ubah API' : 'API baru') : f.kind === 'key' ? 'Key Merapi' : 'Ganti nama')
export const canReadModels = (f: Extract<AccountForm, { kind: 'api' }>) => !!f.baseUrl.trim() && (!!f.id || !!f.key.trim())
export const formReady = (f: AccountForm) =>
  f.kind === 'api' ? !!f.label.trim() && !!f.model.trim() && canReadModels(f) : f.kind === 'key' ? !!f.key.trim() : !!f.label.trim()

export function useAccounts() {
  const c = useClient()
  const [job, setJob] = useState<LoginJob | null>(null)
  const [code, setCode] = useState('')
  const [form, setForm] = useState<AccountForm | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('') // galat terakhir; HP menampilkannya di dalam lembar karena toast tertutup lembar
  const jobId = useRef<string | null>(null)

  const active = !!job && ['starting', 'waiting', 'checking'].includes(job.status)
  useEffect(() => {
    jobId.current = job?.id ?? null
    if (!job || !active) return
    const t = setInterval(() => {
      c.accountLoginStatus(job.id).then(
        j => {
          if (jobId.current !== j.id) return
          setJob(j)
          if (j.status === 'done') c.showToast(`${j.label} siap dipakai`)
        },
        () => undefined,
      )
    }, 1500)
    return () => clearInterval(t)
  }, [c, job, active])

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      if (ok) c.showToast(ok)
      return true
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e)
      setError(text)
      c.showToast(text)
      return false
    } finally {
      setBusy(false)
    }
  }

  return {
    job, active, code, setCode, form, setForm, busy, error,
    clearError: () => setError(''),
    sources: c.settings?.sources ?? [],
    hidden: c.settings?.hidden ?? [],
    login: (type: LoginType, name?: string) => {
      setForm(null)
      setCode('')
      return run(async () => setJob(await c.accountLogin(type, { name })))
    },
    sendCode: () => run(async () => job && setJob(await c.accountLoginCode(job.id, code))),
    // menutup hasil login, atau membatalkannya kalau masih berjalan
    closeJob: () => {
      if (job && active) void c.accountLoginCancel(job.id).catch(() => undefined)
      setJob(null)
      setCode('')
    },
    readModels: (f: Extract<AccountForm, { kind: 'api' }>) =>
      run(async () => {
        const list = await c.accountApiModels({ id: f.id, baseUrl: f.baseUrl, key: f.key })
        setForm({ ...f, list, model: !list.length || list.includes(f.model) ? f.model : list[0] })
      }),
    submit: async () => {
      if (!form) return false
      const ok = await run(async () => {
        if (form.kind === 'key') await c.accountUpdate(form.id, { key: form.key })
        else if (form.kind === 'rename') await c.accountUpdate(form.id, { label: form.label })
        else if (form.id) await c.accountUpdate(form.id, { label: form.label, baseUrl: form.baseUrl, model: form.model, ...(form.key ? { key: form.key } : {}) })
        else await c.accountAddApi({ label: form.label, baseUrl: form.baseUrl, model: form.model, key: form.key })
      }, 'Tersimpan')
      if (ok) setForm(null)
      return ok
    },
    remove: (id: string) => run(() => c.accountRemove(id), 'Dihapus'),
    restore: (id: string) => run(() => c.accountRestore(id), 'Dikembalikan'),
  }
}
