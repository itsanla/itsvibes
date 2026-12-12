import { groupCode, useTotp } from '../lib/totp'
import { I } from './ui'

// Kode TOTP berjalan untuk grup berjenis TOTP; umpan dan hitung mundurnya di lib/totp.ts (dipakai juga di HP).
export { useTotpFeed } from '../lib/totp'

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
