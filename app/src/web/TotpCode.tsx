import { useEffect, useSyncExternalStore } from 'react'
import type { CredTotp } from '../../../shared/protocol'
import type { client } from '../lib/client'
import { I } from './ui'

// Kode TOTP berjalan untuk grup berjenis TOTP. Kodenya dihitung server (GET /api/cred-totp, seed tidak ikut) dan selalu terlihat,
// tanpa Tampilkan. Browser hanya mengambil ulang saat sebuah kode habis masa berlakunya, dan menghitung mundur dari jam server.
// Satu pengatur waktu dan satu penyimpanan dipakai bersama semua baris di layar.

let feed = { items: {} as Record<string, CredTotp>, skew: 0, loaded: false }
let sec = Math.floor(Date.now() / 1000)
let tick = 0
let ticker: ReturnType<typeof setInterval> | null = null
let inflight = false
const subs = new Set<() => void>()
const bump = () => {
  tick++
  for (const f of subs) f()
}

function subscribe(fn: () => void) {
  subs.add(fn)
  sec = Math.floor(Date.now() / 1000)
  ticker ??= setInterval(() => {
    sec = Math.floor(Date.now() / 1000)
    bump()
  }, 1000)
  return () => {
    subs.delete(fn)
    if (!subs.size && ticker) {
      clearInterval(ticker)
      ticker = null
    }
  }
}

function fetchFeed(c: typeof client) {
  if (inflight) return
  inflight = true
  c.credTotp().then(
    r => {
      feed = { items: Object.fromEntries(r.items.map(i => [i.name, i])), skew: r.now - Date.now(), loaded: true }
      sec = Math.floor(Date.now() / 1000)
      inflight = false
      bump()
    },
    () => {
      inflight = false
    },
  )
}

// milik pemanggil: grup TOTP yang kodenya perlu tampil. Mengambil ulang saat belum dimuat, ada grup baru, atau ada kode yang habis
export function useTotpFeed(c: typeof client, names: string[]) {
  const t = useSyncExternalStore(subscribe, () => tick)
  const key = names.join('\n')
  useEffect(() => {
    if (!names.length || !c.ready || !c.paired) return
    const nowMs = sec * 1000 + feed.skew
    const stale = !feed.loaded || names.some(n => !feed.items[n]) || names.some(n => feed.items[n].expires > 0 && nowMs >= feed.items[n].expires)
    if (stale) fetchFeed(c)
  }, [c, c.ready, c.paired, key, t, names])
  useEffect(() => c.onCredsChanged(() => fetchFeed(c)), [c])
}

export interface Totp { code: string | null; left: number; period: number; bad: boolean }

function useTotp(name: string): Totp {
  useSyncExternalStore(subscribe, () => tick)
  const it = feed.items[name]
  if (!it) return { code: null, left: 0, period: 30, bad: false }
  if (it.code === null) return { code: null, left: 0, period: it.period, bad: true }
  const left = Math.ceil((it.expires - (sec * 1000 + feed.skew)) / 1000)
  // sudah lewat batasnya dan belum diganti: tunggu pengambilan berikutnya, jangan tampilkan kode basi
  return left > 0 ? { code: it.code, left: Math.min(left, it.period), period: it.period, bad: false } : { code: null, left: 0, period: it.period, bad: false }
}

export const groupCode = (code: string) => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : `${code.slice(0, 4)} ${code.slice(4)}`)

// satu baris di daftar kode: ikon salin menyalin kodenya, area lain membuka detail grup
export function TotpRow({ name, onCopy, onOpen }: { name: string; onCopy: (code: string) => void; onOpen: () => void }) {
  const t = useTotp(name)
  const low = t.left <= 5
  return (
    <div
      role="button"
      tabIndex={0}
      className="iv-totp-row"
      onClick={onOpen}
      onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen() } }}
    >
      <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="shield" s={16} /></span>
      <span className="iv-totp-row-name">{name}</span>
      {t.bad ? <span className="iv-totp-row-code bad">seed tidak valid</span> : (
        <span className={`iv-totp-row-code${low ? ' low' : ''}`}>{t.code ? groupCode(t.code) : '··· ···'}</span>
      )}
      <span className={`iv-totp-row-left${low ? ' low' : ''}`}>{t.bad ? '' : `${t.left}s`}</span>
      <button
        className="iv-icon-btn"
        title="Salin kode"
        disabled={!t.code}
        onClick={e => { e.stopPropagation(); if (t.code) onCopy(t.code) }}
      >
        <I n="copy" s={15} />
      </button>
    </div>
  )
}

// kartu besar di halaman grup
export function TotpCard({ name, onCopy }: { name: string; onCopy: (code: string) => void }) {
  const t = useTotp(name)
  if (t.bad) return <div className="iv-totp-card"><span className="iv-folder-err" style={{ margin: 0 }}>Isi SEED bukan seed TOTP yang valid. Pakai kode base32 atau alamat otpauth://totp/…</span></div>
  return (
    <div className="iv-totp-card">
      <button className={`iv-totp-code${t.left <= 5 ? ' low' : ''}`} disabled={!t.code} onClick={() => t.code && onCopy(t.code)} title="Klik untuk menyalin">
        {t.code ? groupCode(t.code) : '······'}
      </button>
      <div className="iv-totp-meta">
        <div className="iv-totp-bar"><span className={t.left <= 5 ? 'low' : ''} style={{ width: `${(t.left / t.period) * 100}%` }} /></div>
        <span>{t.left} detik</span>
      </div>
    </div>
  )
}
