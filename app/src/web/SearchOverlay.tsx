import { router } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SearchResult, SearchSession } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { KIND_LABEL, byDay, clock, splitMatch } from '../lib/search'
import { I, setUI } from './ui'

// Pencarian lanjutan (overlay): mencari kata di isi semua sesi. Hasil per sesi, lalu per tanggal; klik satu pesan membuka
// sesinya tepat di pesan itu.
export default function SearchOverlay() {
  const c = useClient()
  const [q, setQ] = useState('')
  const [res, setRes] = useState<SearchResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const close = () => setUI({ search: false })

  useEffect(() => {
    input.current?.focus()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])

  const run = () => {
    const term = q.trim()
    if (term.length < 2) return setErr('Kata kunci minimal 2 huruf')
    setErr('')
    setBusy(true)
    c.search(term).then(setRes, e => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false))
  }

  return (
    <div className="iv-scrim" onMouseDown={e => e.target === e.currentTarget && close()}>
      <div className="iv-search-panel" role="dialog" aria-label="Pencarian lanjutan">
        <div className="iv-search-head">
          <I n="search" s={18} />
          <input
            ref={input}
            placeholder="Cari di isi semua sesi, misalnya: bima"
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && run()}
          />
          <button className="iv-btn" onClick={run} disabled={busy}>{busy ? <span className="iv-spin" /> : 'Cari'}</button>
          <button className="iv-icon-btn" onClick={close} aria-label="Tutup"><I n="close" /></button>
        </div>
        <div className="iv-search-body">
          {err ? <div className="iv-search-note err">{err}</div> : null}
          {!res && !busy && !err ? <div className="iv-search-note">Mencari di pesan kamu, jawaban Claude, serta input dan hasil tool di semua sesi.</div> : null}
          {res ? (
            <div className="iv-search-note">
              {res.total ? `"${res.q}" muncul ${res.total} kali di ${res.sessions.length} sesi` : `"${res.q}" tidak ditemukan`} · {(res.ms / 1000).toFixed(1)} dtk
              {res.truncated ? ' · hasil dipotong' : ''}
            </div>
          ) : null}
          {res?.sessions.map(s => <SessionHits key={s.id} s={s} q={res.q} onOpen={close} />)}
        </div>
      </div>
    </div>
  )
}

function SessionHits({ s, q, onOpen }: { s: SearchSession; q: string; onOpen: () => void }) {
  const c = useClient()
  const days = useMemo(() => byDay(s.hits), [s.hits])
  const [open, setOpen] = useState<string | null>(null)
  return (
    <div className="iv-sr">
      <div className="iv-sr-head">
        <span className="t">{s.title}</span>
        <span className="n">{s.count} kali</span>
      </div>
      {days.map(d => (
        <div key={d.day}>
          <button className="iv-sr-day" onClick={() => setOpen(open === d.day ? null : d.day)}>
            <I n={open === d.day ? 'chevronDown' : 'chevronRight'} s={14} />
            <span>{d.day}</span>
            <small>{d.count} kali</small>
          </button>
          {open === d.day
            ? d.hits.map(h => (
                <button
                  key={h.target + h.offset}
                  className="iv-sr-hit"
                  onClick={() => {
                    c.jumpTo(s.id, h.offset, h.target, q)
                    router.push(`/session/${s.id}`)
                    onOpen()
                  }}
                >
                  <small>{clock(h.ts)} · {KIND_LABEL[h.kind]}{h.count > 1 ? ` · ${h.count}×` : ''}</small>
                  <span>{splitMatch(h.snippet, q).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</span>
                </button>
              ))
            : null}
        </div>
      ))}
      {s.hits.length < s.messages ? <div className="iv-search-note">Ditampilkan {s.hits.length} dari {s.messages} pesan yang cocok (yang terbaru).</div> : null}
    </div>
  )
}
