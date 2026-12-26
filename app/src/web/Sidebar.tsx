import { router, usePathname } from 'expo-router'
import { type MouseEvent, useMemo, useRef, useState } from 'react'
import type { SessionSummary } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { sessionSub } from '../lib/format'
import CodePanel from './CodePanel'
import CredPanel from './CredPanel'
import FolderPanel from './FolderPanel'
import TerminalPanel from './TerminalPanel'
import { getLast } from './last'
import { codeUrl, lastCodeFile } from './project'
import { Dialog, I, setUI, useUI } from './ui'

function bucket(ms: number): string {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const day = 86_400_000
  if (ms >= today.getTime()) return 'Hari ini'
  if (ms >= today.getTime() - day) return 'Kemarin'
  if (ms >= today.getTime() - 7 * day) return '7 hari terakhir'
  if (ms >= today.getTime() - 30 * day) return '30 hari terakhir'
  return 'Lebih lama'
}

function groupSessions(list: SessionSummary[]): { label: string; items: SessionSummary[] }[] {
  const attention = list.filter(s => s.pending > 0 || s.status === 'waiting')
  const running = list.filter(s => !attention.includes(s) && (s.status === 'running' || s.status === 'starting'))
  const rest = list.filter(s => !attention.includes(s) && !running.includes(s))
  const groups: { label: string; items: SessionSummary[] }[] = []
  if (attention.length) groups.push({ label: 'Perlu jawaban', items: attention })
  if (running.length) groups.push({ label: 'Berjalan', items: running })
  for (const s of rest) {
    const label = bucket(s.lastAt ?? s.mtime)
    const g = groups.find(x => x.label === label)
    if (g) g.items.push(s)
    else groups.push({ label, items: [s] })
  }
  return groups
}

// sesi yang sedang bekerja atau terbuka di terminal tidak bisa dipilih untuk dihapus
const locked = (s: SessionSummary) => s.pending > 0 || s.status === 'running' || s.status === 'starting' || s.status === 'waiting' || s.status === 'terminal'

export function newSession() {
  router.push('/')
  setTimeout(() => document.getElementById('iv-composer')?.focus(), 80)
}

export default function Sidebar() {
  const c = useClient()
  const ui = useUI()
  const active = /^\/session\/([^/]+)/.exec(usePathname())?.[1]
  const [q, setQ] = useState('')
  const [drag, setDrag] = useState(false)
  const [picked, setPicked] = useState<Set<string> | null>(null) // null = bukan mode pilih
  const [confirm, setConfirm] = useState(false)
  const [askRestart, setAskRestart] = useState(false)
  const [editing, setEditing] = useState<string | null>(null) // id sesi yang namanya sedang diubah
  const [draft, setDraft] = useState('')
  const cancelled = useRef(false)
  const startEdit = (id: string, title: string) => {
    if (picked) return
    setDraft(title)
    setEditing(id)
  }
  const commitRename = (id: string, old: string) => {
    const t = draft.trim()
    setEditing(null)
    if (!cancelled.current && t && t !== old) c.rename(id, t)
    cancelled.current = false
  }

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = c.sessions.filter(s => !needle || s.title.toLowerCase().includes(needle) || s.cwd.toLowerCase().includes(needle))
    return groupSessions([...list].sort((a, b) => (b.lastAt ?? b.mtime) - (a.lastAt ?? a.mtime)))
  }, [c.sessions, q])

  const toggle = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }
  const visible = groups.flatMap(g => g.items).filter(s => !locked(s))
  const remove = () => {
    const ids = [...(picked ?? [])]
    c.deleteSessions(ids)
    if (active && ids.includes(active)) router.replace('/')
    setConfirm(false)
    setPicked(null)
  }

  const startResize = (e: MouseEvent) => {
    e.preventDefault()
    setDrag(true)
    document.body.style.userSelect = 'none'
    const move = (ev: globalThis.MouseEvent) => setUI({ sidebarWidth: Math.max(240, Math.min(520, ev.clientX)) })
    const up = () => {
      setDrag(false)
      document.body.style.userSelect = ''
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const conn = c.restarting ? { cls: 'warn', text: 'Memulai ulang…' }
    : c.conn === 'online' ? { cls: 'ok', text: 'Tersambung ke Bima' }
    : c.conn === 'connecting' ? { cls: 'warn', text: 'Menyambung…' }
    : c.conn === 'unauthorized' ? { cls: 'err', text: 'Token tidak berlaku' }
    : { cls: 'err', text: 'Terputus' }
  const notif = c.notifierOn
  // tab Sesi/Folder sekaligus berpindah halaman: ke sesi atau folder yang terakhir dibuka di web ini
  const path = usePathname()
  const showSesi = () => {
    setUI({ sideMode: 'sesi' })
    if (!path.startsWith('/folder') && !path.startsWith('/code') && !path.startsWith('/cred') && !path.startsWith('/terminal')) return
    const id = getLast().chat
    router.push(id && (!c.sessions.length || c.sessions.some(s => s.id === id)) ? `/session/${id}` : '/')
  }
  const showFolder = () => {
    setUI({ sideMode: 'folder' })
    if (path.startsWith('/folder')) return
    const folder = getLast().folder
    router.push(folder ? `/folder?path=${encodeURIComponent(folder)}` : '/folder')
  }
  // tab Kode: project yang terakhir dibuka (ada setelah tombol Project ditekan), berkas terakhirnya ikut dibuka lewat openCode
  const showKode = () => {
    setUI({ sideMode: 'kode' })
    if (!path.startsWith('/code') && ui.codeRoot) router.push(codeUrl(ui.codeRoot, lastCodeFile(ui.codeRoot)))
  }
  const showCred = () => {
    setUI({ sideMode: 'cred' })
    if (!path.startsWith('/cred')) router.push('/cred?new=1')
  }
  // tab Terminal: sesi terminal yang terakhir dipakai (TermView memilihnya sendiri bila ?id= kosong)
  const showTerminal = () => {
    setUI({ sideMode: 'terminal' })
    if (!path.startsWith('/terminal')) router.push('/terminal')
  }
  const folderMode = ui.sideMode !== 'sesi'
  // sesi yang prosesnya hidup (titik di daftar sesi), ditandai di tab Sesi selama mode Folder supaya tidak terlewat
  const live = c.sessions.filter(s => s.pending > 0 || ['running', 'starting', 'waiting', 'idle'].includes(s.status))
  const asking = live.filter(s => s.pending > 0 || s.status === 'waiting').length
  const working = live.filter(s => s.status === 'running' || s.status === 'starting').length
  const liveTitle = [asking ? `${asking} perlu jawaban` : '', working ? `${working} berjalan` : '', live.length - asking - working ? `${live.length - asking - working} siap` : ''].filter(Boolean).join(', ')

  return (
    <aside className="iv-side" style={{ width: ui.sidebarWidth }}>
      <div className="iv-side-head">
        <span className="iv-brand">itsvibes</span>
        <div className="iv-spacer" />
        {folderMode ? null : (
          <>
            <button className="iv-icon-btn" onClick={() => c.refreshSessions()} title="Muat ulang daftar sesi">
              {c.sessionsLoading ? <span className="iv-spin" /> : <I n="refresh" />}
            </button>
            <button className={`iv-icon-btn${picked ? ' on' : ''}`} onClick={() => setPicked(picked ? null : new Set())} title="Pilih sesi untuk dihapus"><I n="trash" /></button>
          </>
        )}
        <button className="iv-icon-btn" onClick={() => setUI({ sidebarOpen: false })} title="Sembunyikan sidebar (Ctrl+B)"><I n="sidebar" /></button>
      </div>
      {/* lima tab: ikon di atas label kecil, supaya tetap lega di sidebar sempit */}
      <div className="iv-tabs iv-tabs5" role="tablist">
        <button role="tab" aria-selected={!folderMode} className={folderMode ? '' : 'on'} onClick={showSesi} title={folderMode && live.length ? liveTitle : 'Sesi'}>
          <I n="chat" s={17} />
          <span>Sesi</span>
          {folderMode && live.length ? <span className={`iv-tab-badge${asking ? ' warn' : working ? ' run' : ''}`}>{live.length}</span> : null}
        </button>
        <button role="tab" aria-selected={ui.sideMode === 'folder'} className={ui.sideMode === 'folder' ? 'on' : ''} onClick={showFolder} title="Folder"><I n="folder" s={17} /><span>Folder</span></button>
        <button role="tab" aria-selected={ui.sideMode === 'kode'} className={ui.sideMode === 'kode' ? 'on' : ''} onClick={showKode} title={ui.codeRoot ?? 'Kode'}><I n="code" s={17} /><span>Kode</span></button>
        <button role="tab" aria-selected={ui.sideMode === 'cred'} className={ui.sideMode === 'cred' ? 'on' : ''} onClick={showCred} title="Cred"><I n="key" s={17} /><span>Cred</span></button>
        <button role="tab" aria-selected={ui.sideMode === 'terminal'} className={ui.sideMode === 'terminal' ? 'on' : ''} onClick={showTerminal} title="Terminal"><I n="terminal" s={17} /><span>Terminal</span></button>
      </div>
      {ui.sideMode === 'folder' ? <FolderPanel /> : ui.sideMode === 'kode' ? (ui.codeRoot ? <CodePanel /> : <NoProject />) : ui.sideMode === 'cred' ? <CredPanel /> : ui.sideMode === 'terminal' ? <TerminalPanel /> : (<>
      <button className="iv-new" onClick={newSession}>
        <I n="plus" s={18} w={2.4} /> Sesi baru <span className="iv-kbd">Ctrl+Shift+O</span>
      </button>
      <label className="iv-search">
        <I n="search" s={16} />
        <input id="iv-search" placeholder="Cari sesi atau folder" value={q} onChange={e => setQ(e.target.value)} />
        {q ? <button className="iv-icon-btn" style={{ width: 22, height: 22 }} onClick={() => setQ('')}><I n="close" s={14} /></button> : <span className="iv-kbd">Ctrl+K</span>}
      </label>
      <button className="iv-search-adv" onClick={() => setUI({ search: true })}><I n="search" s={13} /> Pencarian lanjutan di isi sesi</button>
      {picked ? (
        <div className="iv-bulk">
          <span>{picked.size} dipilih</span>
          <button onClick={() => setPicked(picked.size === visible.length ? new Set() : new Set(visible.map(s => s.id)))}>Semua</button>
          <button className="del" disabled={!picked.size} onClick={() => setConfirm(true)}>Hapus</button>
          <button onClick={() => setPicked(null)}>Batal</button>
        </div>
      ) : null}
      <div className="iv-list">
        {groups.map(g => (
          <div key={g.label}>
            <div className="iv-group">{g.label}</div>
            {g.items.map(s => (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                className={`iv-item${s.id === active && !picked ? ' active' : ''}`}
                style={picked && locked(s) ? { opacity: 0.45, pointerEvents: 'none' } : undefined}
                onClick={() => (picked ? toggle(s.id) : router.push(`/session/${s.id}`))}
                onKeyDown={e => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    if (picked) toggle(s.id)
                    else router.push(`/session/${s.id}`)
                  }
                }}
                onDoubleClick={() => startEdit(s.id, s.title)}
              >
                {picked ? <span className={`iv-check${picked.has(s.id) ? ' on' : ''}`}>{picked.has(s.id) ? <I n="check" s={13} w={3} c="#1a1a1a" /> : null}</span> : null}
                <div className="iv-item-main">
                  {editing === s.id ? (
                    <input
                      className="iv-item-edit"
                      autoFocus
                      value={draft}
                      maxLength={120}
                      onChange={e => setDraft(e.target.value)}
                      onClick={e => e.stopPropagation()}
                      onDoubleClick={e => e.stopPropagation()}
                      onFocus={e => e.currentTarget.select()}
                      onBlur={() => commitRename(s.id, s.title)}
                      onKeyDown={e => {
                        e.stopPropagation()
                        if (e.key === 'Enter') commitRename(s.id, s.title)
                        else if (e.key === 'Escape') {
                          cancelled.current = true
                          setEditing(null)
                        }
                      }}
                    />
                  ) : <div className="iv-item-title">{s.title}</div>}
                  <div className="iv-item-sub">{sessionSub(s)}</div>
                </div>
                {s.pending > 0 ? <span className="iv-badge">{s.pending}</span>
                  : s.status === 'running' || s.status === 'starting' ? <span className="iv-dot run" title="Berjalan" />
                  : s.status === 'waiting' ? <span className="iv-dot warn" title="Menunggu kamu" />
                  : s.status === 'terminal' ? <span className="iv-tag">terminal</span>
                  : s.status === 'idle' ? <span className="iv-dot ok" title="Siap" /> : null}
                {picked || editing === s.id ? null : (
                  <button className="iv-item-rename" title="Ubah nama sesi" onClick={e => {
                    e.stopPropagation()
                    startEdit(s.id, s.title)
                  }}><I n="pencil" s={14} /></button>
                )}
              </div>
            ))}
          </div>
        ))}
        {!groups.length ? <div className="iv-group" style={{ textAlign: 'center', textTransform: 'none', fontSize: 13 }}>{c.sessionsLoading ? 'Memuat…' : 'Tidak ada sesi'}</div> : null}
      </div>
      </>)}
      <div className="iv-side-foot">
        {c.conn === 'online' && !c.restarting ? (
          <div className="iv-grow">
            <button className="iv-restart" title="Tersambung ke Bima. Klik untuk merestart server itsvibes" onClick={() => setAskRestart(true)}>
              <span className="iv-dot ok" />Restart server
            </button>
          </div>
        ) : (
          <>
            <span className={`iv-dot ${conn.cls}`} />
            <span className="iv-grow" title={conn.text}>{conn.text}</span>
          </>
        )}
        <button className={`iv-icon-btn${notif ? ' on' : ''}`} title={notif ? 'Notifikasi aktif, klik untuk mematikan' : 'Notifikasi mati, klik untuk menyalakan'} onClick={() => {
          void c.setNotifier(!notif)
          c.showToast(notif ? 'Notifikasi dimatikan' : 'Notifikasi aktif')
        }}>
          <I n="bell" c={notif ? 'var(--ok)' : undefined} />
        </button>
        <button className="iv-icon-btn" title="Pengaturan" onClick={() => setUI({ settings: true })}><I n="gear" /></button>
      </div>
      <div className={`iv-resizer${drag ? ' drag' : ''}`} onMouseDown={startResize} />
      {askRestart ? (
        <Dialog title="Restart server itsvibes?" width={440} onClose={() => setAskRestart(false)}>
          <p style={{ margin: '0 0 16px', color: 'var(--dim)' }}>
            {asking + working ? <><b>{asking + working} sesi sedang bekerja</b> dan akan terhenti. </> : 'Tidak ada sesi yang sedang bekerja. '}
            Riwayat tetap aman, dan sesi berlanjut saat Anda mengirim pesan berikutnya. Halaman ini tersambung lagi sendiri.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button className="iv-btn" onClick={() => setAskRestart(false)}>Batal</button>
            <button className="iv-btn primary" onClick={() => {
              setAskRestart(false)
              c.restartServer().catch(e => c.showToast(e instanceof Error ? e.message : String(e)))
            }}>Restart</button>
          </div>
        </Dialog>
      ) : null}
      {confirm ? (
        <Dialog title={`Hapus ${picked?.size ?? 0} sesi?`} width={440} onClose={() => setConfirm(false)}>
          <p style={{ margin: '0 0 16px', color: 'var(--dim)' }}>Berkas JSONL sesi ini dihapus permanen dari ~/.claude di Bima dan tidak bisa dikembalikan.</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button className="iv-btn" onClick={() => setConfirm(false)}>Batal</button>
            <button className="iv-btn danger" onClick={remove}>Hapus permanen</button>
          </div>
        </Dialog>
      ) : null}
    </aside>
  )
}

// tab Kode sebelum ada project yang dibuka
function NoProject() {
  return (
    <div className="iv-list">
      <div className="iv-tree-note" style={{ display: 'block', padding: '12px 10px', lineHeight: 1.55 }}>
        Belum ada project. Buka lewat tombol Project di kolom ketik sesi, atau dari menu folder di tab Folder.
      </div>
    </div>
  )
}
