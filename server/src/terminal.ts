import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import * as pty from 'node-pty'
import { CONFIG_DIR, STATE_DIR } from './config.ts'
import { resolveDir } from './folders.ts'

// Terminal di drawer web dan aplikasi: shell sungguhan (PTY) milik user server. Aktif hanya kalau dinyalakan di Pengaturan,
// karena shell tidak terikat folder yang diizinkan dan tanpa konfirmasi izin seperti sesi Claude.
// PTY tetap hidup saat drawer ditutup (dihentikan setelah menganggur IDLE_MS); isi layar terakhir diputar ulang saat dibuka lagi.

const FILE = path.join(CONFIG_DIR, 'terminal.json')
const LOG = path.join(STATE_DIR, 'terminal.log')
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

  constructor(id: string, cwd: string, cols: number, rows: number) {
    this.id = id
    this.cwd = cwd
    const shell = process.env.SHELL || '/bin/bash'
    const env = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !k.startsWith('ITSVIBES_'))) as Record<string, string>
    this.proc = pty.spawn(shell, ['-l'], { name: 'xterm-256color', cols, rows, cwd, env: { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor' } })
    this.proc.onData(d => {
      this.replay = (this.replay + d).slice(-REPLAY_MAX)
      const msg = JSON.stringify({ t: 'out', d })
      for (const ws of this.clients) if (ws.readyState === WebSocket.OPEN) ws.send(msg)
    })
    this.proc.onExit(({ exitCode }) => {
      this.dead = true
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
    if (this.replay) ws.send(JSON.stringify({ t: 'out', d: this.replay }))
    this.resize(cols, rows)
  }

  detach(ws: WebSocket) {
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
    if (want) {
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
