import { spawn, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CLAUDE_BIN } from './config.ts'
import { deviceLogin as gptDeviceLogin, removeGptLogin } from './openai.ts'
import {
  HIDEABLE_IDS, RESERVED_IDS, accountDir, apiAccount, apiKey, defaultLabel, extraAccounts, hasLogin, nextId, prepareAccount, removeApiKey, removeMerapiKey,
  saveApiKey, saveExtraAccounts, saveMerapiKey, setHidden, sourceEnv,
} from './sources.ts'
import { NoListError, gatewayModels } from './modelregistry.ts'
import { markStale, rememberLast } from './modelstore.ts'
import { deviceLogin } from './xai.ts'
import type { LoginJob, SourceId } from '../../shared/protocol.ts'

// Mengatur sumber AI dari Pengaturan (pengganti `itsvibes auth ...` di terminal): login akun Claude, Grok, atau GPT, gateway api,
// key Merapi, ganti nama, dan hapus. Isi key dan token tidak pernah keluar dari server.

export class AccountError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

const ID_RE = /^[a-z0-9-]{2,20}$/
const LOGIN_TIMEOUT_MS = 10 * 60_000

interface Job extends LoginJob {
  child?: ChildProcess
  abort?: AbortController
  existing: boolean
  timer?: NodeJS.Timeout
}
const jobs = new Map<string, Job>()

const view = (j: Job): LoginJob => ({ id: j.id, account: j.account, type: j.type, label: j.label, status: j.status, url: j.url, userCode: j.userCode, error: j.error })

function finish(j: Job, error?: string) {
  clearTimeout(j.timer)
  j.child = undefined
  j.abort = undefined
  if (error) {
    j.status = 'error'
    j.error = error
  } else {
    j.status = 'done'
  }
  // hasil tetap bisa dibaca sebentar oleh klien yang sedang polling, lalu dibuang
  setTimeout(() => jobs.delete(j.id), 5 * 60_000).unref()
}

function register(j: Job) {
  markStale(j.account) // login ulang bisa memakai akun lain: daftar modelnya dibaca ulang
  // sumber bawaan tidak masuk accounts.json
  if (RESERVED_IDS.includes(j.account)) return setHidden(j.account, false)
  const list = extraAccounts()
  const entry = { id: j.account, label: j.label, type: j.type }
  saveExtraAccounts(j.existing ? list.map(a => (a.id === j.account ? entry : a)) : [...list, entry])
}

// Login Claude Code: `claude auth login` mencetak alamat otorisasi lalu menunggu kode yang ditempel di stdin
// (halaman platform.claude.com menampilkan kode itu setelah pengguna menyetujui).
function startClaude(j: Job) {
  prepareAccount(j.account)
  const child = spawn(CLAUDE_BIN, ['auth', 'login'], { env: { ...process.env, ...sourceEnv(j.account) }, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] })
  j.child = child
  let out = ''
  const onData = (d: Buffer) => {
    out += d.toString('utf8')
    const m = /https:\/\/\S+/.exec(out)
    if (m && !j.url) {
      j.url = m[0]
      j.status = 'waiting'
    }
  }
  child.stdout.on('data', onData)
  child.stderr.on('data', onData)
  child.stdin.on('error', () => undefined)
  child.on('error', e => finish(j, `Tidak bisa menjalankan claude: ${e.message}`))
  child.on('close', code => {
    if (j.status === 'done' || j.status === 'error') return
    if (code === 0 && hasLogin('claude', j.account)) {
      register(j)
      finish(j)
    } else {
      finish(j, j.status === 'checking' ? 'Kode ditolak atau sudah kedaluwarsa. Mulai login lagi.' : 'Login berhenti sebelum selesai.')
    }
  })
}

function startGrok(j: Job) {
  deviceLogin(j.account, (url, code) => {
    j.url = url
    j.userCode = code
    j.status = 'waiting'
  }).then(
    () => {
      // dibatalkan selagi menunggu: persetujuan yang datang belakangan tidak boleh menambahkan akun
      if (j.status === 'error') {
        if (!j.existing) fs.rmSync(path.join(accountDir(j.account), 'grok-auth.json'), { force: true })
        return
      }
      register(j)
      finish(j)
    },
    e => j.status !== 'error' && finish(j, (e as Error).message),
  )
}

// login ChatGPT dilakukan itsvibes sendiri (device code), tanpa Codex CLI; tokennya disimpan di folder akun (openai.ts)
function startGpt(j: Job) {
  j.abort = new AbortController()
  gptDeviceLogin(j.account, (url, code) => {
    j.url = url
    j.userCode = code
    j.status = 'waiting'
  }, j.abort.signal).then(
    () => {
      // dibatalkan selagi menunggu: persetujuan yang datang belakangan tidak boleh menambahkan akun
      if (j.status === 'error') {
        if (!j.existing) removeGptLogin(j.account)
        return
      }
      register(j)
      finish(j)
    },
    e => j.status !== 'error' && finish(j, (e as Error).message),
  )
}

export function startLogin(input: { type?: string; name?: string; label?: string }): LoginJob {
  const type = input.type
  if (type !== 'claude' && type !== 'grok' && type !== 'gpt') throw new AccountError('Jenis akun harus claude, grok, atau gpt')
  for (const j of jobs.values()) if (j.status === 'starting' || j.status === 'waiting' || j.status === 'checking') throw new AccountError('Masih ada login yang berjalan. Selesaikan atau batalkan dulu.', 409)
  const list = extraAccounts()
  const account = input.name?.trim() || nextId(type)
  if (!ID_RE.test(account)) throw new AccountError('Nama hanya huruf kecil, angka, dan tanda hubung (2 sampai 20 karakter)')
  // Produk boleh login ulang (akun Claude bawaan); personal memakai login mesin ini dan merapi bukan akun login
  if (RESERVED_IDS.includes(account) && account !== 'produk') throw new AccountError(`Nama ${account} dipakai sumber bawaan`)
  const existing = list.find(a => a.id === account)
  if (existing && existing.type !== type) throw new AccountError(`${account} sudah dipakai akun ${existing.type}`)
  if (account === 'produk' && type !== 'claude') throw new AccountError('Produk adalah akun Claude')
  const label = input.label?.trim().slice(0, 30) || existing?.label || defaultLabel(type, account)
  const j: Job = { id: crypto.randomUUID(), account, type, label, status: 'starting', existing: !!existing || account === 'produk' }
  jobs.set(j.id, j)
  j.timer = setTimeout(() => {
    j.child?.kill('SIGKILL')
    j.abort?.abort()
    if (j.status !== 'done' && j.status !== 'error') finish(j, 'Waktu login habis (10 menit).')
  }, LOGIN_TIMEOUT_MS)
  j.timer.unref()
  if (type === 'claude') startClaude(j)
  else if (type === 'grok') startGrok(j)
  else startGpt(j)
  return view(j)
}

const job = (id: string): Job => {
  const j = jobs.get(id)
  if (!j) throw new AccountError('Login itu tidak ditemukan atau sudah selesai', 404)
  return j
}

export const loginStatus = (id: string): LoginJob => view(job(id))

export function submitLoginCode(id: string, code: string): LoginJob {
  const j = job(id)
  if (j.type !== 'claude' || j.status !== 'waiting' || !j.child) throw new AccountError('Login ini tidak sedang menunggu kode', 409)
  const clean = code.trim()
  if (!/^[\w#.~-]{10,400}$/.test(clean)) throw new AccountError('Kode tidak valid. Salin seluruhnya dari halaman Claude.')
  j.status = 'checking'
  j.child.stdin?.write(clean + '\n')
  return view(j)
}

export function cancelLogin(id: string) {
  const j = jobs.get(id)
  if (!j) return
  j.child?.kill('SIGKILL')
  j.abort?.abort()
  if (j.status !== 'done' && j.status !== 'error') finish(j, 'Dibatalkan.')
}

// ---------- gateway api dan key Merapi ----------

function cleanUrl(raw: unknown): string {
  let u: URL
  try {
    u = new URL(String(raw ?? '').trim())
  } catch {
    throw new AccountError('Alamat API tidak valid (contoh: https://api.contoh.com)')
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new AccountError('Alamat API harus diawali http:// atau https://')
  return u.toString().replace(/\/+$/, '')
}

const cleanModel = (raw: unknown) => {
  const m = String(raw ?? '').trim()
  if (!m || m.length > 100 || /\s/.test(m)) throw new AccountError('Model wajib diisi, tanpa spasi')
  return m
}

const cleanKey = (raw: unknown) => {
  const k = String(raw ?? '').trim()
  if (!k || k.length > 2000 || /\s/.test(k)) throw new AccountError('Key tidak valid (kosong atau berisi spasi)')
  return k
}

// daftar model sebuah gateway untuk form API; kosong = gateway tidak menyediakan daftar, nama model diketik sendiri
export async function probeApi(input: { id?: string; baseUrl?: string; key?: string }): Promise<{ models: string[] }> {
  const key = input.key?.trim() || (input.id && apiAccount(input.id) ? apiKey(input.id) : '')
  try {
    return { models: (await gatewayModels(cleanUrl(input.baseUrl), cleanKey(key))).map(m => m.value) }
  } catch (e) {
    if (e instanceof NoListError) return { models: [] }
    throw e instanceof AccountError ? e : new AccountError(`Gateway tidak bisa dibaca: ${(e as Error).message}`)
  }
}

export function addApi(input: { name?: string; label?: string; baseUrl?: string; model?: string; key?: string }): SourceId {
  const list = extraAccounts()
  const id = input.name?.trim() || nextId('api')
  if (!ID_RE.test(id)) throw new AccountError('Nama hanya huruf kecil, angka, dan tanda hubung (2 sampai 20 karakter)')
  if (RESERVED_IDS.includes(id) || list.some(a => a.id === id)) throw new AccountError(`Nama ${id} sudah dipakai`)
  const baseUrl = cleanUrl(input.baseUrl)
  const model = cleanModel(input.model)
  const key = cleanKey(input.key)
  saveApiKey(id, key)
  saveExtraAccounts([...list, { id, label: input.label?.trim().slice(0, 30) || defaultLabel('api', id), type: 'api', baseUrl, model }])
  rememberLast(id, model)
  return id
}

// Ubah akun tambahan atau key Merapi. Kolom yang tidak dikirim tidak berubah; key kosong berarti tidak diganti.
export function updateAccount(id: string, input: { label?: string; baseUrl?: string; model?: string; key?: string }) {
  if (id === 'merapi') {
    if (input.key) saveMerapiKey(cleanKey(input.key))
    markStale(id)
    return
  }
  const list = extraAccounts()
  const a = list.find(x => x.id === id)
  if (!a) throw new AccountError('Akun tidak ditemukan (sumber bawaan tidak bisa diubah)', 404)
  const next = { ...a }
  if (input.label !== undefined) {
    const label = input.label.trim().slice(0, 30)
    if (!label) throw new AccountError('Nama tampilan tidak boleh kosong')
    next.label = label
  }
  if (a.type === 'api') {
    if (input.baseUrl !== undefined) next.baseUrl = cleanUrl(input.baseUrl)
    if (input.model !== undefined) next.model = cleanModel(input.model)
    if (input.key) saveApiKey(id, cleanKey(input.key))
    markStale(id)
    if (next.model) rememberLast(id, next.model)
  }
  saveExtraAccounts(list.map(x => (x.id === id ? next : x)))
}

// Hapus akun: keluar dari daftar dan kredensialnya dibuang. Folder akun dibiarkan (isinya tautan ke riwayat ~/.claude).
export function removeAccount(id: string) {
  if (id === 'merapi') return removeMerapiKey()
  if (HIDEABLE_IDS.includes(id)) {
    // login Personal milik Claude Code di terminal Bima, jadi hanya dikeluarkan dari daftar itsvibes
    if (id !== 'personal') fs.rmSync(path.join(accountDir(id), '.credentials.json'), { force: true })
    return setHidden(id, true)
  }
  const list = extraAccounts()
  const a = list.find(x => x.id === id)
  if (!a) throw new AccountError('Akun tidak ditemukan', 404)
  if (a.type === 'api') removeApiKey(id)
  else if (a.type === 'gpt') {
    for (const j of jobs.values()) if (j.type === 'gpt' && j.account === id) cancelLogin(j.id)
    removeGptLogin(id)
  } else for (const f of ['.credentials.json', 'grok-auth.json']) fs.rmSync(path.join(accountDir(id), f), { force: true })
  saveExtraAccounts(list.filter(x => x.id !== id))
}

// tampilkan lagi sumber bawaan yang pernah dihapus
export function restoreAccount(id: string) {
  if (!HIDEABLE_IDS.includes(id)) throw new AccountError('Akun tidak ditemukan', 404)
  setHidden(id, false)
}
