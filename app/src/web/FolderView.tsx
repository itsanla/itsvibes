import { useLocalSearchParams } from 'expo-router'
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { FolderShortcut, TreeEntry, TreeListing, TreeSearch } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { shortPath } from '../lib/format'
import { FilePreview } from './FileLinks'
import { GitMark, RowMenu, errText, histGo, histLen, join, openFolder, pushHist, sessionHere, useHistPos } from './FolderParts'
import { TerminalButton } from './Terminal'
import { I, Popover, copyText, setUI, useUI } from './ui'

// Penjelajah berkas di area utama (menggantikan tampilan chat), seperti drive: header dengan riwayat,
// breadcrumb, pencarian, dan menu penampilan; di bawahnya isi satu folder atau hasil pencarian.
// Folder yang dibuka ada di ?path=; satu folder dimuat per permintaan.

const KEY = 'itsvibes.folders'
type Sort = 'name' | 'mtime' | 'size'
type View = 'list' | 'grid'
interface Prefs { all: boolean; sort: Sort; view: View }
const loadPrefs = (): Prefs => {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>
    return { all: !!v.all, sort: v.sort === 'mtime' || v.sort === 'size' ? v.sort : 'name', view: v.view === 'grid' ? 'grid' : 'list' }
  } catch {
    return { all: false, sort: 'name', view: 'list' }
  }
}
const savePrefs = (p: Prefs) => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    // mode privat: pilihan ini tidak diingat
  }
}

const SORT_LABEL: Record<Sort, string> = { name: 'Nama', mtime: 'Terakhir diubah', size: 'Ukuran' }
const fmtSize = (n?: number) => (n === undefined ? '' : n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const fmtTime = (n?: number) => (n ? new Date(n).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')

const inside = (path: string, root: string) => path === root || path.startsWith(root.endsWith('/') ? root : `${root}/`)

// potongan breadcrumb: dari pintasan yang memuat folder ini (atau dari akar), tiap potongan membuka folder di atasnya
function crumbs(path: string, shortcuts: FolderShortcut[]): { label: string; path: string }[] {
  const root = shortcuts.filter(s => inside(path, s.path)).sort((a, b) => b.path.length - a.path.length)[0]
  const base = root ? root.path.replace(/\/+$/, '') : ''
  const out = [{ label: root ? root.label : '/', path: root ? root.path : '/' }]
  let at = base
  for (const part of path.slice(base.length).split('/').filter(Boolean)) {
    at = `${at}/${part}`
    out.push({ label: part, path: at })
  }
  return out
}

export default function FolderView() {
  const c = useClient()
  const ui = useUI()
  const { path } = useLocalSearchParams<{ path?: string }>()
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs)
  const [tick, setTick] = useState(0)
  const [shortcuts, setShortcuts] = useState<FolderShortcut[]>([])
  const [res, setRes] = useState<{ key: string; path: string; data?: TreeListing; err?: string }>()
  const [preview, setPreview] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const [found, setFound] = useState<TreeSearch | null>(null)
  const [searchErr, setSearchErr] = useState('')
  // dimuat ulang karena tombol muat ulang (bukan karena baru dibuka): status git dibaca ulang
  const seen = useRef(tick)
  const pos = useHistPos()

  // folder yang dibuka lewat URL langsung (muat halaman, tab sidebar) juga masuk riwayat mundur/maju
  useEffect(() => {
    if (path) pushHist(path)
  }, [path])
  useEffect(() => {
    c.folders().then(setShortcuts, () => undefined)
  }, [c, tick])

  const key = `${path}|${prefs.all}|${tick}`
  useEffect(() => {
    if (!path) return
    let dead = false
    const fresh = seen.current !== tick
    seen.current = tick
    c.tree(path, prefs.all, fresh).then(
      data => !dead && setRes({ key, path, data }),
      e => !dead && setRes({ key, path, err: errText(e) }),
    )
    return () => {
      dead = true
    }
  }, [c, key, path, prefs.all, tick])

  // pencarian: 300 ms setelah berhenti mengetik, hasil dari server (folder ini dan anak-anaknya)
  useEffect(() => {
    const t = q.trim()
    if (!path || t.length < 2) {
      setFound(null)
      setSearchErr('')
      return
    }
    setSearching(true)
    const id = setTimeout(() => {
      c.searchTree(path, t, prefs.all).then(
        r => {
          setFound(r)
          setSearchErr('')
          setSearching(false)
        },
        e => {
          setFound(null)
          setSearchErr(errText(e))
          setSearching(false)
        },
      )
    }, 300)
    return () => clearTimeout(id)
  }, [c, path, q, prefs.all])

  const setPref = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    savePrefs(next)
  }
  const closeSearch = () => {
    setQ('')
    setSearchOpen(false)
  }
  const parts = path ? crumbs(path, shortcuts) : []
  // isi lama tetap tampil saat dimuat ulang di folder yang sama; pindah folder menampilkan "Memuat"
  const cur = res && res.path === path ? res : undefined
  const d = cur?.data
  const entries = d ? sortEntries(d.entries, prefs.sort) : []
  const searching2 = q.trim().length >= 2

  // menu penampilan: dipakai di bilah breadcrumb (titik tiga) dan di bilah pencarian (ikon pengaturan)
  const viewMenu = (icon: ReactNode, title: string) => (
    <Popover dir="down" right trigger={(o, toggle) => <button className={`iv-icon-btn${o ? ' on' : ''}`} onClick={toggle} title={title}>{icon}</button>}>
      {close => (
        <>
          <button className="iv-pop-item" onClick={() => { setPref({ all: !prefs.all }); close() }}>
            <span><span className="n">{prefs.all ? 'Sembunyikan berkas tersembunyi' : 'Tampilkan semua'}</span><small>node_modules, .git, dan yang ada di .gitignore</small></span>
          </button>
          <hr />
          {(['name', 'mtime', 'size'] as Sort[]).map(s => (
            <button key={s} className="iv-pop-item" onClick={() => { setPref({ sort: s }); close() }}>
              <span className="n">Urutkan: {SORT_LABEL[s]}</span>
              {prefs.sort === s ? <I n="check" s={15} c="var(--accent)" /> : null}
            </button>
          ))}
          <hr />
          {(['list', 'grid'] as View[]).map(v => (
            <button key={v} className="iv-pop-item" onClick={() => { setPref({ view: v }); close() }}>
              <span className="n">Tampilan {v === 'list' ? 'daftar' : 'kotak'}</span>
              {prefs.view === v ? <I n="check" s={15} c="var(--accent)" /> : null}
            </button>
          ))}
        </>
      )}
    </Popover>
  )

  return (
    <div className="iv-col">
      <div className="iv-head iv-fv-head">
        {!ui.sidebarOpen ? <button className="iv-icon-btn" onClick={() => setUI({ sidebarOpen: true })} title="Tampilkan sidebar (Ctrl+B)"><I n="sidebar" /></button> : null}
        <button className="iv-icon-btn" onClick={() => histGo(-1)} disabled={pos <= 0} title="Mundur"><I n="arrowLeft" /></button>
        <button className="iv-icon-btn" onClick={() => histGo(1)} disabled={pos >= histLen() - 1} title="Maju"><I n="arrowRight" /></button>
        {searchOpen ? (
          <div className="iv-fv-bar search">
            <I n="folderSearch" s={17} c="var(--dim)" />
            <input
              autoFocus
              value={q}
              placeholder="Cari folder ini"
              onChange={e => setQ(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') closeSearch()
              }}
            />
            {searching ? <span className="iv-spin" /> : q ? <button className="iv-icon-btn" style={{ width: 22, height: 22 }} onClick={() => setQ('')} title="Bersihkan pencarian"><I n="close" s={13} /></button> : null}
            {viewMenu(<I n="sliders" s={17} />, 'Penampilan folder')}
          </div>
        ) : (
          <div className="iv-fv-bar">
            <nav className="iv-fv-crumbs" aria-label="Lokasi folder">
              <span style={{ display: 'inline-flex', color: 'var(--dim)', marginRight: 6 }}><I n="home" s={17} /></span>
              {parts.length ? parts.map((p, i) => (
                <Fragment key={p.path}>
                  {i ? <span className="iv-fv-sep">/</span> : null}
                  {i === parts.length - 1
                    ? <span className="iv-fv-crumb cur" title={p.path}>{p.label}</span>
                    : <button className="iv-fv-crumb" title={p.path} onClick={() => openFolder(p.path)}>{p.label}</button>}
                </Fragment>
              )) : <span className="iv-fv-crumb cur">Folder</span>}
            </nav>
            {viewMenu(<span className="iv-fv-vdots"><I n="dots" /></span>, 'Penampilan folder')}
          </div>
        )}
        <button className={`iv-fv-sbtn${searchOpen ? ' on' : ''}`} onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))} title="Cari berkas di folder ini"><I n="folderSearch" s={18} /></button>
        {path ? <button className="iv-icon-btn" onClick={() => { copyText(path); c.showToast('Path folder disalin') }} title="Salin path folder yang dibuka"><I n="copy" /></button> : null}
        {path ? <button className="iv-btn-mini" onClick={() => sessionHere(path)} title="Sesi baru dengan folder kerja ini">Buka sesi di sini</button> : null}
        {path ? <TerminalButton cwd={path} /> : null}
        <button className="iv-icon-btn" onClick={() => setTick(t => t + 1)} title="Muat ulang isi folder"><I n="refresh" s={16} /></button>
      </div>
      <div className="iv-fv-body">
        <div className="iv-fv-list">
          {!path ? <div className="iv-fv-note">Pilih pintasan folder di sidebar untuk melihat isinya.</div> : null}
          {path && !cur && !searching2 ? <div className="iv-fv-note"><span className="iv-spin" /> Memuat…</div> : null}
          {cur?.err && !searching2 ? <div className="iv-fv-note err">{cur.err}</div> : null}
          {searching2 ? (
            <>
              {searchErr ? <div className="iv-fv-note err">{searchErr}</div> : null}
              {searching ? <div className="iv-fv-note"><span className="iv-spin" /> Mencari…</div> : null}
              {found && !searching ? (
                <>
                  <div className="iv-fv-note">
                    {found.entries.length ? `${found.entries.length} berkas cocok dengan "${found.q}"${found.truncated ? `, ${found.truncated} lagi tidak ditampilkan` : ''}` : `Tidak ada berkas yang cocok dengan "${found.q}"`}
                  </div>
                  {found.entries.map(e => (
                    <div key={e.path} role="button" tabIndex={0} className="iv-fv-row" title={e.path} onClick={() => setPreview(e.path)} onKeyDown={k => { if (k.target === k.currentTarget && k.key === 'Enter') setPreview(e.path) }}>
                      <span className="iv-tree-ico"><I n="file" s={18} /></span>
                      <span className="iv-fv-name">{e.name}</span>
                      <span className="iv-fv-sub">{shortPath(e.path.slice(0, e.path.length - e.name.length - 1))}</span>
                      <RowMenu>
                        {close => <button className="iv-pop-item" onClick={() => { copyText(e.path); c.showToast('Path disalin'); close() }}><span className="n">Salin path</span></button>}
                      </RowMenu>
                    </div>
                  ))}
                </>
              ) : null}
            </>
          ) : (
            <>
              {prefs.view === 'list' ? entries.map(e => {
                const p = join(path!, e.name)
                const click = () => (e.dir ? openFolder(p) : setPreview(p))
                return (
                  <div
                    key={e.name}
                    role="button"
                    tabIndex={0}
                    className={`iv-fv-row${e.hidden ? ' dim' : ''}`}
                    title={p}
                    onClick={click}
                    onKeyDown={k => {
                      if (k.target === k.currentTarget && (k.key === 'Enter' || k.key === ' ')) {
                        k.preventDefault()
                        click()
                      }
                    }}
                  >
                    <span className="iv-tree-ico" style={e.dir ? { color: 'var(--accent)' } : undefined}><I n={e.dir ? 'folder' : 'file'} s={18} /></span>
                    <span className="iv-fv-name">{e.name}{e.link ? <span className="iv-tree-link"> ↗</span> : null}</span>
                    {e.dir && e.count !== undefined ? <span className="iv-tree-count">{e.count} item</span> : null}
                    {!e.dir ? <span className="iv-fv-sub">{fmtSize(e.size)}</span> : null}
                    <span className="iv-fv-sub">{fmtTime(e.mtime)}</span>
                    <GitMark code={e.git} />
                    <RowMenu>
                      {close => (
                        <>
                          {e.dir ? <button className="iv-pop-item" onClick={() => { c.addFolder(p).then(l => { setShortcuts(l); c.showToast('Disematkan sebagai pintasan') }, er => c.showToast(errText(er))); close() }}><span><span className="n">Sematkan sebagai pintasan</span><small>{shortPath(p)}</small></span></button> : null}
                          {e.dir ? <button className="iv-pop-item" onClick={() => { sessionHere(p); close() }}><span className="n">Buka sesi di sini</span></button> : null}
                          <button className="iv-pop-item" onClick={() => { copyText(p); c.showToast('Path disalin'); close() }}><span className="n">Salin path</span></button>
                        </>
                      )}
                    </RowMenu>
                  </div>
                )
              }) : (
                <div className="iv-fv-grid">
                  {entries.map(e => {
                    const p = join(path!, e.name)
                    const click = () => (e.dir ? openFolder(p) : setPreview(p))
                    return (
                      <button key={e.name} className={`iv-fv-card${e.hidden ? ' dim' : ''}`} title={p} onClick={click}>
                        <span className="iv-fv-card-ico" style={e.dir ? { color: 'var(--accent)' } : undefined}><I n={e.dir ? 'folder' : 'file'} s={34} w={1.4} /></span>
                        <span className="iv-fv-card-name">{e.name}</span>
                        <span className="iv-fv-sub">{e.dir ? (e.count !== undefined ? `${e.count} item` : '') : fmtSize(e.size)}</span>
                      </button>
                    )
                  })}
                </div>
              )}
              {d && !searching2 && !d.entries.length && !d.hidden ? <div className="iv-fv-note">Folder kosong</div> : null}
              {d?.hidden && !searching2 ? <button className="iv-fv-note link" onClick={() => setPref({ all: true })}>{d.hidden} item disembunyikan, tampilkan</button> : null}
              {d?.truncated && !searching2 ? <div className="iv-fv-note">{d.truncated} item lagi tidak ditampilkan</div> : null}
            </>
          )}
        </div>
      </div>
      {preview ? createPortal(<FilePreview path={preview} onClose={() => setPreview(null)} />, document.body) : null}
    </div>
  )
}

// urutan tampilan dipilih di menu penampilan; folder selalu di depan
function sortEntries(list: TreeEntry[], sort: Sort): TreeEntry[] {
  const out = [...list]
  out.sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1
    if (sort === 'mtime') return (b.mtime ?? 0) - (a.mtime ?? 0) || a.name.localeCompare(b.name, 'id', { numeric: true, sensitivity: 'base' })
    if (sort === 'size') return (b.size ?? 0) - (a.size ?? 0) || a.name.localeCompare(b.name, 'id', { numeric: true, sensitivity: 'base' })
    return a.name.localeCompare(b.name, 'id', { numeric: true, sensitivity: 'base' })
  })
  return out
}
