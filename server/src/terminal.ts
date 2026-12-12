import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import * as pty from 'node-pty'
import type { TermSession } from '../../shared/protocol.ts'
import { CONFIG_DIR, STATE_DIR } from './config.ts'
import { resolveDir } from './folders.ts'

// Terminal di drawer web dan aplikasi: shell sungguhan (PTY) milik user server. Aktif hanya kalau dinyalakan di Pengaturan,
// karena shell tidak terikat folder yang diizinkan dan tanpa konfirmasi izin seperti sesi Claude.
// PTY tetap hidup saat drawer ditutup (dihentikan setelah menganggur IDLE_MS); isi layar terakhir diputar ulang saat dibuka lagi.

const FILE = path.join(CONFIG_DIR, 'terminal.json')
const LOG = path.join(STATE_DIR, 'terminal.log')
const SESSIONS = path.join(STATE_DIR, 'terminals.json')
const MAX_TERMS = 6
const IDLE_MS = 15 * 60_000
const REPLAY_MAX = 200_000

export function terminalEnabled(): boolean {
  try {
    return (JSON.parse(fs.readFileSync(FILE, 'utf8')) as { enabled?: boolean }).enabled === true
  } catch {
    return false
  }
}

export function setTerminalEnabled(enabled: boolean) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  fs.writeFileSync(FILE, JSON.stringify({ enabled }), { mode: 0o600 })
  audit(`pengaturan terminal: ${enabled ? 'aktif' : 'mati'}`)
  if (!enabled) for (const t of terms.values()) t.kill('dimatikan di Pengaturan')
}

function audit(line: string) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true })
    fs.appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 })
  } catch {
    // catatan gagal ditulis tidak boleh mengganggu terminal
  }
}

class Term {
  readonly clients = new Set<WebSocket>()
  readonly id: string
  readonly cwd: string
  private replay = ''
  private idle: NodeJS.Timeout | null = null
  private dead = false
  private readonly proc: pty.IPty
  readonly pid: number

  constructor(id: string, cwd: string, cols: number, rows: number) {
    this.id = id
    this.cwd = cwd
    const shell = process.env.SHELL || '/bin/bash'
    const env = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !k.startsWith('ITSVIBES_'))) as Record<string, string>
    this.proc = pty.spawn(shell, ['-l'], { name: 'xterm-256color', cols, rows, cwd, env: { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor' } })
    this.pid = this.proc.pid
    this.proc.onData(d => {
      this.replay = (this.replay + d).slice(-REPLAY_MAX)
      const msg = JSON.stringify({ t: 'out', d })
      for (const ws of this.clients) if (ws.readyState === WebSocket.OPEN) ws.send(msg)
    })
    this.proc.onExit(({ exitCode }) => {
      this.dead = true
      if (this.idle) clearTimeout(this.idle)
      terms.delete(id)
      audit(`terminal ${id} selesai (kode ${exitCode})`)
      const msg = JSON.stringify({ t: 'exit', code: exitCode })
      for (const ws of this.clients) {
        if (ws.readyState === WebSocket.OPEN) ws.send(msg)
        ws.close()
      }
    })
    audit(`terminal ${id} dibuka di ${cwd}`)
  }

  attach(ws: WebSocket, cols: number, rows: number) {
    if (this.idle) clearTimeout(this.idle)
    this.idle = null
    this.clients.add(ws)
    // ukuran saat isi itu ditulis ikut dikirim: viewer memutar ulang di ukuran itu lalu menyesuaikan ke ukurannya sendiri,
    // supaya isi layar tetap menempel ke bawah (tanpa itu isinya tertahan di atas setelah jendela diperbesar)
    if (this.replay) ws.send(JSON.stringify({ t: 'out', d: this.replay, cols: this.proc.cols, rows: this.proc.rows }))
    this.resize(cols, rows)
  }

  // folder shell saat ini (dibaca dari /proc), null kalau proses sudah selesai
  liveCwd(): string | null {
    if (this.dead) return null
    try {
      return fs.readlinkSync(`/proc/${this.pid}/cwd`)
    } catch {
      return null
    }
  }

  detach(ws: WebSocket) {
    rememberCwd(this)
    this.clients.delete(ws)
    if (!this.clients.size && !this.dead) {
      this.idle = setTimeout(() => this.kill('menganggur'), IDLE_MS)
      this.idle.unref()
    }
  }

  write(d: string) {
    if (!this.dead) this.proc.write(d)
  }

  resize(cols: number, rows: number) {
    if (!this.dead && cols > 0 && rows > 0) this.proc.resize(Math.min(cols, 500), Math.min(rows, 200))
  }

  kill(why: string) {
    if (this.dead) return
    rememberCwd(this)
    audit(`terminal ${this.id} dihentikan: ${why}`)
    this.proc.kill()
  }
}

const terms = new Map<string, Term>()

const clamp = (n: unknown, def: number) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.floor(Number(n)) : def)

// ws baru dari /ws/terminal?id=&cwd=&cols=&rows=: id yang sama menyambung ke terminal yang sudah ada, kalau belum ada dibuat di cwd
export function attachTerminal(ws: WebSocket, url: URL, from: string) {
  const id = (url.searchParams.get('id') ?? '').replace(/[^\w.-]/g, '').slice(0, 64)
  const cols = clamp(url.searchParams.get('cols'), 80)
  const rows = clamp(url.searchParams.get('rows'), 24)
  const fail = (message: string) => {
    ws.send(JSON.stringify({ t: 'error', message }))
    ws.close()
  }
  if (!terminalEnabled()) return fail('Terminal belum diaktifkan. Nyalakan di Pengaturan.')
  if (!id) return fail('Id terminal kosong')
  let term = terms.get(id)
  if (!term) {
    if (terms.size >= MAX_TERMS) return fail(`Maksimal ${MAX_TERMS} terminal terbuka. Tutup yang lain dengan perintah exit.`)
    let cwd = os.homedir()
    const want = url.searchParams.get('cwd')
    const saved = readSessions().find(x => x.id === id)
    if (saved) {
      // sesi tab Terminal: mulai lagi di folder terakhirnya (shell tidak dibatasi folder, jadi cukup masih ada)
      cwd = isDir(saved.cwd) ? saved.cwd : os.homedir()
    } else if (want) {
      try {
        cwd = resolveDir(want)
      } catch (e) {
        return fail((e as Error).message)
      }
    }
    try {
      term = new Term(id, cwd, cols, rows)
    } catch (e) {
      return fail('Terminal gagal dibuka: ' + (e as Error).message)
    }
    terms.set(id, term)
  }
  audit(`terminal ${id} tersambung dari ${from}`)
  const t = term
  t.attach(ws, cols, rows)
  ws.on('message', raw => {
    try {
      const m = JSON.parse(String(raw)) as { t: string; d?: unknown; cols?: unknown; rows?: unknown }
      if (m.t === 'in' && typeof m.d === 'string') t.write(m.d)
      else if (m.t === 'size') t.resize(clamp(m.cols, 80), clamp(m.rows, 24))
    } catch {
      // pesan rusak diabaikan
    }
  })
  ws.on('close', () => t.detach(ws))
}

// ---------- sesi terminal (tab Terminal) ----------
// Daftar shell bernama di <state>/terminals.json, sama di semua perangkat. Tiap sesi mengingat folder terakhir shell-nya
// (dibaca dari /proc saat dilepas, dihentikan, dan tiap menit), jadi membukanya lagi setelah shell berhenti kembali ke folder itu.

type Saved = Omit<TermSession, 'live'>

const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

function readSessions(): Saved[] {
  try {
    const d = JSON.parse(fs.readFileSync(SESSIONS, 'utf8')) as { list?: Saved[] }
    return Array.isArray(d.list) ? d.list.filter(x => x && typeof x.id === 'string' && typeof x.cwd === 'string') : []
  } catch {
    return []
  }
}

function writeSessions(list: Saved[]) {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  const tmp = SESSIONS + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify({ list }, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, SESSIONS)
}

function rememberCwd(t: Term) {
  const cwd = t.liveCwd()
  if (!cwd) return
  const list = readSessions()
  const s = list.find(x => x.id === t.id)
  if (!s || (s.cwd === cwd && Date.now() - s.used < 60_000)) return
  s.cwd = cwd
  s.used = Date.now()
  writeSessions(list)
}

setInterval(() => {
  for (const t of terms.values()) if (t.clients.size) rememberCwd(t)
}, 60_000).unref()

export class TermError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const newId = () => `t-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export function listTermSessions(): TermSession[] {
  let list = readSessions()
  // tab Terminal selalu punya minimal satu sesi, bawaannya di ~
  if (!list.length) {
    list = [{ id: newId(), name: 'Terminal', cwd: os.homedir(), created: Date.now(), used: Date.now() }]
    writeSessions(list)
  }
  for (const t of terms.values()) rememberCwd(t)
  list = readSessions()
  return list.sort((a, b) => b.used - a.used).map(s => ({ ...s, live: terms.has(s.id) }))
}

const cleanName = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)

export function termSessionsApi(method: string, id: string, b: { name?: unknown; cwd?: unknown }): TermSession[] {
  const list = readSessions()
  if (method === 'POST' && !id) {
    let cwd = os.homedir()
    if (typeof b.cwd === 'string' && b.cwd.trim()) {
      try {
        cwd = resolveDir(b.cwd)
      } catch (e) {
        throw new TermError(400, (e as Error).message)
      }
    }
    const name = cleanName(b.name) || (cwd === os.homedir() ? 'Terminal' : path.basename(cwd))
    list.push({ id: newId(), name, cwd, created: Date.now(), used: Date.now() })
    writeSessions(list)
    audit(`sesi terminal baru "${name}" di ${cwd}`)
    return listTermSessions()
  }
  const s = list.find(x => x.id === id)
  if (!s) throw new TermError(404, 'Sesi terminal tidak ditemukan')
  if (method === 'PATCH') {
    const name = cleanName(b.name)
    if (!name) throw new TermError(400, 'Nama kosong')
    s.name = name
    writeSessions(list)
    return listTermSessions()
  }
  if (method === 'DELETE') {
    terms.get(id)?.kill('sesi terminal dihapus')
    writeSessions(list.filter(x => x.id !== id))
    audit(`sesi terminal "${s.name}" dihapus`)
    return listTermSessions()
  }
  throw new TermError(405, 'Metode tidak didukung')
}
