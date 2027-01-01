import './migrate.ts' // harus paling awal: memindahkan data lokasi lama sebelum config.ts menghitung lokasi
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import os from 'node:os'
import zlib from 'node:zlib'
import { WebSocket, WebSocketServer } from 'ws'
import { bearer, checkToken, createPairCode, redeemPairCode } from './auth.ts'
import { AccountError, addApi, cancelLogin, loginStatus, probeApi, removeAccount, restoreAccount, startLogin, submitLoginCode, updateAccount } from './accountadmin.ts'
import { GatewayError, gatewayCredentials, gatewaySources, importCredentials, startKeepalive } from './gateway.ts'
import { startGptProxy } from './gptproxy.ts'
import { startGrokProxy } from './grokproxy.ts'
import { FRESH_MS } from './modelregistry.ts'
import { startGptKeepalive } from './openai.ts'
import { restartService } from './restart.ts'
import { startXaiKeepalive } from './xai.ts'
import { BrowserHost, type Viewer } from './browser.ts'
import { BROWSER_ENABLED, DEFAULT_CWD, HOST, PORT, UPLOADS_DIR, VERSION, WEB_DIR } from './config.ts'
import { Hub } from './runner.ts'
import { OFFICE, officePdf } from './preview.ts'
import { downloadApi, sendDownload } from './download.ts'
import { foldersApi } from './folders.ts'
import { lastApi } from './last.ts'
import { PROMPTS_MAX, promptsApi } from './prompts.ts'
import { CRED_FILE, META_FILE, credBulkApi, credLockApi, credsApi, totpFeed } from './creds.ts'
import { CALLBACK_PATH, googleApi, googleCallback } from './googleoauth.ts'
import { credSyncApi, startCredSync } from './credsync.ts'
import { projectsApi } from './projects.ts'
import { searchSessions } from './search.ts'
import { TermError, attachTerminal, listTermSessions, setTerminalEnabled, termSessionsApi, terminalEnabled } from './terminal.ts'
import { diskAgentById, diskAgentItems, diskAgents, findFile, history, historyFrom, userImages, isAutomated, listFiles, liveElsewhere, meta } from './sessions.ts'
import { PROTOCOL_VERSION } from '../../shared/protocol.ts'
import type { BrowserClientMsg, ClientMessage, ServerMessage, SessionSummary } from '../../shared/protocol.ts'

if (process.argv[2] === 'pair') {
  console.log(`Kode pairing itsvibes: ${createPairCode()} (berlaku 10 menit, maksimal 5 kali salah)`)
  process.exit(0)
}

if (process.argv[2] === 'gateway-import') {
  const [id, file, ...flags] = process.argv.slice(3)
  try {
    console.log(importCredentials(String(id), String(file), flags.includes('--force')))
    process.exit(0)
  } catch (e) {
    console.error(`Gagal: ${(e as Error).message}\nPakai: node src/index.ts gateway-import <personal|produk> <.credentials.json> [--force]`)
    process.exit(1)
  }
}

interface Conn { ws: WebSocket; role: 'app' | 'notifier'; subs: Set<string>; focus: string | null; visible: boolean; alive: boolean }
const conns = new Set<Conn>()
// ref pesan 'send' yang sudah diterima (maks 500, nilainya id sesi bila sudah ada): kirim ulang karena konfirmasi hilang tidak jalan dua kali
const seenRefs = new Map<string, string | undefined>()

function sendTo(c: Conn, msg: ServerMessage) {
  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(msg))
}

export const browser = new BrowserHost()

const hub = new Hub({
  toSubscribers(sessionId, msg) {
    for (const c of conns) if (c.role === 'app' && c.subs.has(sessionId)) sendTo(c, msg)
  },
  toAll(msg) {
    for (const c of conns) if (c.role === 'app') sendTo(c, msg)
  },
  notify(sessionId, kind, title, body) {
    // tidak perlu notifikasi kalau sesi itu sedang terbuka di layar HP
    const watching = [...conns].some(c => c.role === 'app' && c.visible && c.focus === sessionId)
    if (watching) return
    const msg: ServerMessage = { t: 'notify', id: crypto.randomUUID(), sessionId, title, body, kind }
    for (const c of conns) if (c.role === 'notifier') sendTo(c, msg)
  },
  appCount() {
    return [...conns].filter(c => c.role === 'app').length
  },
  viewed() {
    return [...conns].flatMap(c => (c.role === 'app' ? [...c.subs] : []))
  },
  started(ref, sessionId) {
    if (seenRefs.has(ref)) seenRefs.set(ref, sessionId)
    for (const c of conns) if (c.role === 'app') sendTo(c, { t: 'started', ref, sessionId })
  },
})

function summaries(showAutomated: boolean): SessionSummary[] {
  const live = liveElsewhere()
  const out: SessionSummary[] = []
  for (const f of listFiles().sort((a, b) => b.mtime - a.mtime)) {
    const m = meta(f)
    const automated = isAutomated(f.id, m)
    if (automated && !showAutomated) continue
    const run = hub.runs.get(f.id)
    out.push({
      id: f.id, title: m.title || '(tanpa judul)', cwd: m.cwd, project: f.project, mtime: f.mtime, size: f.size,
      lastAt: m.lastAt || f.mtime, tokens: run?.tokens || m.ctx || undefined, activeBytes: f.size - (m.compactAt ?? 0),
      status: run ? run.status : live.has(f.id) ? 'terminal' : 'closed', mode: run?.mode, automated,
      pending: run?.pending.size ?? 0,
    })
    if (out.length >= 400) break
  }
  // sesi yang baru dikirim pesan pertamanya: berkas JSONL belum ditulis, tapi sudah harus tampil di daftar
  const seen = new Set(out.map(x => x.id))
  for (const run of hub.runs.values()) {
    if (!run.sessionId || seen.has(run.sessionId)) continue
    out.unshift({
      id: run.sessionId, title: run.displayTitle, cwd: run.cwd, project: '', mtime: run.lastActivity, size: 0, lastAt: run.lastActivity, tokens: run.tokens || undefined,
      status: run.status, mode: run.mode, automated: false, pending: run.pending.size,
    })
  }
  return out
}

function cwds(): string[] {
  const seen = new Set<string>([DEFAULT_CWD])
  for (const f of listFiles().sort((a, b) => b.mtime - a.mtime).slice(0, 80)) {
    const c = meta(f).cwd
    if (c && fs.existsSync(c)) seen.add(fs.realpathSync(c))
  }
  for (const top of ['/Data_A/project']) {
    try {
      for (const a of fs.readdirSync(top, { withFileTypes: true })) {
        if (!a.isDirectory() || a.name.startsWith('.')) continue
        for (const b of fs.readdirSync(path.join(top, a.name), { withFileTypes: true })) {
          if (b.isDirectory() && !b.name.startsWith('.')) seen.add(path.join(top, a.name, b.name))
        }
      }
    } catch {
      // folder proyek tidak ada di mesin ini
    }
  }
  return [...seen]
}

function json(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(data))
}

async function body(req: http.IncomingMessage, max = 16_384): Promise<any> {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > max) throw new Error('terlalu besar')
  }
  return raw ? JSON.parse(raw) : {}
}

const FILE_TYPES: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf',
  // diunduh apa adanya lewat /api/file, ditampilkan sebagai PDF lewat /api/preview
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
}
const FILE_MAX = 40 * 1024 * 1024

// Berkas dokumen (pdf, xlsx, docx, pptx, dll) disimpan di <ITSVIBES_HOME>/uploads/<tanggal>-<acak>/ dan Claude membacanya lewat path
const UPLOAD_MAX = 50 * 1024 * 1024
async function receiveUpload(req: http.IncomingMessage, url: URL, res: http.ServerResponse) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Gunakan POST' })
  const name = path.basename(url.searchParams.get('name') ?? '').replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '').slice(0, 120)
  if (!name) return json(res, 400, { error: 'Nama berkas kosong' })
  const dir = path.join(UPLOADS_DIR, `${new Date().toISOString().slice(0, 10)}-${crypto.randomBytes(3).toString('hex')}`)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name)
  let size = 0
  try {
    const out = fs.createWriteStream(file)
    for await (const chunk of req) {
      size += chunk.length
      if (size > UPLOAD_MAX) throw new Error('Berkas terlalu besar (maksimal 50 MB)')
      if (!out.write(chunk)) await new Promise(r => out.once('drain', r))
    }
    await new Promise<void>((r, j) => out.end((e?: Error | null) => (e ? j(e) : r())))
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true })
    return json(res, 413, { error: e instanceof Error ? e.message : String(e) })
  }
  return json(res, 200, { path: file, name, size })
}

// hanya gambar, PDF, dan dokumen Office di folder yang diizinkan; path diselesaikan dulu (realpath) supaya ../ dan symlink tidak lolos
// text: berkas apa pun (kode, catatan) untuk penampil teks; isinya diperiksa sendiri oleh sendText
function resolveFile(url: URL, text = false): { real: string; st: fs.Stats; type: string } | { status: number; error: string } {
  const home = os.homedir()
  const roots = [home, '/Data_A/project', '/tmp'].flatMap(r => {
    try {
      return [fs.realpathSync(r)]
    } catch {
      return []
    }
  })
  let raw = url.searchParams.get('path') ?? ''
  const cwd = url.searchParams.get('cwd') ?? ''
  if (raw === '~' || raw.startsWith('~/')) raw = path.join(home, raw.slice(1))
  else if (!path.isAbsolute(raw)) raw = path.resolve(path.isAbsolute(cwd) ? cwd : home, raw)
  const type = text ? 'text/plain; charset=utf-8' : FILE_TYPES[path.extname(raw).toLowerCase()]
  if (!type) return { status: 400, error: 'Hanya gambar (png, jpg, webp), pdf, docx, pptx, xlsx, dan xls yang bisa dipratinjau' }
  let real: string
  try {
    real = fs.realpathSync(raw)
  } catch {
    return { status: 404, error: 'Berkas tidak ditemukan: ' + raw }
  }
  if (!roots.some(r => real === r || real.startsWith(r + path.sep))) return { status: 403, error: 'Folder ini tidak diizinkan untuk pratinjau' }
  const st = fs.statSync(real)
  if (!st.isFile()) return { status: 404, error: 'Bukan berkas' }
  if (st.size > FILE_MAX) return { status: 413, error: 'Berkas terlalu besar (maks 40 MB)' }
  return { real, st, type }
}

function sendFile(req: http.IncomingMessage, url: URL, res: http.ServerResponse) {
  const f = resolveFile(url)
  if ('error' in f) return json(res, f.status, { error: f.error })
  res.writeHead(200, { 'content-type': f.type, 'content-length': f.st.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-file-name': encodeURIComponent(path.basename(f.real)) })
  if (req.method === 'HEAD') return res.end()
  fs.createReadStream(f.real).pipe(res)
}

// berkas teks (kode, markdown, log) untuk penampil /viewer.html: paling banyak TEXT_MAX pertama,
// berkas biner (ada byte NUL di awal) ditolak supaya tidak tampil sebagai sampah
const TEXT_MAX = 2 * 1024 * 1024
async function sendText(url: URL, res: http.ServerResponse) {
  const f = resolveFile(url, true)
  if ('error' in f) return json(res, f.status, { error: f.error })
  const fh = await fs.promises.open(f.real, 'r')
  try {
    const buf = Buffer.alloc(Math.min(f.st.size, TEXT_MAX))
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
    const data = buf.subarray(0, bytesRead)
    if (data.subarray(0, 8000).includes(0)) return json(res, 415, { error: 'Berkas biner, tidak bisa ditampilkan sebagai teks' })
    res.writeHead(200, { 'content-type': f.type, 'content-length': data.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-truncated': f.st.size > TEXT_MAX ? '1' : '0', 'x-mtime': String(Math.floor(f.st.mtimeMs)) })
    res.end(data)
  } finally {
    await fh.close()
  }
}

// simpan hasil edit di mode Kode: hanya berkas teks yang sudah ada di folder yang diizinkan, tidak membuat berkas baru.
// mtime dari saat berkas dibaca dicocokkan dulu; kalau berkas berubah (misal diedit Claude) ditolak 409 supaya tidak menimpa diam-diam
async function receiveWrite(req: http.IncomingMessage, url: URL, res: http.ServerResponse) {
  const f = resolveFile(url, true)
  if ('error' in f) return json(res, f.status, { error: f.error })
  if (f.st.size > TEXT_MAX) return json(res, 413, { error: 'Berkas lebih dari 2 MB, tidak bisa diedit di sini' })
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > TEXT_MAX * 2) return json(res, 413, { error: 'Isi terlalu besar (maksimal 2 MB)' })
  }
  let input: { text?: unknown; mtime?: unknown; force?: unknown }
  try {
    input = JSON.parse(raw)
  } catch {
    return json(res, 400, { error: 'Isi tidak valid' })
  }
  if (typeof input.text !== 'string') return json(res, 400, { error: 'Isi berkas kosong atau bukan teks' })
  const data = Buffer.from(input.text, 'utf8')
  if (data.length > TEXT_MAX) return json(res, 413, { error: 'Isi terlalu besar (maksimal 2 MB)' })
  if (data.subarray(0, 8000).includes(0)) return json(res, 415, { error: 'Isi mengandung byte biner, tidak disimpan' })
  const fd = fs.openSync(f.real, 'r')
  let head: Buffer
  try {
    head = Buffer.alloc(Math.min(f.st.size, 8000))
    fs.readSync(fd, head, 0, head.length, 0)
  } finally {
    fs.closeSync(fd)
  }
  if (head.includes(0)) return json(res, 415, { error: 'Berkas biner, tidak bisa diedit' })
  const cur = Math.floor(f.st.mtimeMs)
  if (input.force !== true && Number(input.mtime) !== cur) return json(res, 409, { error: 'Berkas berubah sejak dibuka', mtime: cur })
  // tulis ke berkas sementara di folder yang sama lalu rename, supaya berkas tidak pernah setengah tertulis; izin berkas dipertahankan
  const tmp = path.join(path.dirname(f.real), `.${path.basename(f.real)}.itsvibes-${process.pid}.tmp`)
  try {
    fs.writeFileSync(tmp, data, { mode: f.st.mode & 0o7777 })
    fs.chmodSync(tmp, f.st.mode & 0o7777)
    fs.renameSync(tmp, f.real)
  } catch (e) {
    fs.rmSync(tmp, { force: true })
    return json(res, 500, { error: 'Gagal menyimpan: ' + (e as Error).message })
  }
  const st = fs.statSync(f.real)
  console.log(`edit berkas ${f.real} (${data.length} byte)`)
  json(res, 200, { mtime: Math.floor(st.mtimeMs), size: st.size })
}

// dokumen Office sebagai PDF untuk penampil /viewer.html
async function sendPreview(url: URL, res: http.ServerResponse) {
  const f = resolveFile(url)
  if ('error' in f) return json(res, f.status, { error: f.error })
  if (!OFFICE.test(f.real)) return json(res, 400, { error: 'Hanya docx, pptx, xlsx, dan xls yang dikonversi ke PDF' })
  let pdf: string
  try {
    pdf = await officePdf(f.real, f.st)
  } catch (e) {
    return json(res, 502, { error: (e as Error).message })
  }
  res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': fs.statSync(pdf).size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  fs.createReadStream(pdf).pipe(res)
}

async function accountsApi(method: string, sub: string, b: Record<string, string>) {
  const login = /^\/login(?:\/([0-9a-f-]{36})(\/code)?)?$/.exec(sub)
  if (login) {
    const [, id, code] = login
    if (!id && method === 'POST') return startLogin(b)
    if (id && !code && method === 'GET') return loginStatus(id)
    if (id && code && method === 'POST') return submitLoginCode(id, String(b.code ?? ''))
    if (id && !code && method === 'DELETE') {
      cancelLogin(id)
      return { ok: true }
    }
  }
  if (sub === '/api/models' && method === 'POST') return probeApi(b)
  if (sub === '/api' && method === 'POST') return { id: addApi(b) }
  const one = /^\/([a-z0-9-]{2,20})$/.exec(sub)
  if (one && method === 'PATCH') {
    updateAccount(one[1], b)
    return { ok: true }
  }
  const back = /^\/([a-z0-9-]{2,20})\/restore$/.exec(sub)
  if (back && method === 'POST') {
    restoreAccount(back[1])
    return { ok: true }
  }
  if (one && method === 'DELETE') {
    removeAccount(one[1])
    return { ok: true }
  }
  throw new AccountError('Permintaan tidak dikenal', 404)
}

const authed = (req: http.IncomingMessage, url: URL) => checkToken(bearer(req.headers.authorization) ?? url.searchParams.get('token'))

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x')
  try {
    if (url.pathname === '/health') return json(res, 200, { ok: true, version: VERSION, protocol: PROTOCOL_VERSION })
    if (url.pathname === '/api/pair' && req.method === 'POST') {
      const b = await body(req)
      const token = redeemPairCode(String(b.code ?? ''), String(b.name ?? ''))
      if (!token) {
        await new Promise(r => setTimeout(r, 800))
        return json(res, 401, { error: 'Kode salah atau kedaluwarsa. Buat kode baru di Bima: itsvibes-pair' })
      }
      return json(res, 200, { token, version: VERSION })
    }
    // jalur balik login Google (tanpa token itsvibes; dijaga state + PKCE), lalu kembali ke halaman Cred
    if (url.pathname === CALLBACK_PATH) {
      res.writeHead(302, { location: await googleCallback(url.searchParams), 'cache-control': 'no-store' })
      return res.end()
    }
    // tautan unduhan dibuka browser tanpa header token; tiketnya sendiri acak dan berumur pendek
    if (url.pathname.startsWith('/api/download/') && (req.method === 'GET' || req.method === 'HEAD')) {
      if (sendDownload(req, res, url.pathname.slice('/api/download/'.length))) return
      return json(res, 404, { error: 'Tautan unduhan sudah tidak berlaku, ulangi dari daftar berkas' })
    }
    if (url.pathname.startsWith('/api/')) {
      if (!authed(req, url)) {
        await new Promise(r => setTimeout(r, 500))
        return json(res, 401, { error: 'Token tidak berlaku, pasangkan ulang perangkat' })
      }
      if (url.pathname === '/api/sessions') return json(res, 200, summaries(url.searchParams.get('automated') === '1'))
      if (url.pathname === '/api/search') {
        const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200)
        if (q.length < 2) return json(res, 400, { error: 'Kata kunci minimal 2 huruf' })
        const auto = url.searchParams.get('automated') === '1'
        const files = listFiles().filter(f => auto || !isAutomated(f.id, meta(f)))
        return json(res, 200, await searchSessions(q, files))
      }
      if (url.pathname === '/api/upload') return receiveUpload(req, url, res)
      if (url.pathname === '/api/cwds') return json(res, 200, cwds())
      // mode Folder di sidebar web: pintasan folder dan pohon berkas (hanya membaca berkas)
      if (url.pathname === '/api/tree' || url.pathname === '/api/tree/search' || url.pathname === '/api/folders' || url.pathname.startsWith('/api/folders/')) {
        const method = req.method ?? 'GET'
        return json(res, ...(await foldersApi(method, url, method === 'GET' ? {} : await body(req))))
      }
      if (url.pathname === '/api/download' && req.method === 'POST') return json(res, ...(await downloadApi(await body(req, 1024 * 1024))))
      // sesi dan folder terakhir dibuka, per perangkat (web atau mobile)
      if (url.pathname === '/api/last') {
        const method = req.method ?? 'GET'
        return json(res, ...lastApi(method, url, method === 'GET' ? {} : await body(req)))
      }
      // cadangan prompt: yang terkirim, versi lama, dan draf dari semua sesi (overlay riwayat di web)
      if (url.pathname === '/api/prompts') {
        const method = req.method ?? 'GET'
        return json(res, ...promptsApi(method, url, method === 'GET' ? {} : await body(req, PROMPTS_MAX)))
      }
      // path project yang dihubungkan ke sesi (tombol Project di kolom ketik)
      if (url.pathname === '/api/projects') {
        const method = req.method ?? 'GET'
        return json(res, ...projectsApi(method, method === 'GET' ? {} : await body(req)))
      }
      // halaman Cred: daftar variabel dan isi grup (nilai tidak pernah dikirim balik ke klien)
      if (url.pathname === '/api/creds' || url.pathname.startsWith('/api/creds/')) {
        const method = req.method ?? 'GET'
        return json(res, ...credsApi(method, decodeURIComponent(url.pathname.slice('/api/creds/'.length)), method === 'GET' || method === 'DELETE' ? {} : await body(req)))
      }
      // aksi massal dari sidebar Cred: /api/cred-bulk/import (satu berkas JSON), /move (tanpa password), dan /delete (dengan password halaman)
      if (url.pathname.startsWith('/api/cred-bulk/')) {
        const method = req.method ?? 'GET'
        const action = url.pathname.slice('/api/cred-bulk/'.length)
        return json(res, ...credBulkApi(method, action, method === 'POST' ? await body(req, action === 'import' ? 2 * 1024 * 1024 : undefined) : {}))
      }
      // kode TOTP berjalan (tanpa seed dan tanpa password halaman)
      if (url.pathname === '/api/cred-totp') {
        if (req.method !== 'GET') return json(res, 405, { error: 'Gunakan GET' })
        return json(res, 200, totpFeed())
      }
      // tombol Tampilkan: password halaman Cred (dibuat sekali) dan pembukaan nilai tersimpan
      if (url.pathname === '/api/cred-lock' || url.pathname === '/api/cred-reveal') {
        const method = req.method ?? 'GET'
        const [status, data] = credLockApi(method, method === 'GET' ? {} : await body(req), url.pathname === '/api/cred-reveal')
        if (status === 403) await new Promise(r => setTimeout(r, 700))
        return json(res, status, data)
      }
      // setup OAuth2 Google di halaman Cred: unggah berkas client, alamat login, dan penukaran kode
      // Settings tab Cred: folder Drive tujuan, status, dan sinkronisasi manual spreadsheet kredensial
      if (url.pathname === '/api/cred-sync' || url.pathname.startsWith('/api/cred-sync/')) {
        const method = req.method ?? 'GET'
        const action = url.pathname.slice('/api/cred-sync'.length).replace(/^\//, '')
        return json(res, ...(await credSyncApi(method, action, method === 'GET' ? { parent: url.searchParams.get('parent') ?? 'root' } : await body(req))))
      }
      if (url.pathname === '/api/google' || url.pathname.startsWith('/api/google/')) {
        const method = req.method ?? 'GET'
        const action = url.pathname.slice('/api/google'.length).replace(/^\//, '')
        const [status, data] = await googleApi(method, action, method === 'GET' ? { name: url.searchParams.get('name') } : await body(req))
        if (status === 400 && action === 'exchange') await new Promise(r => setTimeout(r, 500))
        return json(res, status, data)
      }
      // jepretan kecil layar browser untuk kartu di halaman sesi
      if (url.pathname === '/api/browser/snapshot') {
        const jpeg = BROWSER_ENABLED ? await browser.snapshot() : null
        if (!jpeg) return json(res, 503, { error: 'Browser belum siap' })
        res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'content-length': jpeg.length })
        return res.end(jpeg)
      }
      // berkas gambar/PDF/dokumen Office yang disebut Claude, untuk pratinjau di drawer
      if (url.pathname === '/api/file' && req.method === 'PUT') return receiveWrite(req, url, res)
      if (url.pathname === '/api/file') return sendFile(req, url, res)
      if (url.pathname === '/api/preview') return sendPreview(url, res)
      if (url.pathname === '/api/text') return sendText(url, res)
      // terminal di drawer: nyala/mati dari Pengaturan (bawaan mati)
      if (url.pathname === '/api/terminal') {
        if (req.method === 'POST') {
          const b = await body(req)
          if (typeof b.enabled !== 'boolean') return json(res, 400, { error: 'enabled harus true atau false' })
          setTerminalEnabled(b.enabled)
        }
        return json(res, 200, { enabled: terminalEnabled() })
      }
      // sesi terminal di tab Terminal: GET daftar, POST baru {name?, cwd?}, PATCH /<id> {name}, DELETE /<id>
      if (url.pathname === '/api/terminals' || url.pathname.startsWith('/api/terminals/')) {
        const method = req.method ?? 'GET'
        const id = decodeURIComponent(url.pathname.slice('/api/terminals/'.length))
        try {
          if (method === 'GET') return json(res, 200, { enabled: terminalEnabled(), list: listTermSessions() })
          return json(res, 200, { enabled: terminalEnabled(), list: termSessionsApi(method, url.pathname === '/api/terminals' ? '' : id, await body(req)) })
        } catch (e) {
          return json(res, e instanceof TermError ? e.status : 500, { error: (e as Error).message })
        }
      }
      // perangkat yang sudah terpasang boleh membuat kode untuk perangkat lain (browser baru), tanpa SSH ke Bima
      if (url.pathname === '/api/pair-code' && req.method === 'POST') return json(res, 200, { code: createPairCode() })
      // restart server dari web (tombol di kiri bawah), pengganti systemctl lewat SSH
      if (url.pathname === '/api/restart' && req.method === 'POST') {
        try {
          await restartService()
          return json(res, 200, { ok: true })
        } catch (e) {
          return json(res, 409, { error: (e as Error).message })
        }
      }
      // akun AI (login Claude/Grok, gateway api, key Merapi) diatur dari Pengaturan
      if (url.pathname.startsWith('/api/accounts')) {
        try {
          const out = await accountsApi(req.method ?? 'GET', url.pathname.slice('/api/accounts'.length), await body(req))
          hub.sourcesChanged()
          return json(res, 200, out)
        } catch (e) {
          return json(res, e instanceof AccountError ? e.status : 400, { error: (e as Error).message })
        }
      }
      // gateway kredensial untuk bclaude: hanya lewat header Authorization (token di URL ikut tercatat di log proxy)
      if (url.pathname.startsWith('/api/gateway/') && req.method === 'GET') {
        if (!bearer(req.headers.authorization)) return json(res, 401, { error: 'Pakai header Authorization: Bearer' })
        if (url.pathname === '/api/gateway/sources') return json(res, 200, gatewaySources())
        if (url.pathname === '/api/gateway/credentials') {
          try {
            return json(res, 200, await gatewayCredentials(url.searchParams.get('source')))
          } catch (e) {
            return json(res, e instanceof GatewayError ? e.status : 500, { error: (e as Error).message })
          }
        }
      }
      const mi = /^\/api\/sessions\/([0-9a-f-]{36})\/images$/.exec(url.pathname)
      if (mi) {
        const f = findFile(mi[1])
        if (!f) return json(res, 404, { error: 'Sesi tidak ditemukan' })
        return json(res, 200, await userImages(f, url.searchParams.get('uuid') ?? ''))
      }
      const m = /^\/api\/sessions\/([0-9a-f-]{36})\/history$/.exec(url.pathname)
      if (m) {
        const f = findFile(m[1])
        if (!f) return json(res, 404, { error: 'Sesi tidak ditemukan' })
        const from = url.searchParams.get('from')
        if (from) return json(res, 200, historyFrom(f, Number(from) || 0))
        const before = url.searchParams.get('before')
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 120) || 120, 400)
        return json(res, 200, history(f, before ? Number(before) : undefined, limit))
      }
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (url.pathname.startsWith('/api/') || url.pathname === '/ws') return json(res, 404, { error: 'Tidak ada' })
      if (serveWeb(req, url, res)) return
    }
    json(res, 404, { error: 'Tidak ada' })
  } catch (e) {
    json(res, 500, { error: e instanceof Error ? e.message : String(e) })
  }
})

// ---------- versi web: berkas statis hasil `expo export -p web`, dengan fallback SPA ke index.html ----------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.map': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
}
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.map', '.svg', '.webmanifest', '.txt', '.ttf', '.otf'])
const gzipCache = new Map<string, { mtime: number; data: Buffer }>()

function serveWeb(req: http.IncomingMessage, url: URL, res: http.ServerResponse): boolean {
  if (!fs.existsSync(path.join(WEB_DIR, 'index.html'))) return false
  let rel: string
  try {
    rel = decodeURIComponent(url.pathname)
  } catch {
    return false
  }
  let file = path.join(WEB_DIR, path.normalize(rel))
  if (file !== WEB_DIR && !file.startsWith(WEB_DIR + path.sep)) return false // cegah ../
  let st = fs.statSync(file, { throwIfNoEntry: false })
  if (st?.isDirectory()) {
    file = path.join(file, 'index.html')
    st = fs.statSync(file, { throwIfNoEntry: false })
  }
  if (!st?.isFile()) {
    // jalur aplikasi (/session/<id>, /settings, ...) dibuka langsung atau di-refresh: kembalikan index.html
    if (path.extname(rel)) return false
    file = path.join(WEB_DIR, 'index.html')
    st = fs.statSync(file)
  }
  const ext = path.extname(file)
  const hashed = file.includes(`${path.sep}_expo${path.sep}`) || file.includes(`${path.sep}assets${path.sep}`)
  const headers: Record<string, string | number> = {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'last-modified': st.mtime.toUTCString(),
  }
  const gz = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))
  if (gz) {
    let c = gzipCache.get(file)
    if (!c || c.mtime !== st.mtimeMs) {
      c = { mtime: st.mtimeMs, data: zlib.gzipSync(fs.readFileSync(file), { level: 9 }) }
      gzipCache.set(file, c)
    }
    headers['content-encoding'] = 'gzip'
    headers['content-length'] = c.data.length
    headers.vary = 'Accept-Encoding'
    res.writeHead(200, headers)
    res.end(req.method === 'HEAD' ? undefined : c.data)
    return true
  }
  headers['content-length'] = st.size
  res.writeHead(200, headers)
  if (req.method === 'HEAD') res.end()
  else fs.createReadStream(file).pipe(res)
  return true
}

// pesan berisi foto dari HP bisa beberapa MB
const wss = new WebSocketServer({ noServer: true, maxPayload: 40 << 20 })
const terminalWss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 })
const browserWss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20, perMessageDeflate: false })

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
function badImages(images: unknown): string | null {
  if (images === undefined) return null
  if (!Array.isArray(images) || images.length > 6) return 'Maksimal 6 foto per pesan'
  for (const i of images) {
    if (!i || !IMAGE_TYPES.has(i.mediaType) || typeof i.data !== 'string') return 'Format foto tidak didukung'
    if (i.data.length > 7_000_000) return 'Foto terlalu besar (maksimal sekitar 5 MB)'
  }
  return null
}

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://x')
  if (url.pathname === '/ws/terminal' && authed(req, url)) {
    const from = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '?').split(',')[0]!.trim()
    terminalWss.handleUpgrade(req, socket, head, ws => {
      let alive = true
      const beat = setInterval(() => (alive ? ((alive = false), ws.ping()) : ws.terminate()), 20_000)
      ws.on('pong', () => (alive = true))
      ws.on('close', () => clearInterval(beat))
      attachTerminal(ws, url, from)
    })
    return
  }
  if (url.pathname === '/ws/browser' && BROWSER_ENABLED && authed(req, url)) {
    browserWss.handleUpgrade(req, socket, head, ws => {
      let alive = true
      const viewer: Viewer = {
        json: msg => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg)),
        // frame lama dibuang kalau penonton lambat, supaya tampilan tidak tertinggal
        frame: jpeg => ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 2_000_000 && ws.send(jpeg, { binary: true }),
      }
      const beat = setInterval(() => (alive ? ((alive = false), ws.ping()) : ws.terminate()), 20_000)
      ws.on('pong', () => (alive = true))
      ws.on('close', () => {
        clearInterval(beat)
        browser.removeViewer(viewer)
      })
      ws.on('message', raw => {
        try {
          void browser.input(viewer, JSON.parse(String(raw)) as BrowserClientMsg)
        } catch {
          // pesan rusak diabaikan
        }
      })
      void browser.addViewer(viewer)
    })
    return
  }
  if (url.pathname !== '/ws' || !authed(req, url)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
    socket.destroy()
    return
  }
  wss.handleUpgrade(req, socket, head, ws => {
    const c: Conn = { ws, role: url.searchParams.get('role') === 'notifier' ? 'notifier' : 'app', subs: new Set(), focus: null, visible: false, alive: true }
    conns.add(c)
    sendTo(c, { t: 'hello', version: VERSION, protocol: PROTOCOL_VERSION })
    if (c.role === 'app') {
      for (const r of hub.runs.values()) sendTo(c, r.statusMessage())
      sendTo(c, { t: 'settings', settings: hub.settings() })
      for (const p of hub.planMessages()) sendTo(c, p)
      hub.refreshPlans()
    }
    ws.on('pong', () => (c.alive = true))
    ws.on('close', () => conns.delete(c))
    ws.on('message', raw => {
      let m: ClientMessage
      try {
        m = JSON.parse(String(raw))
      } catch {
        return
      }
      void onMessage(c, m).catch(e => sendTo(c, { t: 'error', message: e instanceof Error ? e.message : String(e) }))
    })
  })
})

async function onMessage(c: Conn, m: ClientMessage) {
  switch (m.t) {
    case 'ping':
      return sendTo(c, { t: 'pong' })
    case 'focus':
      c.focus = m.sessionId
      c.visible = m.visible
      return
    case 'subscribe': {
      c.subs.add(m.sessionId)
      sendTo(c, { t: 'tokens', sessionId: m.sessionId, total: hub.tokens(m.sessionId) })
      const r = hub.runs.get(m.sessionId)
      if (!r) return sendTo(c, hub.closedStatus(m.sessionId))
      const last = m.lastSeq ?? 0
      const first = r.buffer.length ? (r.buffer[0] as { seq?: number }).seq ?? 1 : r.seq + 1
      if (last === -1) {
        // aplikasi mengambil riwayat dari JSONL sendiri. Pesan pengguna yang baru dikirim (sesi baru) belum tentu sudah
        // tertulis di JSONL, jadi dikirim ulang; aplikasi membuang yang sudah ada (id atau teks sama)
        const since = Date.now() - 120_000
        for (const b of r.buffer) {
          const it = (b as { t?: string; item?: { k?: string; ts?: string } }).item
          if ((b as { t?: string }).t === 'event' && it?.k === 'user' && Date.parse(it.ts ?? '') > since) sendTo(c, b)
        }
      } else if (last > 0 && last < first - 1) sendTo(c, { t: 'resync', sessionId: m.sessionId })
      else for (const b of r.buffer) if (((b as { seq?: number }).seq ?? 0) > last) sendTo(c, b)
      return sendTo(c, r.statusMessage())
    }
    case 'unsubscribe':
      c.subs.delete(m.sessionId)
      return
    case 'send': {
      const text = (m.text ?? '').trim()
      const bad = badImages(m.images)
      if (bad) return sendTo(c, { t: 'error', ref: m.ref, sessionId: m.sessionId, message: bad })
      if (!text && !m.images?.length) return
      // kirim ulang dengan ref yang sama (jaringan putus sebelum konfirmasi sampai): jangan jalankan dua kali, cukup konfirmasi lagi
      if (seenRefs.has(m.ref)) {
        const sid = seenRefs.get(m.ref) ?? m.sessionId
        if (m.sessionId) c.subs.add(m.sessionId)
        sendTo(c, { t: 'sent', ref: m.ref, sessionId: sid })
        if (!m.sessionId && sid) sendTo(c, { t: 'started', ref: m.ref, sessionId: sid })
        return
      }
      if (m.sessionId) c.subs.add(m.sessionId)
      const err = hub.send({ ref: m.ref, sessionId: m.sessionId, cwd: m.cwd, text, images: m.images, model: m.model, effort: m.effort })
      if (err) return sendTo(c, { t: 'error', ref: m.ref, sessionId: m.sessionId, message: err })
      seenRefs.set(m.ref, m.sessionId)
      if (seenRefs.size > 500) seenRefs.delete(seenRefs.keys().next().value as string)
      return sendTo(c, { t: 'sent', ref: m.ref, sessionId: m.sessionId })
    }
    case 'models':
      // daftar yang ada dikirim sekarang juga; yang sudah basi dibaca ulang di belakang lalu disiarkan kalau berubah
      void hub.registry.refreshAll(FRESH_MS)
      return sendTo(c, hub.modelsMessage())
    case 'model': {
      const st = await hub.setModel(m.sessionId, m.model)
      for (const x of conns) if (x.role === 'app') sendTo(x, st)
      return
    }
    case 'effort': {
      const st = await hub.setEffort(m.sessionId, m.effort)
      for (const x of conns) if (x.role === 'app') sendTo(x, st)
      return
    }
    case 'usage': {
      const u = await hub.usage(m.sessionId, m.source)
      return sendTo(c, { t: 'usage', sessionId: m.sessionId, source: m.source, planSource: u.planSource, context: u.context, plan: u.plan })
    }
    case 'setSource': {
      const st = hub.setSource(m.source, m.sessionId)
      if (st) for (const x of conns) if (x.role === 'app') sendTo(x, st)
      return
    }
    case 'setCompactWindow':
      return hub.setCompactWindow(m.tokens)
    case 'deleteSessions': {
      if (!Array.isArray(m.ids)) return
      const res = await hub.deleteSessions(m.ids.map(String))
      for (const x of conns) if (x.role === 'app') sendTo(x, { t: 'sessionsDeleted', ...res })
      return
    }
    case 'agent': {
      const run = hub.runs.get(m.sessionId)
      const d = run ? undefined : diskAgentById(String(m.sessionId), String(m.agentId))
      const items = run ? run.agentItems(String(m.agentId)) : d ? diskAgentItems(d.files) : undefined
      return sendTo(c, items ? { t: 'agent', sessionId: m.sessionId, agentId: m.agentId, items } : { t: 'error', sessionId: m.sessionId, message: 'Sub-agent itu sudah tidak ada di server' })
    }
    case 'agents': {
      const run = hub.runs.get(m.sessionId)
      const f = run ? undefined : findFile(String(m.sessionId))
      const agents = run ? run.allAgents() : f ? diskAgents(f).map(d => d.info) : undefined
      return sendTo(c, { t: 'agents', sessionId: m.sessionId, agents: agents ?? [] })
    }
    case 'rename': {
      const title = hub.rename(String(m.sessionId), String(m.title ?? ''))
      if (title === undefined) return sendTo(c, { t: 'error', sessionId: m.sessionId, message: 'Nama sesi tidak bisa diubah' })
      for (const x of conns) if (x.role === 'app') sendTo(x, { t: 'renamed', sessionId: m.sessionId, title })
      return
    }
    case 'answer':
      if (!hub.answer(m.answer)) sendTo(c, { t: 'error', message: 'Permintaan itu sudah tidak menunggu jawaban' })
      return
    case 'interrupt':
      return hub.runs.get(m.sessionId)?.interrupt()
    case 'stopAgent':
      if (!await hub.runs.get(m.sessionId)?.stopAgent(String(m.agentId))) sendTo(c, { t: 'error', sessionId: m.sessionId, message: 'Sub-agent itu sudah tidak berjalan' })
      return
    case 'mode':
      return hub.runs.get(m.sessionId)?.setMode(m.mode)
    case 'stop':
      return hub.end(m.sessionId)
  }
}

// ping berkala: menjaga koneksi lewat proxy tetap hidup dan membuang koneksi HP yang sudah mati
setInterval(() => {
  for (const c of conns) {
    if (!c.alive) {
      c.ws.terminate()
      conns.delete(c)
      continue
    }
    c.alive = false
    c.ws.ping()
  }
}, 25_000).unref()

server.listen(PORT, HOST, () => {
  console.log(`itsvibes-server ${VERSION} di http://${HOST}:${PORT}`)
  startKeepalive()
  hub.startModelRefresh()
  startXaiKeepalive()
  startGptKeepalive()
  startCredSync()
  // kredensial diubah proses lain (agen lewat `itsvibes cred ...`): beri tahu semua tab Cred supaya daftarnya langsung berubah
  let credPing: ReturnType<typeof setTimeout> | null = null
  for (const f of [CRED_FILE, META_FILE]) {
    fs.watchFile(f, { interval: 1000 }, (cur, prev) => {
      if (cur.mtimeMs === prev.mtimeMs || credPing) return
      credPing = setTimeout(() => {
        credPing = null
        for (const c of conns) if (c.role === 'app') sendTo(c, { t: 'creds' })
      }, 300)
    }).unref()
  }
  startGrokProxy()
  startGptProxy()
  // Chromium dinyalakan sejak awal supaya Playwright MCP milik sesi Claude langsung menemukan port CDP-nya
  if (BROWSER_ENABLED && browser.available) void browser.start()
  // hangatkan cache judul supaya daftar sesi pertama tidak lambat
  setTimeout(() => {
    const t = Date.now()
    for (const f of listFiles()) meta(f)
    console.log(`cache judul siap (${Date.now() - t} ms)`)
  }, 100)
})

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    for (const r of hub.runs.values()) r.stop()
    void browser.stop()
    server.close()
    setTimeout(() => process.exit(0), 5000).unref()
  })
}
