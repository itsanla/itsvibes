import { useEffect, useState } from 'react'
import type { FolderShortcut, TreeListing } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { errText, join } from './FolderParts'
import { I } from './ui'

// Pemilih folder tanpa mengetik: pintasan di atas, lalu telusuri folder dengan klik. Hanya folder yang tampil.
export default function DirPicker({ start, onPick, onError }: { start: string; onPick: (dir: string) => void; onError: (msg: string) => void }) {
  const c = useClient()
  const [dir, setDir] = useState<string>()
  const [list, setList] = useState<TreeListing>()
  const [shortcuts, setShortcuts] = useState<FolderShortcut[]>([])
  const [want, setWant] = useState(start || '~')
  const [loading, setLoading] = useState(true)
  const [home, setHome] = useState('')

  useEffect(() => {
    c.folders().then(setShortcuts, () => undefined)
    c.tree('~', false).then(d => setHome(d.path), () => undefined)
  }, [c])
  useEffect(() => {
    let live = true
    setLoading(true)
    c.tree(want, false).then(
      d => {
        if (!live) return
        setList(d)
        setDir(d.path)
        onError('')
        setLoading(false)
      },
      e => {
        if (!live) return
        onError(errText(e))
        setLoading(false)
        // folder awal tidak bisa dibuka (mis. sudah dihapus): mulai dari home
        if (!list) setWant('~')
      },
    )
    return () => { live = false }
  }, [c, want])

  const parts = (dir ?? '').split('/').filter(Boolean)
  const dirs = (list?.entries ?? []).filter(e => e.dir).sort((a, b) => a.name.localeCompare(b.name))
  const chip = (label: string, path: string) => (
    <button key={path + label} type="button" className={`iv-chip${dir === path ? ' on' : ''}`} onClick={() => setWant(path)} title={path}>{label}</button>
  )
  return (
    <div className="iv-dirpick">
      <div className="iv-dirpick-chips">
        {chip('Home', '~')}
        {start ? chip('Folder sesi', start) : null}
        {shortcuts.filter(s => s.path !== home).map(s => chip(s.label, s.path))}
      </div>
      <div className="iv-dirpick-crumbs">
        <button type="button" className="iv-fv-crumb" onClick={() => setWant('/')} title="/">/</button>
        {parts.map((p, i) => {
          const to = '/' + parts.slice(0, i + 1).join('/')
          return (
            <span key={to} style={{ display: 'inline-flex', alignItems: 'center' }}>
              {i > 0 ? <span className="iv-fv-sep">/</span> : null}
              <button type="button" className="iv-fv-crumb" disabled={to === dir} onClick={() => setWant(to)}>{p}</button>
            </span>
          )
        })}
      </div>
      <div className="iv-dirpick-list" style={{ opacity: loading ? 0.5 : 1 }}>
        {dirs.map(e => (
          <button key={e.name} type="button" className="iv-dirpick-row" onClick={() => dir && setWant(join(dir, e.name))}>
            <I n="folder" s={17} />
            <span className="nm">{e.name}</span>
            <I n="chevronRight" s={16} />
          </button>
        ))}
        {list && !dirs.length ? <div className="iv-dirpick-empty">Tidak ada subfolder</div> : null}
      </div>
      <div className="iv-dirpick-foot">
        <span className="cur" title={dir}>{dir ?? '...'}</span>
        <button type="button" className="iv-btn primary" disabled={!dir} onClick={() => dir && onPick(dir)}>Hubungkan folder ini</button>
      </div>
    </div>
  )
}
