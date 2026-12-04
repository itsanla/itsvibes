import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { counterAt, parseSeed, secondsLeft, totpCode } from './totp'

// Kode TOTP berjalan untuk satu seed (nilai kunci SEED grup jenis TOTP yang sudah dibuka lewat Tampilkan). Satu pengatur waktu
// bersama untuk semua kode di layar, jadi puluhan baris di sidebar tidak membuat puluhan pewaktu.

let sec = Math.floor(Date.now() / 1000)
let ticker: ReturnType<typeof setInterval> | null = null
const subs = new Set<() => void>()
function subscribe(fn: () => void) {
  subs.add(fn)
  sec = Math.floor(Date.now() / 1000)
  ticker ??= setInterval(() => {
    sec = Math.floor(Date.now() / 1000)
    for (const f of subs) f()
  }, 1000)
  return () => {
    subs.delete(fn)
    if (!subs.size && ticker) {
      clearInterval(ticker)
      ticker = null
    }
  }
}

export interface Totp { code: string | null; left: number; period: number; bad: boolean }

export function useTotp(seed: string | undefined): Totp {
  const now = useSyncExternalStore(subscribe, () => sec)
  const p = useMemo(() => (seed ? parseSeed(seed) : null), [seed])
  const counter = p ? counterAt(p, now * 1000) : 0
  const [done, setDone] = useState<{ key: string; code: string } | null>(null)
  useEffect(() => {
    if (!p || !seed) return
    let live = true
    void totpCode(p, counter).then(code => live && setDone({ key: `${seed}:${counter}`, code }), () => {})
    return () => {
      live = false
    }
  }, [p, seed, counter])
  const fresh = !!p && !!seed && done?.key === `${seed}:${counter}`
  return { code: fresh ? done.code : null, left: p ? secondsLeft(p, now) : 0, period: p?.period ?? 30, bad: !!seed && !p }
}

const group = (code: string) => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : `${code.slice(0, 4)} ${code.slice(4)}`)

// satu baris ringkas (sidebar): klik menyalin kodenya
export function TotpInline({ seed, onCopy }: { seed: string | undefined; onCopy: (code: string) => void }) {
  const t = useTotp(seed)
  if (t.bad) return <span className="iv-short-path">seed tidak valid</span>
  if (!t.code) return <span className="iv-short-path">…</span>
  return (
    <span
      role="button"
      tabIndex={0}
      className={`iv-totp-inline${t.left <= 5 ? ' low' : ''}`}
      title="Klik untuk menyalin"
      onClick={e => { e.stopPropagation(); onCopy(t.code ?? '') }}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); onCopy(t.code ?? '') } }}
    >
      {group(t.code)} <small>{t.left}s</small>
    </span>
  )
}

// kartu besar di halaman grup
export function TotpCard({ seed, onCopy }: { seed: string | undefined; onCopy: (code: string) => void }) {
  const t = useTotp(seed)
  if (seed === undefined) return <div className="iv-totp-card"><span className="iv-cred-hint" style={{ margin: 0 }}>Tekan <b>Tampilkan</b> untuk melihat kode TOTP.</span></div>
  if (t.bad) return <div className="iv-totp-card"><span className="iv-folder-err" style={{ margin: 0 }}>Isi SEED bukan seed TOTP yang valid. Pakai kode base32 atau alamat otpauth://totp/…</span></div>
  return (
    <div className="iv-totp-card">
      <button className={`iv-totp-code${t.left <= 5 ? ' low' : ''}`} disabled={!t.code} onClick={() => t.code && onCopy(t.code)} title="Klik untuk menyalin">
        {t.code ? group(t.code) : '······'}
      </button>
      <div className="iv-totp-meta">
        <div className="iv-totp-bar"><span className={t.left <= 5 ? 'low' : ''} style={{ width: `${(t.left / t.period) * 100}%` }} /></div>
        <span>{t.left} detik</span>
      </div>
    </div>
  )
}
