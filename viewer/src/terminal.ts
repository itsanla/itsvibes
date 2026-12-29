import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import { forwardHotkeys } from './hotkeys'

// Terminal shell di Bima: dibuka di drawer web (iframe) dan di sheet aplikasi Android (WebView).
// Parameter lewat fragmen URL (#token=..&id=..&cwd=..&keys=1&fs=..) supaya token tidak tercatat di log proxy.
// keys=1: baris tombol Esc, Ctrl, Tab, dan panah di bawah layar, untuk keyboard HP yang tidak punya tombol itu.
// Shell-nya hidup di server selama masih dipakai (id yang sama menyambung kembali, isi layar terakhir diputar ulang).

const params = new URLSearchParams(location.hash.slice(1))
history.replaceState(null, '', location.pathname)
const token = params.get('token') ?? ''
const id = params.get('id') ?? ''
const cwd = params.get('cwd') ?? ''
const keys = params.get('keys') === '1'
const fontSize = Number(params.get('fs')) || (keys ? 13 : 14)

const box = document.getElementById('term') as HTMLElement
const msg = document.createElement('div')
msg.id = 'msg'
msg.hidden = true
document.body.append(msg)
const note = (text: string) => {
  msg.textContent = text
  msg.hidden = !text
}

forwardHotkeys()

const term = new Terminal({
  fontFamily: "ui-monospace, 'JetBrains Mono', 'Cascadia Code', Menlo, Consolas, monospace",
  fontSize,
  cursorBlink: true,
  scrollback: 5000,
  theme: { background: '#1a1a1a', foreground: '#ececec', cursor: '#d97757', selectionBackground: '#4a4a4a' },
})
const fit = new FitAddon()
term.loadAddon(fit)
term.loadAddon(new WebLinksAddon((_e, uri) => window.open(uri, '_blank', 'noopener')))
term.open(box)

let ws: WebSocket | null = null
let ctrl = false
let ctrlBtn: HTMLButtonElement | null = null
let stopped = false
let retries = 0
let replaying = false

const send = (o: object) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(o))

function connect() {
  fit.fit()
  const q = new URLSearchParams({ token, id, cols: String(term.cols), rows: String(term.rows) })
  if (cwd) q.set('cwd', cwd)
  const sock = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws/terminal?${q}`)
  ws = sock
  sock.onopen = () => {
    retries = 0
    note('')
    term.reset() // server memutar ulang isi layar terakhir
  }
  sock.onmessage = e => {
    const m = JSON.parse(String(e.data)) as { t: string; d?: string; cols?: number; rows?: number; code?: number; message?: string }
    if (m.t === 'out' && m.d !== undefined && m.cols && m.rows) {
      // putar ulang di ukuran asal isinya, lalu sesuaikan: xterm menurunkan baris dari scrollback seperti terminal yang diperbesar
      replaying = true
      term.resize(m.cols, m.rows)
      term.write(m.d, () => {
        replaying = false
        fit.fit()
        send({ t: 'size', cols: term.cols, rows: term.rows })
        term.scrollToBottom()
      })
    } else if (m.t === 'out' && m.d !== undefined) term.write(m.d)
    else if (m.t === 'error') {
      stopped = true
      note(m.message ?? 'Terminal gagal dibuka')
    } else if (m.t === 'exit') {
      stopped = true
      term.write(`\r\n\x1b[2m[shell selesai, kode ${m.code ?? 0}. Buka lagi untuk shell baru]\x1b[0m\r\n`)
    }
  }
  sock.onclose = () => {
    if (stopped || sock !== ws) return
    // putus (jaringan, atau server dihidupkan ulang): coba lagi dengan jeda yang makin lama
    note('Terputus, menyambung ulang…')
    setTimeout(connect, Math.min(1000 * 2 ** retries++, 10_000))
  }
}

term.onData(d => {
  if (ctrl && d.length === 1) {
    const c = d.toUpperCase().charCodeAt(0)
    if (c >= 64 && c <= 95) d = String.fromCharCode(c - 64)
    ctrl = false
    ctrlBtn?.classList.remove('on')
  }
  send({ t: 'in', d })
})
term.onResize(({ cols, rows }) => !replaying && send({ t: 'size', cols, rows }))
// Ctrl+C menyalin kalau ada teks terpilih (selain itu tetap mengirim interupsi); Ctrl+Shift+C/V seperti terminal desktop
term.attachCustomKeyEventHandler(e => {
  if (e.type !== 'keydown' || !e.ctrlKey || e.altKey || e.metaKey) return true
  const k = e.key.toLowerCase()
  if (k === 'c' && (e.shiftKey || term.hasSelection())) {
    e.preventDefault()
    void navigator.clipboard?.writeText(term.getSelection())
    return false
  }
  // tanpa preventDefault browser tetap memicu paste bawaan ke xterm, sehingga teks tertempel dua kali
  if (k === 'v' && e.shiftKey) {
    e.preventDefault()
    void navigator.clipboard?.readText().then(t => term.paste(t))
    return false
  }
  return true
})

new ResizeObserver(() => !replaying && fit.fit()).observe(box)

// WebView Android tidak menggulir xterm dengan sentuhan: geseran jari diterjemahkan ke scrollLines di layar biasa, atau ke
// panah atas/bawah di layar penuh (less, vim, htop) yang tidak punya scrollback. Ketukan tanpa geser tetap membuka keyboard.
let touchY: number | null = null
let pulled = 0
box.addEventListener('touchstart', e => {
  touchY = e.touches.length === 1 ? e.touches[0].clientY : null
  pulled = 0
}, { passive: true, capture: true })
box.addEventListener('touchmove', e => {
  if (touchY === null || e.touches.length !== 1) return
  const y = e.touches[0].clientY
  pulled += touchY - y
  touchY = y
  e.preventDefault()
  e.stopPropagation()
  const line = box.clientHeight / term.rows
  const n = Math.trunc(pulled / line)
  if (!n) return
  pulled -= n * line
  if (term.buffer.active.type === 'alternate') send({ t: 'in', d: (n > 0 ? '\x1b[B' : '\x1b[A').repeat(Math.abs(n)) })
  else term.scrollLines(n)
}, { passive: false, capture: true })
box.addEventListener('touchend', () => { touchY = null }, { passive: true, capture: true })
window.addEventListener('focus', () => term.focus())
document.addEventListener('visibilitychange', () => !document.hidden && term.focus())

if (keys) {
  const bar = document.getElementById('keys') as HTMLElement
  bar.hidden = false
  const add = (label: string, run: (b: HTMLButtonElement) => void) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    // pointerdown + preventDefault: tombol tidak mengambil fokus, jadi keyboard HP tetap terbuka
    b.addEventListener('pointerdown', e => {
      e.preventDefault()
      run(b)
      term.focus()
    })
    bar.append(b)
    return b
  }
  const raw = (s: string) => (_: HTMLButtonElement) => send({ t: 'in', d: s })
  add('Esc', raw('\x1b'))
  add('Tab', raw('\t'))
  ctrlBtn = add('Ctrl', b => {
    ctrl = !ctrl
    b.classList.toggle('on', ctrl)
  })
  add('↑', raw('\x1b[A'))
  add('↓', raw('\x1b[B'))
  add('←', raw('\x1b[D'))
  add('→', raw('\x1b[C'))
  for (const ch of ['|', '/', '~', '-', '_', '\\', '$', '*', '&', ';', '"', "'", '<', '>']) add(ch, raw(ch))
  add('Home', raw('\x1b[H'))
  add('End', raw('\x1b[F'))
  add('PgUp', raw('\x1b[5~'))
  add('PgDn', raw('\x1b[6~'))
}

if (!token || !id) note('Terminal tidak dibuka dengan benar')
else {
  connect()
  term.focus()
}
