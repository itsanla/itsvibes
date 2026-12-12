import { router, useGlobalSearchParams, usePathname } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import type { TermSession } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { shortPath } from '../lib/format'
import { Dialog, I, setUI } from './ui'

// Tab Terminal di sidebar: daftar sesi terminal seperti daftar sesi chat. Tiap sesi = satu shell di Bima yang mengingat folder
// terakhirnya, jadi tidak perlu cd lagi. Sesi baru dimulai di ~. Isinya tampil di area utama (TermView, rute /terminal?id=).

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export const termUrl = (id: string) => `/terminal?id=${encodeURIComponent(id)}`

export async function newTerminal(c: ReturnType<typeof useClient>, cwd?: string) {
  try {
    const t = await c.newTerm(cwd)
    if (t) router.push(termUrl(t.id))
  } catch (e) {
    c.showToast(errText(e))
  }
}

export default function TerminalPanel() {
  const c = useClient()
  const onTerm = usePathname() === '/terminal'
  const active = useGlobalSearchParams<{ id?: string }>().id
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [del, setDel] = useState<TermSession | null>(null)
  const cancelled = useRef(false)
  useEffect(() => {
    void c.loadTerms()
  }, [c, active])

  const needle = q.trim().toLowerCase()
  const list = (c.terms ?? []).filter(t => !needle || t.name.toLowerCase().includes(needle) || t.cwd.toLowerCase().includes(needle))
  const commit = (t: TermSession) => {
    const name = draft.trim()
    setEditing(null)
    if (!cancelled.current && name && name !== t.name) c.renameTerm(t.id, name).catch(e => c.showToast(errText(e)))
    cancelled.current = false
  }
  const remove = (t: TermSession) => {
    setDel(null)
    c.deleteTerm(t.id).then(l => {
      if (onTerm && active === t.id) router.replace(l[0] ? termUrl(l[0].id) : '/terminal')
    }, e => c.showToast(errText(e)))
  }

  return (
    <>
      <button className="iv-new" onClick={() => void newTerminal(c)} disabled={!c.terminalEnabled && !!c.terms}>
        <I n="plus" s={18} w={2.4} /> Terminal baru <span className="iv-kbd">di ~</span>
      </button>
      <label className="iv-search">
        <I n="search" s={16} />
        <input placeholder="Cari terminal atau folder" value={q} onChange={e => setQ(e.target.value)} />
        {q ? <button className="iv-icon-btn" style={{ width: 22, height: 22 }} onClick={() => setQ('')}><I n="close" s={14} /></button> : null}
      </label>
      <div className="iv-list">
        {c.termsErr ? <div className="iv-tree-note err" style={{ display: 'block', padding: '10px', lineHeight: 1.5 }}>{c.termsErr}</div> : null}
        {c.terms && !c.terminalEnabled ? (
          <div className="iv-tree-note" style={{ display: 'block', padding: '10px', lineHeight: 1.5 }}>
            Terminal masih mati di server. <button className="iv-btn-mini" onClick={() => setUI({ settings: true })}>Buka Pengaturan</button>
          </div>
        ) : null}
        {!c.terms && !c.termsErr ? <div className="iv-tree-note"><span className="iv-spin" /> Memuat…</div> : null}
        {list.map(t => (
          <div
            key={t.id}
            role="button"
            tabIndex={0}
            className={`iv-item${onTerm && active === t.id ? ' active' : ''}`}
            onClick={() => router.push(termUrl(t.id))}
            onKeyDown={e => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault()
                router.push(termUrl(t.id))
              }
            }}
            onDoubleClick={() => {
              setDraft(t.name)
              setEditing(t.id)
            }}
          >
            <span className="iv-term-ico"><I n="terminal" s={16} /></span>
            <div className="iv-item-main">
              {editing === t.id ? (
                <input
                  className="iv-item-edit"
                  autoFocus
                  value={draft}
                  maxLength={60}
                  onChange={e => setDraft(e.target.value)}
                  onClick={e => e.stopPropagation()}
                  onFocus={e => e.currentTarget.select()}
                  onBlur={() => commit(t)}
                  onKeyDown={e => {
                    e.stopPropagation()
                    if (e.key === 'Enter') commit(t)
                    else if (e.key === 'Escape') {
                      cancelled.current = true
                      setEditing(null)
                    }
                  }}
                />
              ) : <div className="iv-item-title">{t.name}</div>}
              <div className="iv-item-sub" title={t.cwd}>{shortPath(t.cwd)}</div>
            </div>
            {t.live ? <span className="iv-dot ok" title="Shell sedang hidup" /> : null}
            {editing === t.id ? null : (
              <>
                <button className="iv-item-rename" title="Ubah nama" onClick={e => {
                  e.stopPropagation()
                  setDraft(t.name)
                  setEditing(t.id)
                }}><I n="pencil" s={14} /></button>
                <button className="iv-item-rename" title="Hapus sesi terminal" onClick={e => {
                  e.stopPropagation()
                  setDel(t)
                }}><I n="trash" s={14} /></button>
              </>
            )}
          </div>
        ))}
        {c.terms && !list.length && needle ? <div className="iv-group" style={{ textAlign: 'center', textTransform: 'none', fontSize: 13 }}>Tidak ada terminal</div> : null}
      </div>
      {del ? (
        <Dialog title={`Hapus terminal ${del.name}?`} width={440} onClose={() => setDel(null)}>
          <p style={{ margin: '0 0 16px', color: 'var(--dim)' }}>Shell-nya dihentikan (proses yang masih berjalan di dalamnya ikut berhenti) dan sesi ini hilang dari daftar. Berkas di {shortPath(del.cwd)} tidak tersentuh.</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button className="iv-btn" onClick={() => setDel(null)}>Batal</button>
            <button className="iv-btn danger" onClick={() => remove(del)}>Hapus</button>
          </div>
        </Dialog>
      ) : null}
    </>
  )
}
