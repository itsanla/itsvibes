import { useSyncExternalStore } from 'react'
import { AppState, PermissionsAndroid, Platform } from 'react-native'
import Notifier from './notifier'
import { storage } from './storage'
import type {
  AgentInfo, AiSettings, Answer, ChatItem, ClientMessage, ContextInfo, EffortLevel, HistoryPage, ImageAttachment, ModelOption, PendingRequest,
  PermissionMode, PlanInfo, ServerMessage, SessionStatus, SessionSummary, ShellTask, SourceId, SearchResult, PromptList, PromptPush, FolderShortcut, CredGroup, CredImport, CredReveal, CredTotpFeed, CredSync, DriveFolder, GoogleStatus, LoginJob, TermSession, TreeListing, TreeSearch } from '../../../shared/protocol'

const SEND_LOST = 'Bima tidak menjawab dalam 15 detik, jaringan kemungkinan tidak stabil. Pesan belum pasti terkirim.'

// Satu koneksi WebSocket ke itsvibes-server untuk seluruh aplikasi. Layar membaca state lewat useClient().

export interface Chat {
  items: ChatItem[]
  before: number | null
  loading: boolean
  loaded: boolean
  streaming: string
  queued: ChatItem[] // event yang datang saat riwayat sedang dimuat
}

export interface RunState {
  status: SessionStatus; mode?: PermissionMode; pending: PendingRequest[]; model?: string; effort?: EffortLevel
  source?: SourceId; shells: ShellTask[]; agents: AgentInfo[]; compactingSince?: number; turnSince?: number
}
export interface Usage { context: ContextInfo | null; plan: PlanInfo | null; at: number }
export type Conn = 'none' | 'connecting' | 'online' | 'offline' | 'unauthorized'

// di web, aplikasi dilayani server itsvibes sendiri, jadi alamatnya sama dengan halaman yang dibuka
export const DEFAULT_URL =
  Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : 'https://itsvibes.anla.my.id'
const KEY = 'itsvibes.config'

const newChat = (): Chat => ({ items: [], before: null, loading: false, loaded: false, streaming: '', queued: [] })

class Client {
  url = DEFAULT_URL
  token = ''
  ready = false
  conn: Conn = 'none'
  sessions: SessionSummary[] = []
  sessionsLoading = false
  private lastRefresh = 0
  showAutomated = false
  runs = new Map<string, RunState>()
  chats = new Map<string, Chat>()
  models: ModelOption[] = []
  modelStatus: Record<SourceId, { at: number | null; error?: string }> = {}
  restarting = false // server diminta restart, menunggu tersambung lagi
  usage = new Map<string, Usage>() // kunci '' = kuota paket tanpa sesi
  usageLoading = false
  planBy = new Map<SourceId, { plan: PlanInfo | null; at: number }>() // kuota per sumber
  settings: AiSettings | null = null
  terminalEnabled = false // terminal di drawer, dinyalakan di Pengaturan (bawaan mati di server)
  terms: TermSession[] | null = null // sesi tab Terminal (null = belum dimuat)
  termsErr = ''
  tokens = new Map<string, number>() // token konteks per sesi, diperbarui selama Claude menjawab
  toast: string | null = null

  private ws: WebSocket | null = null
  private retry = 1000
  private timer: ReturnType<typeof setTimeout> | null = null
  private version = 0
  private listeners = new Set<() => void>()
  private credListeners = new Set<() => void>()
  private waiters = new Map<string, { resolve: (id: string) => void; reject: (e: Error) => void }>()
  private acks = new Map<string, () => void>()
  private open = new Set<string>()
  private agentChats = new Map<string, ChatItem[]>() // isi percakapan sub-agent, kunci sessionId/agentId
  private agentLists = new Map<string, AgentInfo[]>() // daftar sub-agent dari disk, untuk sesi yang tidak sedang berjalan
  private focusId: string | null = null
  private toastTimer: ReturnType<typeof setTimeout> | null = null

  // server memberi tahu daftar kredensial berubah (diubah agen lewat CLI)
  onCredsChanged = (fn: () => void) => {
    this.credListeners.add(fn)
    return () => {
      this.credListeners.delete(fn)
    }
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  getVersion = () => this.version

  private changed() {
    this.version++
    for (const l of this.listeners) l()
  }

  get paired() {
    return !!this.token
  }

  private initP: Promise<void> | null = null

  // Aman dipanggil berulang dan dari mana saja: layar yang terpasang lebih dulu dari RootLayout (misalnya saat
  // halaman sesi dibuka langsung lewat tautan atau notifikasi) menunggu token terbaca dulu sebelum memanggil API.
  init(): Promise<void> {
    return (this.initP ??= this.doInit())
  }

  private async doInit() {
    try {
      const raw = await storage.get(KEY)
      if (raw) Object.assign(this, JSON.parse(raw) as { url: string; token: string })
    } catch {
      // penyimpanan aman kosong atau rusak: anggap belum dipasangkan
    }
    // web yang dibuka aplikasi Android di WebView (layar browser): token ikut lewat fragmen #token=, tidak pernah dikirim ke server
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const handed = new URLSearchParams(window.location.hash.slice(1)).get('token')
      if (handed) {
        this.url = DEFAULT_URL
        this.token = handed
        await storage.set(KEY, JSON.stringify({ url: this.url, token: handed })).catch(() => undefined)
        window.history.replaceState(null, '', window.location.pathname + window.location.search)
      }
    }
    this.ready = true
    this.changed()
    AppState.addEventListener('change', s => {
      const active = s === 'active'
      this.sendFocus()
      if (active && this.paired) {
        if (this.conn !== 'online' && this.conn !== 'connecting') this.connect()
        void this.refreshSessions()
      }
    })
    if (this.paired) {
      this.connect()
      // hanya dinyalakan lagi kalau memang aktif; kalau Aan mematikannya lewat tombol Notif, tetap mati
      if (Notifier?.status().enabled) void this.startNotifier()
      void this.refreshSessions()
      void this.loadTerminal()
    }
  }

  async pair(url: string, code: string, name: string) {
    const base = url.trim().replace(/\/+$/, '')
    const res = await fetch(`${base}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: code.trim(), name }),
    })
    const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string }
    if (!res.ok || !data.token) throw new Error(data.error ?? `Gagal (HTTP ${res.status})`)
    this.url = base
    this.token = data.token
    await storage.set(KEY, JSON.stringify({ url: base, token: data.token }))
    this.connect()
    await this.startNotifier()
    await this.refreshSessions()
  }

  async logout() {
    Notifier?.stop()
    const ws = this.ws
    this.ws = null
    ws?.close()
    if (this.timer) clearTimeout(this.timer)
    this.token = ''
    this.sessions = []
    this.chats.clear()
    this.runs.clear()
    this.open.clear()
    this.conn = 'none'
    await storage.remove(KEY)
    this.changed()
  }

  // mode siaga: service native yang menjaga koneksi untuk notifikasi walau aplikasi ditutup
  async startNotifier() {
    if (!Notifier || !this.paired) return
    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as never).catch(() => undefined)
    }
    try {
      Notifier.start(this.url, this.token)
    } catch (e) {
      this.showToast(`Mode siaga gagal: ${String(e)}`)
    }
  }

  // tombol notifikasi di layar utama = menyalakan/mematikan mode siaga
  get notifierOn() {
    return !!Notifier?.status().enabled
  }

  async setNotifier(on: boolean) {
    if (on) await this.startNotifier()
    else Notifier?.stop()
    this.changed()
  }

  showToast(text: string) {
    this.toast = text
    if (this.toastTimer) clearTimeout(this.toastTimer)
    this.toastTimer = setTimeout(() => {
      this.toast = null
      this.changed()
    }, 4000)
    this.changed()
  }

  // error membawa status HTTP, supaya pemanggil bisa membedakan 404 (server lama yang belum punya endpoint) dari error lain
  private async api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    await this.init()
    if (!this.token) throw new Error('Belum dipasangkan dengan Bima')
    const headers: Record<string, string> = { authorization: `Bearer ${this.token}` }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await fetch(this.url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    if (res.status === 401) {
      this.conn = 'unauthorized'
      this.changed()
      throw new Error('Token tidak berlaku lagi, pasangkan ulang perangkat ini')
    }
    if (!res.ok) throw Object.assign(new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`), { status: res.status })
    return (await res.json()) as T
  }

  // unggah berkas dokumen ke Bima; mengembalikan path di server untuk disebut ke Claude
  async uploadFile(body: Blob, name: string): Promise<{ path: string; name: string; size: number }> {
    await this.init()
    if (!this.token) throw new Error('Belum dipasangkan dengan Bima')
    const res = await fetch(`${this.url}/api/upload?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.token}` },
      body,
    })
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`)
    return (await res.json()) as { path: string; name: string; size: number }
  }

  // unduh berkas atau folder dari Bima: tautannya dibuka browser (langsung ke disk) dengan tiket, bukan token.
  // Banyak item atau folder menjadi satu ZIP; all = ikutkan yang disembunyikan di mode Folder
  async download(paths: string[], all: boolean): Promise<{ url: string; name: string; skipped: number }> {
    try {
      const r = await this.api<{ id: string; name: string; skipped: number }>('/api/download', 'POST', { paths, all })
      return { url: `${this.url}/api/download/${r.id}`, name: r.name, skipped: r.skipped }
    } catch (e) {
      // web langsung baru begitu dibangun, server baru setelah direstart
      if ((e as { status?: number }).status === 404 && (e as Error).message === 'Tidak ada') throw new Error('Server belum diperbarui: tekan Restart server di kiri bawah')
      throw e
    }
  }

  // gambar/PDF dari Bima sebagai blob (token lewat header, bukan URL)
  async fetchFile(path: string, cwd?: string): Promise<{ url: string; type: string; name: string }> {
    await this.init()
    if (!this.token) throw new Error('Belum dipasangkan dengan Bima')
    const q = new URLSearchParams({ path })
    if (cwd) q.set('cwd', cwd)
    const res = await fetch(`${this.url}/api/file?${q}`, { headers: { authorization: `Bearer ${this.token}` } })
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`)
    const blob = await res.blob()
    const name = decodeURIComponent(res.headers.get('x-file-name') ?? path.split('/').pop() ?? 'berkas')
    return { url: URL.createObjectURL(blob), type: blob.type, name }
  }


  // penampil pdf/docx/pptx/xlsx (/viewer.html di Bima); token lewat fragmen #, jadi tidak terkirim ke server atau tercatat di log proxy.
  // full: tampilan layar penuh dengan bilah zoom
  viewerUrl(path: string, cwd?: string, full = false): string {
    const q = new URLSearchParams({ path, token: this.token })
    if (cwd) q.set('cwd', cwd)
    if (full) q.set('full', '1')
    return `${this.url}/viewer.html#${q}`
  }

  // versi native (tanpa URL.createObjectURL): gambar jadi data URI
  async fetchFileData(path: string, cwd?: string): Promise<{ uri: string; name: string }> {
    await this.init()
    if (!this.token) throw new Error('Belum dipasangkan dengan Bima')
    const q = new URLSearchParams({ path })
    if (cwd) q.set('cwd', cwd)
    const res = await fetch(`${this.url}/api/file?${q}`, { headers: { authorization: `Bearer ${this.token}` } })
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`)
    const blob = await res.blob()
    const uri = await new Promise<string>((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result))
      r.onerror = () => reject(new Error('Gagal membaca gambar'))
      r.readAsDataURL(blob)
    })
    return { uri, name: decodeURIComponent(res.headers.get('x-file-name') ?? path.split('/').pop() ?? 'berkas') }
  }

  // gambar yang pernah diunggah ke satu pesan, diambil dari riwayat di Bima
  private imageCache = new Map<string, Promise<string[]>>()
  userImages(sessionId: string, uuid: string): Promise<string[]> {
    const key = sessionId + uuid
    let p = this.imageCache.get(key)
    if (!p) {
      p = (async () => {
        for (let i = 0; i < 4; i++) {
          const r = await this.api<{ mediaType: string; data: string }[]>(`/api/sessions/${sessionId}/images?uuid=${encodeURIComponent(uuid)}`)
          if (r.length) return r.map(x => `data:${x.mediaType};base64,${x.data}`)
          await new Promise(res => setTimeout(res, 1500)) // pesan baru: JSONL mungkin belum tertulis
        }
        return []
      })()
      p.catch(() => this.imageCache.delete(key))
      this.imageCache.set(key, p)
    }
    return p
  }

  async refreshSessions() {
    if (!this.paired) return
    this.sessionsLoading = true
    this.lastRefresh = Date.now()
    this.changed()
    try {
      this.sessions = await this.api<SessionSummary[]>(`/api/sessions${this.showAutomated ? '?automated=1' : ''}`)
    } catch (e) {
      this.showToast(e instanceof Error ? e.message : String(e))
    } finally {
      this.sessionsLoading = false
      this.changed()
    }
  }

  setShowAutomated(v: boolean) {
    this.showAutomated = v
    void this.refreshSessions()
  }

  cwds() {
    return this.api<string[]>('/api/cwds')
  }

  // ---------- mode Folder (sidebar web): pintasan tersimpan di Bima, pohon dimuat satu folder per permintaan ----------

  folders() {
    return this.api<FolderShortcut[]>('/api/folders')
  }
  addFolder(path: string, label?: string) {
    return this.api<FolderShortcut[]>('/api/folders', 'POST', { path, label })
  }
  renameFolder(id: string, label: string) {
    return this.api<FolderShortcut[]>(`/api/folders/${id}`, 'PATCH', { label })
  }
  // code: pintasan dibuka sebagai kode, bukan folder biasa
  formatFolder(id: string, code: boolean) {
    return this.api<FolderShortcut[]>(`/api/folders/${id}`, 'PATCH', { code })
  }
  orderFolders(ids: string[]) {
    return this.api<FolderShortcut[]>('/api/folders/order', 'PUT', { ids })
  }
  removeFolder(id: string) {
    return this.api<FolderShortcut[]>(`/api/folders/${id}`, 'DELETE')
  }
  // cadangan prompt di Bima (terkirim, versi lama, dan draf semua sesi)
  prompts(q = '', sentOnly = false) {
    return this.api<PromptList>(`/api/prompts?q=${encodeURIComponent(q)}${sentOnly ? '&sent=1' : ''}`)
  }
  pushPrompts(p: PromptPush) {
    return this.api<{ ok: true }>('/api/prompts', 'POST', p)
  }
  deletePrompt(text: string) {
    return this.api<{ ok: true }>('/api/prompts', 'DELETE', { text })
  }
  // sesi dan folder terakhir dibuka di perangkat ini, disimpan di Bima (device: web atau mobile)
  getLast(device: 'web' | 'mobile') {
    return this.api<{ chat?: string; folder?: string }>(`/api/last?device=${device}`)
  }
  setLast(device: 'web' | 'mobile', last: { chat?: string; folder?: string }) {
    return this.api<{ chat?: string; folder?: string }>('/api/last', 'PUT', { device, ...last })
  }
  // path project yang dihubungkan ke sesi (tombol Project di kolom ketik)
  projects() {
    return this.api<Record<string, string>>('/api/projects')
  }
  setProject(session: string, path: string | null) {
    return this.api<Record<string, string>>('/api/projects', 'PUT', { session, path })
  }
  // halaman Cred: daftar grup dan variabelnya; nilai hanya dikirim saat disimpan, tidak pernah dibaca balik
  creds() {
    return this.api<CredGroup[]>('/api/creds')
  }
  // sidebar Cred: pindah banyak grup ke jenis lain (tanpa password) dan hapus banyak grup/folder (dengan password halaman)
  moveCreds(groups: string[], type: string) {
    return this.api<CredGroup[]>('/api/cred-bulk/move', 'POST', { groups, type })
  }
  deleteCreds(groups: string[], password: string) {
    return this.api<CredGroup[]>('/api/cred-bulk/delete', 'POST', { groups, password })
  }
  // impor satu berkas JSON jadi satu folder: periksa dulu (nama grup dan variabel saja), lalu simpan
  checkCredImport(json: string) {
    return this.api<CredImport>('/api/cred-bulk/import', 'POST', { json, check: true })
  }
  importCreds(json: string, type: string) {
    return this.api<CredGroup[]>('/api/cred-bulk/import', 'POST', { json, type })
  }
  // kode TOTP berjalan untuk grup berjenis TOTP (dihitung di server; seed tidak ikut)
  credTotp() {
    return this.api<CredTotpFeed>('/api/cred-totp')
  }
  saveCred(name: string, fields: { key: string; value?: string }[], type?: string) {
    return this.api<CredGroup[]>(`/api/creds/${encodeURIComponent(name)}`, 'PUT', { fields, type })
  }
  deleteCred(name: string) {
    return this.api<CredGroup[]>(`/api/creds/${encodeURIComponent(name)}`, 'DELETE')
  }
  // tombol Tampilkan: status password halaman Cred, membuatnya (sekali), dan membuka nilai tersimpan
  credLock() {
    return this.api<{ set: boolean }>('/api/cred-lock')
  }
  setCredLock(password: string) {
    return this.api<{ set: boolean }>('/api/cred-lock', 'POST', { password })
  }
  revealCreds(password: string) {
    return this.api<CredReveal[]>('/api/cred-reveal', 'POST', { password })
  }
  // setup OAuth2 Google: status, unggah berkas client, alamat login, dan tukar kode (nilai rahasia tidak pernah dikirim balik)
  googleStatus() {
    return this.api<GoogleStatus>('/api/google')
  }
  googleClient(json: string) {
    return this.api<GoogleStatus>('/api/google/client', 'POST', { json })
  }
  googleAuthUrl() {
    return this.api<{ url: string; redirect: string }>('/api/google/auth-url', 'POST', {})
  }
  googleExchange(pasted: string) {
    return this.api<GoogleStatus>('/api/google/exchange', 'POST', { pasted })
  }
  // Settings tab Cred: sinkronisasi spreadsheet kredensial (folder Drive tujuan, status, sinkron sekarang)
  credSync() {
    return this.api<CredSync>('/api/cred-sync')
  }
  driveFolders(parent: string) {
    return this.api<DriveFolder[]>(`/api/cred-sync/folders?parent=${encodeURIComponent(parent)}`)
  }
  setSyncFolder(folderId: string, folderPath: string) {
    return this.api<CredSync>('/api/cred-sync/folder', 'POST', { folderId, folderPath })
  }
  runCredSync() {
    return this.api<CredSync>('/api/cred-sync/run', 'POST', {})
  }
  // terminal: status nyala/mati di server (server lama tanpa endpoint = mati)
  async loadTerminal() {
    try {
      this.terminalEnabled = (await this.api<{ enabled: boolean }>('/api/terminal')).enabled
    } catch {
      this.terminalEnabled = false
    }
    this.changed()
  }
  async setTerminal(enabled: boolean) {
    this.terminalEnabled = (await this.api<{ enabled: boolean }>('/api/terminal', 'POST', { enabled })).enabled
    this.changed()
  }
  // sesi tab Terminal: tersimpan di server, sama di web dan HP; tiap sesi mengingat folder terakhir shell-nya
  private setTerms(r: { enabled: boolean; list: TermSession[] }) {
    this.terminalEnabled = r.enabled
    this.terms = r.list
    this.termsErr = ''
    this.changed()
    return r.list
  }
  async loadTerms() {
    try {
      return this.setTerms(await this.api<{ enabled: boolean; list: TermSession[] }>('/api/terminals'))
    } catch (e) {
      // server lama (belum di-restart) belum punya /api/terminals
      this.termsErr = (e as { status?: number }).status === 404 ? 'Server Bima belum mengenal tab Terminal. Jalankan systemctl --user restart itsvibes di Bima.' : e instanceof Error ? e.message : String(e)
      this.changed()
      return null
    }
  }
  async newTerm(cwd?: string, name?: string) {
    const before = new Set((this.terms ?? []).map(t => t.id))
    const list = this.setTerms(await this.api<{ enabled: boolean; list: TermSession[] }>('/api/terminals', 'POST', { cwd, name }))
    return list.find(t => !before.has(t.id)) ?? list[0]
  }
  async renameTerm(id: string, name: string) {
    return this.setTerms(await this.api<{ enabled: boolean; list: TermSession[] }>(`/api/terminals/${encodeURIComponent(id)}`, 'PATCH', { name }))
  }
  async deleteTerm(id: string) {
    return this.setTerms(await this.api<{ enabled: boolean; list: TermSession[] }>(`/api/terminals/${encodeURIComponent(id)}`, 'DELETE'))
  }
  // halaman terminal (/terminal.html di Bima); token lewat fragmen #. keys: baris tombol Esc/Ctrl/Tab/panah untuk HP
  terminalUrl(id: string, cwd: string, keys = false): string {
    const q = new URLSearchParams({ token: this.token, id, cwd })
    if (keys) q.set('keys', '1')
    return `${this.url}/terminal.html#${q}`
  }
  // layar browser bersama (halaman web /browser) untuk WebView aplikasi Android; token lewat fragmen #
  browserUrl(sessionId?: string): string {
    return `${this.url}/browser${sessionId ? `?s=${encodeURIComponent(sessionId)}` : ''}#${new URLSearchParams({ token: this.token })}`
  }
  // editor berkas teks (/editor.html di Bima)
  editorUrl(path: string, keys = false): string {
    const q = new URLSearchParams({ token: this.token, path })
    if (keys) q.set('keys', '1')
    return `${this.url}/editor.html#${q}`
  }
  // isi berkas teks untuk tampilan kode (maks 2 MB dari server); berkas biner ditolak server dengan status 415
  async readText(path: string): Promise<{ text: string; truncated: boolean }> {
    await this.init()
    if (!this.token) throw new Error('Belum dipasangkan dengan Bima')
    const res = await fetch(`${this.url}/api/text?${new URLSearchParams({ path })}`, { headers: { authorization: `Bearer ${this.token}` } })
    if (!res.ok) throw Object.assign(new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`), { status: res.status })
    return { text: await res.text(), truncated: res.headers.get('x-truncated') === '1' }
  }
  // pencarian berkas di dalam folder beserta anak-anaknya
  searchTree(path: string, q: string, all: boolean) {
    return this.api<TreeSearch>(`/api/tree/search?path=${encodeURIComponent(path)}&q=${encodeURIComponent(q)}&dirs=1${all ? '&all=1' : ''}`)
  }
  // fresh: tombol muat ulang, status git dibaca ulang
  tree(path: string, all: boolean, fresh = false) {
    return this.api<TreeListing>(`/api/tree?path=${encodeURIComponent(path)}${all ? '&all=1' : ''}${fresh ? '&fresh=1' : ''}`)
  }

  // kode pairing 6 digit untuk memasangkan perangkat lain (misalnya browser) tanpa membuka terminal Bima
  async newPairCode(): Promise<string> {
    return (await this.api<{ code: string }>('/api/pair-code', 'POST')).code
  }

  // ---------- akun AI (Pengaturan) ----------

  accountLogin(type: 'claude' | 'grok' | 'gpt', opts: { name?: string; label?: string } = {}) {
    return this.api<LoginJob>('/api/accounts/login', 'POST', { type, ...opts })
  }
  accountLoginStatus(id: string) {
    return this.api<LoginJob>(`/api/accounts/login/${id}`)
  }
  accountLoginCode(id: string, code: string) {
    return this.api<LoginJob>(`/api/accounts/login/${id}/code`, 'POST', { code })
  }
  accountLoginCancel(id: string) {
    return this.api<{ ok: true }>(`/api/accounts/login/${id}`, 'DELETE')
  }
  // nama model yang disediakan sebuah gateway; kosong = gateway tidak punya daftar
  async accountApiModels(input: { id?: string; baseUrl: string; key: string }): Promise<string[]> {
    return (await this.api<{ models: string[] }>('/api/accounts/api/models', 'POST', input)).models
  }
  accountAddApi(input: { label: string; baseUrl: string; model: string; key: string }) {
    return this.api<{ id: string }>('/api/accounts/api', 'POST', input)
  }
  accountUpdate(id: string, patch: { label?: string; baseUrl?: string; model?: string; key?: string }) {
    return this.api<{ ok: true }>(`/api/accounts/${id}`, 'PATCH', patch)
  }
  accountRestore(id: string) {
    return this.api<{ ok: true }>(`/api/accounts/${id}/restore`, 'POST', {})
  }
  accountRemove(id: string) {
    return this.api<{ ok: true }>(`/api/accounts/${id}`, 'DELETE')
  }

  // restart server Bima; sesi yang sedang bekerja ikut berhenti. Tersambung lagi sendiri setelah server hidup.
  async restartServer() {
    await this.api<{ ok: true }>('/api/restart', 'POST')
    this.restarting = true
    this.retry = 1000
    this.changed()
    setTimeout(() => {
      if (!this.restarting) return
      this.restarting = false
      this.changed()
    }, 90_000)
  }

  // ---------- WebSocket ----------

  connect() {
    if (!this.paired || this.conn === 'unauthorized') return
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const old = this.ws
    this.ws = null
    old?.close()
    // browser tidak bisa mengirim header pada WebSocket, jadi token dikirim lewat query (server menerima keduanya)
    const url = `${this.url.replace(/^http/, 'ws')}/ws?role=app&token=${encodeURIComponent(this.token)}`
    const ws = new WebSocket(url)
    this.ws = ws
    this.conn = 'connecting'
    this.changed()
    ws.onopen = () => {
      if (this.ws !== ws) return
      this.conn = 'online'
      this.retry = 1000
      if (this.restarting) {
        this.restarting = false
        this.showToast('Server sudah aktif lagi')
      }
      this.sendFocus()
      this.raw({ t: 'models' })
      // setelah tersambung ulang: berlangganan lagi dan muat ulang riwayat, supaya tidak ada yang terlewat
      for (const id of this.open) {
        this.raw({ t: 'subscribe', sessionId: id, lastSeq: -1 })
        void this.loadHistory(id)
      }
      this.changed()
    }
    ws.onmessage = e => {
      try {
        this.onMessage(JSON.parse(String(e.data)) as ServerMessage)
      } catch {
        // pesan tidak dikenal
      }
    }
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.ws = null
      if (this.conn !== 'unauthorized') this.conn = 'offline'
      this.changed()
      if (this.conn === 'unauthorized') return
      this.timer = setTimeout(() => {
        // koneksi ditolak bisa berarti token dicabut: cek lewat HTTP supaya tidak mencoba selamanya
        void this.refreshSessions().finally(() => this.connect())
      }, this.retry)
      this.retry = this.restarting ? 1000 : Math.min(this.retry * 2, 30_000)
    }
    ws.onerror = () => undefined
  }

  private raw(m: ClientMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(m))
      return true
    }
    return false
  }

  private sendFocus() {
    this.raw({ t: 'focus', sessionId: this.focusId, visible: AppState.currentState === 'active' })
  }

  private chat(id: string) {
    let c = this.chats.get(id)
    if (!c) {
      c = newChat()
      this.chats.set(id, c)
    }
    return c
  }

  private addItem(c: Chat, item: ChatItem) {
    if (c.items.some(i => i.id === item.id)) {
      // pesan penutup dikirim ulang setelah respons selesai, kali ini dengan lamanya
      if (item.k === 'assistant' && item.took !== undefined) c.items = c.items.map(i => (i.id === item.id ? item : i))
      return
    }
    // pesan pengguna dari siaran langsung punya id lain dengan baris JSONL-nya: cocokkan lewat teks
    if (item.k === 'user' && c.items.slice(-6).some(i => i.k === 'user' && i.text === item.text)) return
    c.items = [...c.items, item]
  }

  private onMessage(m: ServerMessage) {
    switch (m.t) {
      case 'models':
        this.models = m.models
        this.modelStatus = m.status ?? {}
        break
      case 'usage':
        this.usageLoading = false
        if (m.source ?? m.planSource) this.planBy.set((m.source ?? m.planSource)!, { plan: m.plan, at: Date.now() })
        if (!m.source || m.context) this.usage.set(m.sessionId ?? '', { context: m.context, plan: m.plan, at: Date.now() })
        if (m.sessionId && m.context) this.tokens.set(m.sessionId, m.context.total)
        break
      case 'settings':
        this.settings = m.settings
        break
      case 'plan':
        return // hanya untuk aplikasi versi lama; kuota dibaca per sumber dari 'usage'
      case 'tokens':
        this.tokens.set(m.sessionId, m.total)
        break
      case 'agent':
        this.agentChats.set(`${m.sessionId}/${m.agentId}`, m.items)
        break
      case 'agents':
        this.agentLists.set(m.sessionId, m.agents)
        break
      case 'agentItem': {
        const k = `${m.sessionId}/${m.agentId}`
        const cur = this.agentChats.get(k)
        if (cur && !cur.some(i => i.id === m.item.id)) this.agentChats.set(k, [...cur, m.item])
        break
      }
      case 'renamed':
        this.sessions = this.sessions.map(x => (x.id === m.sessionId ? { ...x, title: m.title } : x))
        break
      case 'sessionsDeleted': {
        const gone = new Set(m.deleted)
        this.sessions = this.sessions.filter(x => !gone.has(x.id))
        for (const id of m.deleted) {
          this.chats.delete(id)
          this.runs.delete(id)
          this.usage.delete(id)
          this.tokens.delete(id)
          this.open.delete(id)
        }
        const why = [...new Set(m.skipped.map(x => x.reason))].join(', ')
        this.showToast(`${m.deleted.length} sesi dihapus${m.skipped.length ? `, ${m.skipped.length} dilewati (${why})` : ''}`)
        break
      }
      case 'status': {
        const prev = this.runs.get(m.sessionId)
        this.runs.set(m.sessionId, {
          status: m.status, mode: m.mode, pending: m.pending, model: m.model, effort: m.effort,
          source: m.source, shells: m.shells ?? [], agents: m.agents ?? [], compactingSince: m.compactingSince, turnSince: m.turnSince,
        })
        // perbarui lingkar konteks setiap kali Claude selesai satu giliran
        // dan saat sumbernya berpindah, supaya kuota yang tampil milik sumber baru
        if (this.open.has(m.sessionId) && ((m.status === 'idle' && prev?.status !== 'idle') || (prev && prev.source !== m.source))) this.requestUsage(m.sessionId)
        if (this.sessions.some(x => x.id === m.sessionId)) {
          this.sessions = this.sessions.map(x =>
            x.id === m.sessionId ? { ...x, status: m.status, mode: m.mode, pending: m.pending.length } : x,
          )
        }
        if (m.status === 'idle' || m.status === 'closed') {
          const c = this.chats.get(m.sessionId)
          if (c) c.streaming = ''
        }
        // sesi baru belum tercatat di daftar saat 'started' (berkas JSONL baru ditulis setelahnya): muat ulang begitu giliran selesai
        if (m.status === 'idle' && (!this.sessions.some(x => x.id === m.sessionId) || Date.now() - this.lastRefresh > 15_000)) {
          void this.refreshSessions()
        }
        break
      }
      case 'event': {
        const c = this.chat(m.sessionId)
        if (c.loading) c.queued.push(m.item)
        else this.addItem(c, m.item)
        if (m.item.k === 'assistant' || m.item.k === 'tool') c.streaming = ''
        break
      }
      case 'delta': {
        const c = this.chat(m.sessionId)
        c.streaming += m.text
        break
      }
      case 'resync':
        void this.loadHistory(m.sessionId)
        break
      case 'creds':
        for (const l of this.credListeners) l()
        break
      case 'sent':
        this.acks.get(m.ref)?.()
        break
      case 'started': {
        const w = this.waiters.get(m.ref)
        if (w) {
          this.waiters.delete(m.ref)
          w.resolve(m.sessionId)
        }
        void this.refreshSessions()
        break
      }
      case 'error': {
        const w = m.ref ? this.waiters.get(m.ref) : undefined
        if (w && m.ref) {
          this.waiters.delete(m.ref)
          w.reject(new Error(m.message))
        }
        this.showToast(m.message)
        break
      }
      default:
        return
    }
    this.changed()
  }

  // ---------- percakapan ----------

  openChat(id: string) {
    this.open.add(id)
    this.focusId = id
    this.sendFocus()
    this.raw({ t: 'subscribe', sessionId: id, lastSeq: -1 })
    void this.loadHistory(id)
    this.requestUsage(id)
  }

  closeChat(id: string) {
    this.open.delete(id)
    if (this.focusId === id) this.focusId = null
    this.sendFocus()
    this.raw({ t: 'unsubscribe', sessionId: id })
  }

  // lompatan dari pencarian lanjutan: riwayat dimuat mulai dari pesan itu, lalu tampilan menggulir ke item `target`
  private jumps = new Map<string, { offset: number; target: string; q: string; loaded: boolean }>()
  jumpTo(id: string, offset: number, target: string, q = '') {
    this.jumps.set(id, { offset, target, q, loaded: false })
    if (this.open.has(id)) void this.loadHistory(id)
  }

  // id item yang harus dituju setelah riwayat lompatan termuat (sekali); null bila tidak ada
  takeJump(id: string): { target: string; q: string } | null {
    const j = this.jumps.get(id)
    if (!j?.loaded) return null
    this.jumps.delete(id)
    return { target: j.target, q: j.q }
  }

  search(q: string): Promise<SearchResult> {
    return this.api<SearchResult>(`/api/search?q=${encodeURIComponent(q)}${this.showAutomated ? '&automated=1' : ''}`)
  }

  async loadHistory(id: string, older = false) {
    const c = this.chat(id)
    if (c.loading || (older && c.before === null)) return
    c.loading = true
    this.changed()
    try {
      const jump = older ? undefined : this.jumps.get(id)
      const q = older && c.before !== null ? `&before=${c.before}` : jump ? `&from=${jump.offset}` : ''
      const page = await this.api<HistoryPage>(`/api/sessions/${id}/history?limit=120${q}`)
      if (jump) jump.loaded = true
      if (older) {
        const have = new Set(c.items.map(i => i.id))
        c.items = [...page.items.filter(i => !have.has(i.id)), ...c.items]
      } else {
        c.items = page.items
      }
      c.before = page.before
      c.loaded = true
    } catch (e) {
      this.showToast(e instanceof Error ? e.message : String(e))
    } finally {
      c.loading = false
      for (const it of c.queued.splice(0)) this.addItem(c, it)
      this.changed()
    }
  }

  // kirim ke sesi yang ada; tanpa sessionId membuat sesi baru dan mengembalikan id-nya.
  // Berhasil hanya setelah server mengonfirmasi menerima ('sent'); WebSocket yang setengah mati (jaringan buruk) menerima
  // tulisan tanpa pernah sampai, jadi tanpa konfirmasi ini pesan bisa hilang diam-diam. `ref` yang sama saat kirim ulang
  // membuat server tidak menjalankan pesan dua kali.
  send(
    text: string,
    opts: { sessionId?: string; cwd?: string; images?: (ImageAttachment & { doc?: { name: string; path: string } })[]; model?: string; effort?: EffortLevel; ref?: string } = {},
  ): Promise<string> {
    const { sessionId, cwd, model, effort } = opts
    const docs = (opts.images ?? []).flatMap(i => (i.doc ? [i.doc] : []))
    if (docs.length) text = `${text}\n\nBerkas terlampir (di server Bima):\n${docs.map(d => `- ${d.path}`).join('\n')}`.trim()
    const ref = opts.ref ?? Math.random().toString(36).slice(2)
    const images = opts.images?.filter(i => !i.doc).map(i => ({ mediaType: i.mediaType, data: i.data }))
    if (!this.raw({ t: 'send', ref, sessionId, cwd, text, images: images?.length ? images : undefined, model, effort })) {
      return Promise.reject(new Error(this.conn === 'offline' ? 'Belum tersambung ke Bima, jaringan sedang terputus.' : 'Belum tersambung ke Bima, masih menyambung.'))
    }
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>
      const finish = (fn: () => void) => {
        clearTimeout(timer)
        this.waiters.delete(ref)
        this.acks.delete(ref)
        fn()
      }
      this.waiters.set(ref, { resolve: id => finish(() => resolve(id)), reject: e => finish(() => reject(e)) })
      this.acks.set(ref, () => {
        this.acks.delete(ref)
        clearTimeout(timer)
        if (sessionId) {
          this.open.add(sessionId)
          finish(() => resolve(sessionId))
        } else timer = setTimeout(() => finish(() => reject(new Error('Pesan sudah diterima Bima, tapi sesi baru belum juga mulai. Cek daftar sesi sebelum mengirim ulang.'))), 90_000)
      })
      timer = setTimeout(() => finish(() => reject(new Error(SEND_LOST))), 15_000)
    })
  }

  answer(a: Answer) {
    if (!this.raw({ t: 'answer', answer: a })) this.showToast('Belum tersambung ke Bima')
  }

  interrupt(id: string) {
    this.raw({ t: 'interrupt', sessionId: id })
  }

  stopAgent(sessionId: string, agentId: string) {
    if (!this.raw({ t: 'stopAgent', sessionId, agentId })) this.showToast('Belum tersambung ke Bima')
  }

  stop(id: string) {
    this.raw({ t: 'stop', sessionId: id })
  }

  setMode(id: string, mode: PermissionMode) {
    if (!this.raw({ t: 'mode', sessionId: id, mode })) this.showToast('Belum tersambung ke Bima')
  }

  setModel(id: string, model: string) {
    if (!this.raw({ t: 'model', sessionId: id, model })) this.showToast('Belum tersambung ke Bima')
  }

  setEffort(id: string, effort: EffortLevel | 'default') {
    if (!this.raw({ t: 'effort', sessionId: id, effort })) this.showToast('Belum tersambung ke Bima')
  }

  // source yang dipakai sesi ini; sesi yang belum berjalan mengikuti sumber bawaan
  sourceOf(sessionId?: string): SourceId | undefined {
    return (sessionId ? this.runs.get(sessionId)?.source : undefined) ?? this.settings?.source
  }

  // kuota sumber yang dipakai sesi ini (tanpa sesi: sumber untuk sesi baru); null selama sumbernya belum diketahui
  planOf(sessionId?: string): PlanInfo | null {
    const source = sessionId ? this.runs.get(sessionId)?.source : this.settings?.source
    return (source && this.planBy.get(source)?.plan) || null
  }

  setSource(source: SourceId, sessionId?: string) {
    if (!this.raw({ t: 'setSource', source, sessionId })) this.showToast('Belum tersambung ke Bima')
  }

  deleteSessions(ids: string[]) {
    if (!this.raw({ t: 'deleteSessions', ids })) this.showToast('Belum tersambung ke Bima')
  }

  agentItems(sessionId: string, agentId: string): ChatItem[] | undefined {
    return this.agentChats.get(`${sessionId}/${agentId}`)
  }

  // waktu pesan ditampilkan untuk semua pesan sesi ini (menu titik 3 → Tampilkan waktu); bawaan tersembunyi
  private timesOn = new Set<string>()
  showTimes(sessionId: string): boolean {
    return this.timesOn.has(sessionId)
  }

  toggleTimes(sessionId: string) {
    if (!this.timesOn.delete(sessionId)) this.timesOn.add(sessionId)
    this.changed()
  }

  // sub-agent sesi ini: dari sesi yang berjalan, kalau kosong dari daftar di disk
  sessionAgents(sessionId: string): AgentInfo[] {
    const live = this.runs.get(sessionId)?.agents
    return live?.length ? live : this.agentLists.get(sessionId) ?? []
  }

  requestAgents(sessionId: string) {
    this.raw({ t: 'agents', sessionId })
  }

  requestAgent(sessionId: string, agentId: string) {
    this.raw({ t: 'agent', sessionId, agentId })
  }

  rename(sessionId: string, title: string) {
    if (!this.raw({ t: 'rename', sessionId, title })) this.showToast('Belum tersambung ke Bima')
  }

  setCompactWindow(tokens: number) {
    if (!this.raw({ t: 'setCompactWindow', tokens })) this.showToast('Belum tersambung ke Bima')
  }

  requestModels() {
    this.raw({ t: 'models' })
  }

  requestUsage(sessionId?: string, source?: SourceId) {
    if (this.raw({ t: 'usage', sessionId, source })) {
      this.usageLoading = true
      this.changed()
    }
  }
}

export const client = new Client()

export function useClient() {
  useSyncExternalStore(client.subscribe, client.getVersion)
  return client
}
