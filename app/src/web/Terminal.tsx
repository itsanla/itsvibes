import { useState } from 'react'
import { useClient } from '../lib/client'
import { shortPath } from '../lib/format'
import { I, setUI, useUI } from './ui'

// Terminal di drawer bawah (setengah tinggi area utama), di halaman Folder dan Kode. Isinya /terminal.html di dalam iframe;
// shell-nya hidup di Bima, jadi menutup drawer tidak menghentikan proses yang berjalan (id yang sama menyambung lagi).

// satu terminal per folder awal dan per browser: membuka folder yang sama lagi menyambung ke terminal yang sama
function termId(cwd: string) {
  let dev = ''
  try {
    dev = window.localStorage.getItem('itsvibes.termdev') ?? ''
    if (!dev) window.localStorage.setItem('itsvibes.termdev', (dev = Math.random().toString(36).slice(2, 8)))
  } catch {
    dev = 'x'
  }
  let h = 5381
  for (const ch of cwd) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0
  return `w${dev}-${h.toString(36)}`
}

export function TerminalButton({ cwd }: { cwd: string }) {
  const c = useClient()
  const open = useUI().terminal !== null
  if (!c.terminalEnabled) return null
  return (
    <button className={`iv-icon-btn${open ? ' on' : ''}`} onClick={() => setUI({ terminal: open ? null : cwd })} title="Terminal (Ctrl+`)"><I n="terminal" /></button>
  )
}

export default function TerminalDrawer({ cwd }: { cwd: string }) {
  const c = useClient()
  const [src] = useState(() => c.terminalUrl(termId(cwd), cwd))
  return (
    <section className="iv-term" aria-label="Terminal">
      <div className="iv-term-head">
        <I n="terminal" s={15} />
        <b>Terminal</b>
        <span className="iv-term-cwd" title={cwd}>{shortPath(cwd)}</span>
        <div className="iv-spacer" />
        <button className="iv-icon-btn" onClick={() => setUI({ terminal: null })} title="Tutup drawer (shell tetap berjalan sampai Anda mengetik exit)"><I n="close" s={15} /></button>
      </div>
      <iframe className="iv-term-frame" src={src} title="Terminal" allow="clipboard-read; clipboard-write" />
    </section>
  )
}
