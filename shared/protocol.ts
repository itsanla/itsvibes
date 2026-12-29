// Kontrak pesan antara itsvibes-server (Bima) dan aplikasi itsvibes (Android).
// Hanya berisi tipe, jadi bisa diimpor oleh server (Node) maupun aplikasi (Metro).

export const PROTOCOL_VERSION = 1

export type SessionStatus = 'closed' | 'starting' | 'running' | 'waiting' | 'idle' | 'terminal'
export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'auto' | 'bypassPermissions'

export interface SessionSummary {
  id: string
  title: string
  cwd: string
  project: string // nama folder di ~/.claude/projects
  mtime: number // ms
  size: number
  lastAt?: number // ms, waktu pesan terakhir (pengguna atau Claude), bukan waktu berkas berubah
  tokens?: number // ukuran konteks saat ini (setelah compact terakhir)
  activeBytes?: number // ukuran berkas JSONL sejak compact terakhir (seluruh berkas bila belum pernah compact)
  status: SessionStatus
  mode?: PermissionMode
  automated: boolean // sesi claude -p / Agent SDK yang bukan dibuat dari itsvibes (Hermes dan sejenisnya)
  pending: number // jumlah permintaan izin / pertanyaan yang menunggu jawaban
}

// Pencarian lanjutan di isi semua sesi (teks pesan, input tool, hasil tool)
export interface SearchHit {
  uuid: string // uuid baris JSONL
  target: string // id item chat yang dituju (uuid untuk pesan, id tool_use untuk tool)
  ts: string
  kind: 'user' | 'assistant' | 'tool'
  snippet: string
  offset: number // posisi byte baris di JSONL, untuk memuat riwayat mulai dari pesan ini
  count: number // kemunculan di baris ini
}
export interface SearchSession { id: string; title: string; count: number; messages: number; hits: SearchHit[] } // messages: jumlah pesan yang cocok (hits dibatasi)
export interface SearchResult { q: string; total: number; sessions: SearchSession[]; ms: number; truncated: boolean }

// Mode Folder di sidebar web: pintasan folder (tersimpan di Bima) dan pohon berkas yang dimuat per folder
// code: dibuka sebagai mode Kode (pohon berkas dan editor), bukan sebagai isi folder
export interface FolderShortcut { id: string; label: string; path: string; code?: boolean }
// sesi terminal di tab Terminal: shell bernama yang mengingat folder terakhirnya (live = PTY sedang hidup di server)
export interface TermSession { id: string; name: string; cwd: string; created: number; used: number; live: boolean }
// halaman Cred: grup kredensial dan nama variabelnya (nilai tidak pernah dikirim ke klien)
// empty = kunci dibuat agen tanpa nilai, menunggu diisi di tab Cred
export interface CredField { key: string; variable: string; empty?: boolean }
// type = jenis (PAT, MCP, OAuth, SSH, TOTP, ...): folder di sidebar dan sheet di spreadsheet
export interface CredGroup { name: string; type: string; fields: CredField[] }
// pratinjau impor JSON: grup dan variabel yang akan dibuat, tanpa nilainya
export interface CredImport { groups: { name: string; fields: CredField[] }[] }
// kode TOTP berjalan per grup berjenis TOTP; seed tidak pernah ikut. expires = ms saat kode berganti, now = jam server (ms)
export interface CredTotp { name: string; code: string | null; period: number; expires: number }
export interface CredTotpFeed { now: number; items: CredTotp[] }
// hanya dikirim setelah password halaman Cred benar (tombol Tampilkan)
export interface CredReveal { name: string; fields: (CredField & { value: string })[] }
// setup OAuth2 Google di halaman Cred: sudah ada berkas client, sudah login, dan akun yang terhubung (tanpa nilai rahasia apa pun)
// auto = alamat balik mengarah ke itsvibes (client Web), jadi login cukup satu klik; selain itu cara tempel
// drive = izin Drive sudah diberikan (perlu untuk memilih folder dan membuat spreadsheet); koneksi lama hanya punya izin Sheets
export interface GoogleStatus { name: string; client: boolean; connected: boolean; email: string | null; redirect: string | null; auto: boolean; drive: boolean }
// sinkronisasi kredensial ke spreadsheet Google di folder pilihan pemilik: satu sheet per jenis, otomatis tiap kali kredensial berubah
export interface CredSync { folderId: string | null; folderPath: string | null; spreadsheetId: string | null; url: string | null; lastSync: string | null; lastError: string | null; running: boolean }
export interface DriveFolder { id: string; name: string }
// git: kode git status (M, A, D, R, U, ?) untuk berkas, '*' untuk folder yang isinya berubah
// hidden: disembunyikan bawaan (node_modules, .git, ...) atau cocok dengan .gitignore; hanya terkirim saat diminta semua
// count: jumlah isi folder, tidak ada kalau folder induknya terlalu besar untuk dihitung
export interface TreeEntry { name: string; dir: boolean; link?: boolean; count?: number; git?: string; hidden?: boolean; mtime?: number; size?: number }
export interface TreeListing { path: string; repo?: string; entries: TreeEntry[]; hidden: number; truncated: number } // hidden: jumlah yang tidak dikirim
export interface TreeSearchHit { name: string; path: string; dir?: boolean }
// partial: waktu habis sebelum semua subfolder ditelusuri, hasilnya belum tentu lengkap
export interface TreeSearch { path: string; q: string; entries: TreeSearchHit[]; truncated: number; partial?: boolean }

export type ChatItem =
  | { k: 'user'; id: string; ts: string; text: string; images?: number }
  // took: lama satu respons (ms) dari pesan pengguna sampai jawaban ini, hanya ada di pesan penutup respons
  | { k: 'assistant'; id: string; ts: string; text: string; took?: number }
  | { k: 'thinking'; id: string; ts: string; text: string }
  // detail: isi yang enak dibaca saat langkah dibuka (perintah saja, bukan JSON bawaan Claude)
  // added/removed: jumlah baris yang ditambah/dihapus oleh Edit, Write, MultiEdit
  | { k: 'tool'; id: string; ts: string; name: string; summary: string; input: string; detail?: string; added?: number; removed?: number }
  | { k: 'tool_result'; id: string; ts: string; toolUseId: string; text: string; isError: boolean }
  | { k: 'system'; id: string; ts: string; text: string }

// shell latar belakang (Bash run_in_background, Monitor) yang masih hidup di sesi
export interface ShellTask { id: string; type: string; description: string }

// sub-agent (tool Task/Agent) yang dijalankan sesi; itemnya hanya tersimpan selama sesi hidup di server
// stoppable: proses Claude Code yang hidup mengenal agen ini, jadi bisa dihentikan sendiri lewat stopAgent
export interface AgentInfo { id: string; name: string; description: string; status: 'running' | 'done' | 'error' | 'stopped'; startedAt: number; endedAt?: number; stoppable?: boolean }

export interface HistoryPage {
  items: ChatItem[]
  before: number | null // offset byte untuk halaman yang lebih lama, null kalau sudah di awal
}

export interface QuestionOption { label: string; description?: string }
export interface Question { question: string; header?: string; options: QuestionOption[]; multiSelect?: boolean }

export interface PendingRequest {
  id: string
  sessionId: string
  kind: 'permission' | 'question' | 'plan'
  toolName: string
  summary: string // ringkasan yang bisa dibaca manusia
  input: string // argumen tool (dipotong) untuk ditampilkan
  questions?: Question[]
  plan?: string
  canRemember: boolean
  createdAt: number
}

export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface ModelOption {
  value: string
  displayName: string
  description: string
  supportsEffort?: boolean
  efforts?: EffortLevel[]
  source?: SourceId // sumber yang menyediakan model ini
  more?: boolean // tampil di bawah "Versi lain"
  latest?: boolean // versi terbaru keluarganya: tampil di daftar utama walau namanya nama model lengkap
  preferred?: boolean // dipakai kalau sesi tidak memilih model (pilihan terakhir pengguna, atau urutan pertama dari provider)
}

// isi jendela konteks per kategori (sama dengan /context di terminal)
export interface ContextInfo {
  model: string
  total: number
  max: number
  percentage: number
  categories: { id?: string; name: string; tokens: number; kind: 'used' | 'free' | 'buffer' | 'deferred' }[]
  mcpTools: number
}

export interface PlanWindow { label: string; utilization: number | null; resetsAt: string | null }
// kuota paket claude.ai milik akun di Bima (sama dengan /usage)
export interface PlanInfo { subscription: string | null; session: PlanWindow | null; weekly: PlanWindow[] }

// sumber AI yang dipakai sesi: akun Claude Code perusahaan, akun pribadi, atau gateway Merapi
export type SourceId = string // sumber bawaan atau id akun tambahan
// builtin: tidak bisa dihapus; baseUrl, model, hasKey: hanya untuk gateway (Merapi dan akun api), isi key tidak pernah dikirim
export interface SourceInfo {
  id: SourceId; label: string; ready: boolean; hint: string; type: 'claude' | 'grok' | 'gpt' | 'merapi' | 'api'
  builtin?: boolean; baseUrl?: string; model?: string; hasKey?: boolean
}

// login akun baru dari UI: Claude minta kode yang ditempel (url lalu code), Grok cukup menunggu persetujuan di browser (url dan userCode)
export interface LoginJob {
  id: string; account: SourceId; type: 'claude' | 'grok' | 'gpt'; label: string
  status: 'starting' | 'waiting' | 'checking' | 'done' | 'error'
  url?: string; callbackUrl?: string; userCode?: string; error?: string
}
export const COMPACT_WINDOWS = [100_000, 200_000, 500_000, 1_000_000]
export interface AiSettings { source: SourceId; compactWindow: number; sources: SourceInfo[]; hidden?: SourceId[] }

// foto dari HP, sudah diperkecil di HP (sisi terpanjang <= 1568 px), base64 tanpa awalan data:
export interface ImageAttachment { mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string }

export interface Answer {
  requestId: string
  behavior: 'allow' | 'deny'
  answers?: Record<string, string> // untuk pertanyaan: teks pertanyaan -> label pilihan (dipisah ", " kalau multi)
  remember?: boolean // izinkan alat ini untuk sisa sesi
  message?: string // alasan menolak / arahan lain
}

export type ClientMessage =
  // lastSeq: event terakhir yang sudah dimiliki; -1 = tanpa replay (riwayat diambil dari JSONL)
  | { t: 'subscribe'; sessionId: string; lastSeq?: number }
  | { t: 'unsubscribe'; sessionId: string }
  | { t: 'send'; ref: string; sessionId?: string; cwd?: string; text: string; images?: ImageAttachment[]; model?: string; effort?: EffortLevel }
  | { t: 'model'; sessionId: string; model: string } // 'default' = ikut pengaturan Claude Code
  | { t: 'effort'; sessionId: string; effort: EffortLevel | 'default' }
  | { t: 'models' }
  | { t: 'usage'; sessionId?: string; source?: SourceId } // source: kuota sumber itu saja (lihat tanpa berpindah)
  | { t: 'setSource'; source: SourceId; sessionId?: string }
  | { t: 'deleteSessions'; ids: string[] }
  | { t: 'rename'; sessionId: string; title: string }
  | { t: 'agent'; sessionId: string; agentId: string } // minta isi percakapan satu sub-agent
  | { t: 'agents'; sessionId: string } // minta daftar sub-agent sesi (dari disk, juga untuk sesi yang tidak aktif)
  | { t: 'setCompactWindow'; tokens: number }
  | { t: 'answer'; answer: Answer }
  | { t: 'interrupt'; sessionId: string } // hanya giliran utama; sub-agent tetap berjalan
  | { t: 'stopAgent'; sessionId: string; agentId: string }
  | { t: 'mode'; sessionId: string; mode: PermissionMode }
  | { t: 'stop'; sessionId: string }
  | { t: 'focus'; sessionId: string | null; visible: boolean }
  | { t: 'ping' }

export type ServerMessage =
  | { t: 'hello'; version: string; protocol: number }
  | {
      t: 'status'; sessionId: string; status: SessionStatus; mode?: PermissionMode; pending: PendingRequest[]; seq?: number
      model?: string; effort?: EffortLevel
      source?: SourceId; shells?: ShellTask[]; agents?: AgentInfo[]; compactingSince?: number // compactingSince: ms epoch saat compact dimulai, kosong kalau tidak sedang compact
      turnSince?: number // ms epoch saat respons yang sedang dikerjakan dimulai, kosong kalau menganggur
    }
  // status: per sumber, kapan daftarnya terakhir terbaca (ms epoch) dan galat pembacaan terakhir
  | { t: 'models'; models: ModelOption[]; status?: Record<SourceId, { at: number | null; error?: string }> }
  // planSource: pemilik angka plan kalau permintaannya tidak menyebut sumber (sumber sesi itu)
  | { t: 'usage'; sessionId?: string; source?: SourceId; planSource?: SourceId; context: ContextInfo | null; plan: PlanInfo | null }
  | { t: 'settings'; settings: AiSettings }
  | { t: 'renamed'; sessionId: string; title: string }
  | { t: 'agent'; sessionId: string; agentId: string; items: ChatItem[] }
  | { t: 'agents'; sessionId: string; agents: AgentInfo[] }
  | { t: 'agentItem'; sessionId: string; agentId: string; item: ChatItem }
  | { t: 'sessionsDeleted'; deleted: string[]; skipped: { id: string; reason: string }[] }
  | { t: 'plan'; plan: PlanInfo | null } // kuota sumber aktif, disiarkan berkala
  | { t: 'tokens'; sessionId: string; total: number } // token konteks sesi, diperbarui selama Claude menjawab
  | { t: 'event'; sessionId: string; seq: number; item: ChatItem }
  | { t: 'delta'; sessionId: string; seq: number; text: string }
  | { t: 'resync'; sessionId: string } // event terlewat terlalu banyak: ambil ulang riwayat
  | { t: 'sent'; ref: string; sessionId?: string } // server menerima pesan 'send' (konfirmasi terima, bukan jawaban Claude)
  | { t: 'started'; ref: string; sessionId: string }
  | { t: 'creds' } // daftar kredensial berubah (mis. lewat `itsvibes cred ...` dari agen): ambil ulang
  | { t: 'notify'; id: string; sessionId: string; title: string; body: string; kind: 'done' | 'request' | 'error' }
  | { t: 'error'; ref?: string; sessionId?: string; message: string }
  | { t: 'pong' }

// ---------- browser bersama (halaman /browser, WebSocket /ws/browser) ----------
// Frame layar dikirim sebagai pesan biner (JPEG utuh); selebihnya pesan JSON di bawah ini.

export interface BrowserTab { id: string; title: string; url: string; active: boolean }

export type BrowserServerMsg =
  | { t: 'status'; state: 'off' | 'starting' | 'ready' | 'error'; message: string }
  | { t: 'tabs'; tabs: BrowserTab[]; current: string | null; pinned: boolean }
  | { t: 'meta'; w: number; h: number } // ukuran viewport dalam piksel CSS, untuk memetakan klik

export type BrowserClientMsg =
  | { t: 'mouse'; type: 'mousePressed' | 'mouseReleased' | 'mouseMoved' | 'wheel'; x: number; y: number; button?: 'none' | 'left' | 'middle' | 'right'; buttons?: number; clicks?: number; dx?: number; dy?: number; mod?: number }
  | { t: 'key'; type: 'keyDown' | 'rawKeyDown' | 'keyUp' | 'char'; key: string; code: string; text?: string; vk?: number; mod?: number; repeat?: boolean; commands?: string[] }
  | { t: 'text'; text: string }
  | { t: 'nav'; url: string }
  | { t: 'history'; dir: 'back' | 'forward' }
  | { t: 'reload' }
  | { t: 'select'; id: string | null } // null = ikuti tab yang sedang dipakai
  | { t: 'newtab'; url?: string }
  | { t: 'closetab'; id: string }

// ---------- cadangan prompt (/api/prompts) ----------
// sent: terkirim; draft: sedang diketik (satu per sesi); old: tulisan panjang yang terhapus atau tertimpa sebelum dikirim
// session: id sesi, 'new' untuk halaman sesi baru, '' kalau tidak diketahui (riwayat dari sebelum dicadangkan)
export interface PromptItem { id: string; kind: 'sent' | 'draft' | 'old'; session: string; text: string; at: number }
export interface PromptList { items: PromptItem[]; total: number }
export interface PromptPush { items?: PromptItem[]; drafts?: { session: string; text: string; at: number }[] }
