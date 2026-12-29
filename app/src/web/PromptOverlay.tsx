import { useEffect, useRef, useState } from 'react'
import type { PromptItem, PromptList } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { fullTime } from '../lib/format'
import { splitMatch } from '../lib/search'
import { focusComposer } from './nav'
import { findPrompts, insertPrompt, removePrompt } from './promptStore'
import { I, setUI } from './ui'

const KIND: Record<PromptItem['kind'], string> = { sent: 'Terkirim', draft: 'Draf', old: 'Belum terkirim' }

// potongan di sekitar kata yang dicari, supaya kecocokan di tengah prompt panjang tetap terlihat
function excerpt(text: string, q: string): string {
  const t = text.trim()
  const i = q ? t.toLowerCase().indexOf(q.toLowerCase()) : -1
  const from = i > 160 ? i - 80 : 0
  return `${from ? '…' : ''}${t.slice(from, from + 600)}`
}

// Riwayat prompt (Alt+Shift+panah atas): yang terkirim, draf, dan tulisan yang sempat terhapus dari semua sesi.
// Enter atau klik memasukkannya ke kolom ketik tanpa mengirim.
export default function PromptOverlay() {
  const c = useClient()
  const [q, setQ] = useState('')
  const [res, setRes] = useState<(PromptList & { local?: boolean; q: string }) | null>(null)
  const [sel, setSel] = useState(0)
  const [ask, setAsk] = useState<string | null>(null) // id entri yang menunggu klik hapus kedua
  const [tick, setTick] = useState(0)
  const body = useRef<HTMLDivElement>(null)
  const close = () => {
    setUI({ prompts: false })
    if (document.getElementById('iv-composer')) focusComposer(c)
  }

  useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      void findPrompts(q).then(r => {
        if (!live) return
        setRes({ ...r, q: q.trim() })
        setSel(s => Math.min(s, Math.max(0, r.items.length - 1)))
      })
    }, q ? 180 : 0)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [q, tick])

  useEffect(() => {
    body.current?.querySelector('.iv-ph.on')?.scrollIntoView({ block: 'nearest' })
  }, [sel, res])

  const items = res?.items ?? []
  const pick = (x?: PromptItem) => {
    if (!x) return
    setUI({ prompts: false })
    insertPrompt(x.text)
    focusComposer(c)
  }
  const remove = (x: PromptItem) => {
    if (ask !== x.id) return setAsk(x.id)
    setAsk(null)
    removePrompt(x.text).then(() => setTick(t => t + 1), e => c.showToast(e instanceof Error ? e.message : String(e)))
  }
  const where = (x: PromptItem) => (x.session === 'new' ? 'Sesi baru' : x.session ? c.sessions.find(s => s.id === x.session)?.title ?? 'Sesi lain' : '')
  const when = (x: PromptItem) => (x.at > 1e12 ? fullTime(new Date(x.at).toISOString()) : 'sebelum dicadangkan')

  return (
    <div className="iv-scrim" onMouseDown={e => e.target === e.currentTarget && close()}>
      <div
        className="iv-search-panel"
        role="dialog"
        aria-label="Riwayat prompt"
        onKeyDown={e => {
          const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'PageDown' ? 6 : e.key === 'PageUp' ? -6 : 0
          if (e.key === 'Escape') {
            e.preventDefault()
            close()
          } else if (step) {
            e.preventDefault()
            setSel(s => Math.max(0, Math.min(items.length - 1, s + step)))
          } else if (e.key === 'Enter' && !e.nativeEvent.isComposing && (e.target as HTMLElement).tagName === 'INPUT') {
            e.preventDefault()
            pick(items[sel])
          }
        }}
      >
        <div className="iv-search-head">
          <I n="search" s={18} />
          <input
            autoFocus
            placeholder="Cari prompt yang pernah ditulis di semua sesi"
            value={q}
            onChange={e => {
              setQ(e.target.value)
              setSel(0)
            }}
          />
          <button className="iv-icon-btn" onClick={close} aria-label="Tutup"><I n="close" /></button>
        </div>
        <div className="iv-search-body" ref={body}>
          {!res ? <div className="iv-search-note"><span className="iv-spin" style={{ display: 'inline-block' }} /> Memuat…</div> : null}
          {res?.local ? <div className="iv-search-note err">Cadangan di Bima belum terjangkau. Yang tampil hanya prompt di browser ini.</div> : null}
          {res && !items.length ? <div className="iv-search-note">{res.q ? `"${res.q}" tidak ditemukan` : 'Belum ada prompt tersimpan'}</div> : null}
          {items.map((x, i) => (
            <div key={x.id} className={`iv-ph${i === sel ? ' on' : ''}`} onClick={() => pick(x)}>
              <div className="iv-ph-main">
                <small><b className={x.kind}>{KIND[x.kind]}</b>{[where(x), when(x)].filter(Boolean).map(t => ` · ${t}`).join('')}</small>
                <p>{splitMatch(excerpt(x.text, res?.q ?? ''), res?.q ?? '').map((p, j) => (j % 2 ? <mark key={j}>{p}</mark> : p))}</p>
              </div>
              <button
                className={`iv-ph-del${ask === x.id ? ' ask' : ''}`}
                title="Hapus dari riwayat"
                onClick={e => {
                  e.stopPropagation()
                  remove(x)
                }}
                onBlur={() => setAsk(null)}
              >
                {ask === x.id ? 'Hapus?' : <I n="trash" s={15} />}
              </button>
            </div>
          ))}
          {res && res.total > items.length ? <div className="iv-search-note">Menampilkan {items.length} terbaru dari {res.total}. Ketik kata kunci untuk mencari yang lebih lama.</div> : null}
        </div>
        <div className="iv-ph-foot">↑↓ pilih · Enter masukkan ke kolom ketik · Esc tutup</div>
      </div>
    </div>
  )
}
