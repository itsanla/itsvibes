import { router, useGlobalSearchParams } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { TreeListing } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { shortPath } from '../lib/format'
import { GitMark, errText, join, openFolder, sessionHere } from './FolderParts'
import { codeUrl, leaveCode } from './project'
import { I, copyText, setUI, useContextMenu, useUI } from './ui'

// Mode Kode di sidebar: hanya pohon berkas project, seperti panel Explorer di VS Code. Isi berkas tampil di area utama (CodeView).
// Satu folder dimuat saat dibuka; berkas yang dipilih ada di ?file=.

type Node = TreeListing | string // string = pesan galat

export default function CodePanel() {
  const c = useClient()
  const root = useUI().codeRoot
  const file = useGlobalSearchParams<{ file?: string }>().file
  const [all, setAll] = useState(false)
  const [tick, setTick] = useState(0)
  const [nodes, setNodes] = useState<Record<string, Node>>({})
  const [open, setOpen] = useState<Set<string>>(new Set())
  const asked = useRef(new Set<string>()) // folder yang sudah diminta pada muatan ini, supaya tidak diminta dua kali
  const seen = useRef(tick)

  const load = useCallback((dir: string, fresh = false) => {
    if (asked.current.has(dir)) return
    asked.current.add(dir)
    c.tree(dir, all, fresh).then(
      d => setNodes(n => ({ ...n, [dir]: d })),
      e => setNodes(n => ({ ...n, [dir]: errText(e) })),
    )
  }, [c, all])

  // ganti project, atau tombol muat ulang / tampilkan semua: pohon dimuat dari awal, folder yang terbuka ikut dimuat lagi
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => {
    if (!root) return
    const fresh = seen.current !== tick
    seen.current = tick
    asked.current = new Set()
    setNodes({})
    load(root, fresh)
    for (const d of openRef.current) load(d, fresh)
  }, [root, all, tick, load])
  useEffect(() => {
    setOpen(new Set())
  }, [root])

  // berkas yang dibuka (lewat URL atau tab) membuka folder induknya di pohon
  useEffect(() => {
    if (!root || !file || !file.startsWith(`${root.replace(/\/+$/, '')}/`)) return
    const base = root.replace(/\/+$/, '')
    const parts = file.slice(base.length + 1).split('/').slice(0, -1)
    const dirs: string[] = []
    let at = base
    for (const p of parts) {
      at = `${at}/${p}`
      dirs.push(at)
    }
    if (!dirs.length) return
    setOpen(o => new Set([...o, ...dirs]))
    for (const d of dirs) load(d)
  }, [root, file, load])

  const toggle = (dir: string) => {
    const next = new Set(open)
    if (next.has(dir)) next.delete(dir)
    else {
      next.add(dir)
      load(dir)
    }
    setOpen(next)
  }

  const { ctx, menu } = useContextMenu()
  const entryMenu = (p: string, dir: boolean) => (close: () => void) => (
    <>
      <button className="iv-pop-item" onClick={() => { close(); if (dir) toggle(p); else router.push(codeUrl(root!, p)) }}><span><span className="n">{dir ? (open.has(p) ? 'Tutup folder' : 'Buka folder') : 'Buka'}</span><small>{shortPath(p)}</small></span></button>
      {dir ? (
        <>
          <button className="iv-pop-item" onClick={() => { close(); setUI({ sideMode: 'folder' }); openFolder(p) }}><span className="n">Lihat di Folder</span></button>
          <button className="iv-pop-item" onClick={() => { close(); sessionHere(p) }}><span className="n">Buka sesi di sini</span></button>
          {c.terminalEnabled ? <button className="iv-pop-item" onClick={() => { close(); setUI({ terminal: p }) }}><span className="n">Buka terminal di sini</span></button> : null}
        </>
      ) : null}
      <button className="iv-pop-item" onClick={() => { copyText(p); c.showToast('Path disalin'); close() }}><span className="n">Salin path</span></button>
    </>
  )

  const rows = (dir: string, depth: number): React.ReactNode => {
    const n = nodes[dir]
    if (n === undefined) return <div className="iv-tree-note" style={{ paddingLeft: 12 + depth * 14 }}><span className="iv-spin" /> Memuat…</div>
    if (typeof n === 'string') return <div className="iv-tree-note err" style={{ paddingLeft: 12 + depth * 14 }}>{n}</div>
    const list = [...n.entries].sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name.localeCompare(b.name, 'id', { numeric: true, sensitivity: 'base' })))
    return (
      <>
        {list.map(e => {
          const p = join(dir, e.name)
          const isOpen = open.has(p)
          return (
            <div key={e.name}>
              <div
                role="button"
                tabIndex={0}
                className={`iv-tree-row iv-code-row${e.hidden ? ' dim' : ''}${!e.dir && file === p ? ' active' : ''}`}
                style={{ paddingLeft: 6 + depth * 14 }}
                title={p}
                onContextMenu={ctx(entryMenu(p, e.dir))}
                onClick={() => (e.dir ? toggle(p) : router.push(codeUrl(root!, p)))}
                onKeyDown={k => {
                  if (k.target === k.currentTarget && (k.key === 'Enter' || k.key === ' ')) {
                    k.preventDefault()
                    if (e.dir) toggle(p)
                    else router.push(codeUrl(root!, p))
                  }
                }}
              >
                <span className="iv-tree-ico" style={{ width: 14 }}>{e.dir ? <I n={isOpen ? 'chevronDown' : 'chevronRight'} s={14} /> : null}</span>
                <span className="iv-tree-ico" style={e.dir ? { color: 'var(--accent)' } : undefined}><I n={e.dir ? 'folder' : 'file'} s={15} /></span>
                <span className="iv-tree-name">{e.name}{e.link ? <span className="iv-tree-link"> ↗</span> : null}</span>
                <GitMark code={e.git} />
              </div>
              {e.dir && isOpen ? rows(p, depth + 1) : null}
            </div>
          )
        })}
        {!list.length ? <div className="iv-tree-note" style={{ paddingLeft: 12 + depth * 14 }}>Folder kosong</div> : null}
        {depth === 0 && n.truncated ? <div className="iv-tree-note">{n.truncated} item lagi tidak ditampilkan</div> : null}
      </>
    )
  }

  if (!root) {
    return <div className="iv-list"><div className="iv-tree-note" style={{ display: 'block', padding: '16px 10px' }}>Belum ada project. Buka pintasan berformat kode di tab Folder, atau hubungkan path project dari menu titik tiga di kolom ketik sebuah sesi.</div></div>
  }
  return (
    <>
      <div className="iv-folder-bar" style={{ marginBottom: 8 }}><button className="iv-btn-mini" onClick={() => leaveCode(root)}><I n="arrowLeft" s={14} /> Kembali ke folder</button></div>
      <div className="iv-folder-bar">
        <div className="iv-code-root" title={root}>
          <b>{root.replace(/\/+$/, '').split('/').pop() || '/'}</b>
          <small>{shortPath(root)}</small>
        </div>
        <div className="iv-spacer" />
        <button className={`iv-icon-btn${all ? ' on' : ''}`} onClick={() => setAll(!all)} title={all ? 'Sembunyikan berkas tersembunyi dan node_modules' : 'Tampilkan berkas tersembunyi dan node_modules'}><I n="eye" s={16} /></button>
        <button className="iv-icon-btn" onClick={() => setTick(t => t + 1)} title="Muat ulang pohon berkas"><I n="refresh" s={16} /></button>
      </div>
      <div className="iv-list iv-tree">{rows(root, 0)}</div>
      {menu}
    </>
  )
}
