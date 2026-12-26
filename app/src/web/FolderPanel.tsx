import { useGlobalSearchParams, usePathname } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import type { FolderShortcut } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { shortPath } from '../lib/format'
import { RowMenu, errText, openFolder, sessionHere } from './FolderParts'
import { openCode } from './project'
import { I, copyText } from './ui'

// Mode Folder di sidebar: hanya daftar pintasan folder (tersimpan di Bima, sama di semua perangkat).
// Isi folder dan berkasnya tampil di area utama (FolderView), seperti drive. Pintasan berformat kode membuka mode Kode (CodePanel dan CodeView).

export default function FolderPanel() {
  const c = useClient()
  const [list, setList] = useState<FolderShortcut[] | null>(null)
  const [err, setErr] = useState('')
  const [missing, setMissing] = useState(false) // server lama tanpa /api/folders (belum di-restart)
  const [tick, setTick] = useState(0)
  const [adding, setAdding] = useState(false)
  const [addPath, setAddPath] = useState('')
  const [addLabel, setAddLabel] = useState('')
  const [addErr, setAddErr] = useState('')
  const [dirs, setDirs] = useState<string[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const cancelled = useRef(false)
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  // pintasan yang sedang dibuka di area utama: yang paling dalam di antara yang memuat folder itu
  const onFolder = usePathname() === '/folder'
  const here = useGlobalSearchParams<{ path?: string }>().path
  const active = !onFolder || !here ? undefined : (list ?? []).filter(s => here === s.path || here.startsWith(s.path.endsWith('/') ? s.path : `${s.path}/`)).sort((a, b) => b.path.length - a.path.length)[0]?.id

  useEffect(() => {
    let dead = false
    c.folders().then(
      l => {
        if (dead) return
        setList(l)
        setErr('')
      },
      e => {
        if (dead) return
        if ((e as { status?: number }).status === 404) setMissing(true)
        else setErr(errText(e))
      },
    )
    return () => {
      dead = true
    }
  }, [c, tick])

  const fail = (e: unknown) => c.showToast(errText(e))

  const submitAdd = () => {
    if (!addPath.trim()) return
    setAddErr('')
    c.addFolder(addPath.trim(), addLabel.trim() || undefined).then(
      l => {
        setList(l)
        setAdding(false)
        setAddPath('')
        setAddLabel('')
      },
      e => setAddErr(errText(e)),
    )
  }
  const commitRename = (s: FolderShortcut) => {
    const t = draft.trim()
    setEditing(null)
    if (!cancelled.current && t && t !== s.label) c.renameFolder(s.id, t).then(setList, fail)
    cancelled.current = false
  }
  const reorder = (ids: string[]) => {
    if (!list) return
    setList(ids.flatMap(id => list.find(s => s.id === id) ?? []))
    c.orderFolders(ids).then(setList, fail)
  }
  const move = (id: string, by: number) => {
    const ids = (list ?? []).map(s => s.id)
    const i = ids.indexOf(id)
    const j = i + by
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    reorder(ids)
  }
  const drop = (target: string) => {
    if (!drag || drag === target || !list) return
    const ids = list.map(s => s.id).filter(id => id !== drag)
    const from = list.findIndex(s => s.id === drag)
    const to = list.findIndex(s => s.id === target)
    ids.splice(ids.indexOf(target) + (from < to ? 1 : 0), 0, drag)
    reorder(ids)
  }

  const openShortcut = (s: FolderShortcut) => (s.code ? openCode(s.path) : openFolder(s.path))

  if (missing) {
    return (
      <div className="iv-list">
        <div className="iv-tree-note" style={{ display: 'block', padding: '16px 10px', lineHeight: 1.55 }}>
          Server Bima belum mengenal mode Folder. Jalankan <code>systemctl --user restart itsvibes</code> di Bima, lalu muat ulang halaman ini.
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="iv-folder-bar">
        <button className="iv-btn-mini" onClick={() => {
          setAdding(!adding)
          setAddErr('')
          if (!adding) c.cwds().then(setDirs, () => undefined)
        }}><I n="plus" s={15} w={2.2} /> Tambah folder</button>
        <div className="iv-spacer" />
        <button className="iv-icon-btn" onClick={() => setTick(t => t + 1)} title="Muat ulang pintasan"><I n="refresh" s={16} /></button>
      </div>
      {adding ? (
        <form className="iv-folder-add" onSubmit={e => { e.preventDefault(); submitAdd() }} onKeyDown={e => e.key === 'Escape' && setAdding(false)}>
          <input autoFocus list="iv-folder-dirs" placeholder="/Data_A/project/... atau ~/..." value={addPath} onChange={e => setAddPath(e.target.value)} />
          <datalist id="iv-folder-dirs">{dirs.map(d => <option key={d} value={d} />)}</datalist>
          <input placeholder="Nama (opsional), misalnya POC Hypernet" value={addLabel} maxLength={60} onChange={e => setAddLabel(e.target.value)} />
          {addErr ? <div className="iv-folder-err">{addErr}</div> : null}
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
            <button type="button" className="iv-btn-mini" onClick={() => setAdding(false)}>Batal</button>
            <button type="submit" className="iv-btn-mini primary" disabled={!addPath.trim()}>Tambah</button>
          </div>
        </form>
      ) : null}
      <div className="iv-list iv-tree">
        {err ? <div className="iv-tree-note err">{err}</div> : null}
        {!list && !err ? <div className="iv-tree-note"><span className="iv-spin" /> Memuat…</div> : null}
        {list && !list.length ? <div className="iv-tree-note" style={{ padding: '12px 10px' }}>Belum ada pintasan. Tambahkan folder proyek lewat tombol Tambah folder.</div> : null}
        {list?.map((s, i) => (
          <div key={s.id} className={`iv-short-wrap${over === s.id && drag && drag !== s.id ? ' over' : ''}`}>
            <div
              role="button"
              tabIndex={0}
              className={`iv-tree-row iv-short${drag === s.id ? ' dragging' : ''}${active === s.id ? ' active' : ''}`}
              title={s.path}
              draggable={editing !== s.id}
              onDragStart={e => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', s.path)
                setDrag(s.id)
              }}
              onDragOver={e => {
                if (!drag) return
                e.preventDefault()
                setOver(s.id)
              }}
              onDragLeave={() => setOver(o => (o === s.id ? null : o))}
              onDrop={e => {
                e.preventDefault()
                drop(s.id)
                setOver(null)
              }}
              onDragEnd={() => {
                setDrag(null)
                setOver(null)
              }}
              onClick={() => openShortcut(s)}
              onDoubleClick={() => {
                setDraft(s.label)
                setEditing(s.id)
              }}
              onKeyDown={e => {
                if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault()
                  openShortcut(s)
                }
              }}
            >
              <span className="iv-tree-ico" style={{ color: 'var(--accent)', marginLeft: 6 }}><I n={s.code ? 'code' : 'folder'} s={16} /></span>
              <span className="iv-tree-name">
                {editing === s.id ? (
                  <input
                    className="iv-item-edit"
                    autoFocus
                    value={draft}
                    maxLength={60}
                    onChange={e => setDraft(e.target.value)}
                    onClick={e => e.stopPropagation()}
                    onDoubleClick={e => e.stopPropagation()}
                    onFocus={e => e.currentTarget.select()}
                    onBlur={() => commitRename(s)}
                    onKeyDown={e => {
                      e.stopPropagation()
                      if (e.key === 'Enter') commitRename(s)
                      else if (e.key === 'Escape') {
                        cancelled.current = true
                        setEditing(null)
                      }
                    }}
                  />
                ) : (
                  <>
                    <span className="iv-short-label">{s.label}</span>
                    <span className="iv-short-path">{shortPath(s.path)}</span>
                  </>
                )}
              </span>
              {editing === s.id ? null : (
                <RowMenu>
                  {close => (
                    <>
                      <button className="iv-pop-item" onClick={() => { sessionHere(s.path); close() }}><span><span className="n">Buka sesi di sini</span><small>{shortPath(s.path)}</small></span></button>
                      <button className="iv-pop-item" onClick={() => { setDraft(s.label); setEditing(s.id); close() }}><span className="n">Ubah nama</span></button>
                      <button className="iv-pop-item" onClick={() => { close(); c.formatFolder(s.id, !s.code).then(setList, fail) }}>
                        <span><span className="n">{s.code ? 'Ubah ke format folder' : 'Ubah ke format kode'}</span><small>{s.code ? 'Dibuka sebagai isi folder biasa' : 'Dibuka dengan pohon berkas dan editor'}</small></span>
                      </button>
                      {i > 0 ? <button className="iv-pop-item" onClick={() => { move(s.id, -1); close() }}><span className="n">Pindah ke atas</span></button> : null}
                      {i < list.length - 1 ? <button className="iv-pop-item" onClick={() => { move(s.id, 1); close() }}><span className="n">Pindah ke bawah</span></button> : null}
                      <button className="iv-pop-item" onClick={() => { copyText(s.path); c.showToast('Path disalin'); close() }}><span className="n">Salin path</span></button>
                      <hr />
                      <button className="iv-pop-item" style={{ color: 'var(--err)' }} onClick={() => {
                        close()
                        c.removeFolder(s.id).then(l => { setList(l); c.showToast('Pintasan dihapus, folder di Bima tidak tersentuh') }, fail)
                      }}><span><span className="n">Hapus pintasan</span><small>Hanya dari daftar ini</small></span></button>
                    </>
                  )}
                </RowMenu>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
