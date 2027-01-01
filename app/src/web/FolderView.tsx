import { useLocalSearchParams } from 'expo-router'
import { Fragment, type MouseEvent as ReactMouseEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { FolderShortcut, TreeEntry, TreeListing } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { shortPath } from '../lib/format'
import { searchNote, useFolderSearch } from '../lib/useFolderSearch'
import { FilePreview } from './FileLinks'
import { GitMark, RowMenu, errText, histGo, histLen, join, openFolder, pushHist, sessionHere, useHistPos } from './FolderParts'
import { openCode } from './project'
import { TerminalButton } from './Terminal'
import { I, Popover, copyText, setUI, useContextMenu, useUI } from './ui'
import { useSelect } from './useSelect'

// Penjelajah berkas di area utama (menggantikan tampilan chat), seperti drive: header dengan riwayat,
// breadcrumb, pencarian, dan menu penampilan; di bawahnya isi satu folder atau hasil pencarian.
// Folder yang dibuka ada di ?path=; satu folder dimuat per permintaan. Item bisa diblok lalu diunduh (useSelect).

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
  const [typing, setTyping] = useState<string | null>(null) // path absolut yang sedang diketik di bilah lokasi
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

  const search = useFolderSearch(path, prefs.all, tick)
  const { ctx, menu } = useContextMenu()

  const setPref = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    savePrefs(next)
  }
  // Enter di bilah lokasi: server menilai path-nya dulu (~ dan symlink diselesaikan), yang salah tetap bisa diperbaiki
  const goTo = (raw: string) => {
    const p = raw.trim()
    if (!p || p === path) return setTyping(null)
    c.tree(p, prefs.all).then(
      d => {
        setTyping(null)
        openFolder(d.path)
      },
      e => c.showToast(errText(e)),
    )
  }
  const pin = (p: string) => c.addFolder(p).then(l => { setShortcuts(l); c.showToast('Disematkan sebagai pintasan') }, e => c.showToast(errText(e)))

  // tautan unduhan diklik lewat elemen sementara; browser menyimpannya tanpa meninggalkan halaman
  const download = (paths: string[]) => {
    c.showToast('Menyiapkan unduhan…')
    c.download(paths, prefs.all).then(
      d => {
        const a = document.createElement('a')
        a.href = d.url
        a.download = d.name
        a.click()
        c.showToast(d.skipped ? `Mengunduh ${d.name} (${d.skipped} item dilewati)` : `Mengunduh ${d.name}`)
      },
      e => c.showToast(errText(e)),
    )
  }

  // satu menu untuk titik tiga dan klik kanan
  const entryMenu = (p: string, dir: boolean) => (close: () => void) => (
    <>
      <button className="iv-pop-item" onClick={() => { close(); if (dir) openFolder(p); else setPreview(p) }}><span><span className="n">Buka</span><small>{shortPath(p)}</small></span></button>
      {dir ? (
        <>
          <button className="iv-pop-item" onClick={() => { close(); openCode(p) }}><span className="n">Buka sebagai kode</span></button>
          <button className="iv-pop-item" onClick={() => { close(); sessionHere(p) }}><span className="n">Buka sesi di sini</span></button>
          {c.terminalEnabled ? <button className="iv-pop-item" onClick={() => { close(); setUI({ terminal: p }) }}><span className="n">Buka terminal di sini</span></button> : null}
          <hr />
          <button className="iv-pop-item" onClick={() => { close(); void pin(p) }}><span className="n">Sematkan sebagai pintasan</span></button>
        </>
      ) : null}
      <button className="iv-pop-item" onClick={() => { close(); download([p]) }}><span className="n">{dir ? 'Unduh sebagai ZIP' : 'Unduh'}</span></button>
      <button className="iv-pop-item" onClick={() => { copyText(p); c.showToast('Path disalin'); close() }}><span className="n">Salin path</span></button>
    </>
  )
  // klik kanan di ruang kosong: untuk folder yang sedang dibuka
  const hereMenu = (p: string) => (close: () => void) => (
    <>
      <button className="iv-pop-item" onClick={() => { close(); setTick(t => t + 1) }}><span className="n">Muat ulang</span></button>
      <button className="iv-pop-item" onClick={() => { close(); search.show() }}><span className="n">Cari di folder ini</span></button>
      <button className="iv-pop-item" onClick={() => { close(); setPref({ all: !prefs.all }) }}><span className="n">{prefs.all ? 'Sembunyikan berkas tersembunyi' : 'Tampilkan semua'}</span></button>
      <hr />
      <button className="iv-pop-item" onClick={() => { close(); openCode(p) }}><span className="n">Buka sebagai kode</span></button>
      <button className="iv-pop-item" onClick={() => { close(); sessionHere(p) }}><span className="n">Buka sesi di sini</span></button>
      {c.terminalEnabled ? <button className="iv-pop-item" onClick={() => { close(); setUI({ terminal: p }) }}><span className="n">Buka terminal di sini</span></button> : null}
      <hr />
      <button className="iv-pop-item" onClick={() => { close(); void pin(p) }}><span className="n">Sematkan sebagai pintasan</span></button>
      <button className="iv-pop-item" onClick={() => { close(); download([p]) }}><span className="n">Unduh folder ini sebagai ZIP</span></button>
      <button className="iv-pop-item" onClick={() => { copyText(p); c.showToast('Path folder disalin'); close() }}><span className="n">Salin path folder</span></button>
    </>
  )
  const parts = path ? crumbs(path, shortcuts) : []
  // isi lama tetap tampil saat dimuat ulang di folder yang sama; pindah folder menampilkan "Memuat"
  const cur = res && res.path === path ? res : undefined
  const d = cur?.data
  const entries = d ? sortEntries(d.entries, prefs.sort) : []

  const select = useSelect(path, entries.map(e => e.name), !!path && !search.active && !preview)
  const picked = entries.filter(e => select.sel.has(e.name))
  const pickedPaths = picked.map(e => join(path!, e.name))
  const zipped = picked.length > 1 || !!picked[0]?.dir
  // item di dalam pilihan (lebih dari satu) bermenu untuk semuanya; di luar pilihan hanya untuk dirinya
  const itemMenu = (e: TreeEntry) => {
    if (!select.sel.has(e.name) || select.sel.size < 2) return entryMenu(join(path!, e.name), e.dir)
    return function selectionMenu(close: () => void) {
      return (
        <>
          <button className="iv-pop-item" onClick={() => { close(); download(pickedPaths) }}><span className="n">Unduh {picked.length} item (ZIP)</span></button>
          <button className="iv-pop-item" onClick={() => { copyText(pickedPaths.join('\n')); c.showToast('Path disalin'); close() }}><span className="n">Salin path</span></button>
          <button className="iv-pop-item" onClick={() => { close(); select.clear() }}><span className="n">Batal pilih</span></button>
        </>
      )
    }
  }
  const itemProps = (e: TreeEntry) => ({
    'data-name': e.name,
    'aria-selected': select.sel.has(e.name),
    onClick: (k: ReactMouseEvent) => {
      if (select.pick(k, e.name)) return
      if (e.dir) openFolder(join(path!, e.name))
      else setPreview(join(path!, e.name))
    },
    onContextMenu: (k: ReactMouseEvent) => {
      if (!select.sel.has(e.name)) select.clear()
      ctx(itemMenu(e))(k)
    },
  })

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
        {search.open ? (
          <div className="iv-fv-bar search">
            <I n="folderSearch" s={17} c="var(--dim)" />
            <input
              autoFocus
              value={search.q}
              placeholder="Cari berkas atau folder di sini"
              onChange={e => search.setQ(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') search.close()
              }}
            />
            {search.searching ? <span className="iv-spin" /> : search.q ? <button className="iv-icon-btn" style={{ width: 22, height: 22 }} onClick={() => search.setQ('')} title="Bersihkan pencarian"><I n="close" s={13} /></button> : null}
            {viewMenu(<I n="sliders" s={17} />, 'Penampilan folder')}
          </div>
        ) : typing !== null ? (
          <div className="iv-fv-bar search">
            <I n="home" s={17} c="var(--dim)" />
            <input
              autoFocus
              value={typing}
              spellCheck={false}
              aria-label="Path absolut folder"
              placeholder="/Data_A/project/... atau ~/..."
              onChange={e => setTyping(e.target.value)}
              onFocus={e => e.currentTarget.select()}
              onBlur={() => setTyping(null)}
              onKeyDown={e => {
                if (e.key === 'Enter') goTo(typing)
                else if (e.key === 'Escape') setTyping(null)
              }}
            />
          </div>
        ) : (
          // klik di bilah (selain folder induk) mengubahnya jadi kolom path absolut
          <div className="iv-fv-bar path" title="Klik untuk melihat atau mengetik path absolut" onClick={e => { if (!(e.target as Element).closest('button, .iv-pop')) setTyping(path ?? '') }}>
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
        <button className={`iv-fv-sbtn${search.open ? ' on' : ''}`} onClick={() => { setTyping(null); if (search.open) search.close(); else search.show() }} title="Cari berkas atau folder di sini"><I n="folderSearch" s={18} /></button>
        {path ? <button className="iv-icon-btn" onClick={() => { copyText(path); c.showToast('Path folder disalin') }} title="Salin path folder yang dibuka"><I n="copy" /></button> : null}
        {path ? <button className="iv-btn-mini" onClick={() => sessionHere(path)} title="Sesi baru dengan folder kerja ini">Buka sesi di sini</button> : null}
        {path ? <TerminalButton cwd={path} /> : null}
        <button className="iv-icon-btn" onClick={() => setTick(t => t + 1)} title="Muat ulang isi folder"><I n="refresh" s={16} /></button>
      </div>
      <div className="iv-fv-body" {...select.bind} onContextMenu={path ? ctx(hereMenu(path)) : undefined}>
        <div className="iv-fv-list">
          {!path ? <div className="iv-fv-note">Pilih pintasan folder di sidebar untuk melihat isinya.</div> : null}
          {path && !cur && !search.active ? <div className="iv-fv-note"><span className="iv-spin" /> Memuat…</div> : null}
          {cur?.err && !search.active ? <div className="iv-fv-note err">{cur.err}</div> : null}
          {search.active ? (
            <>
              {search.err ? <div className="iv-fv-note err">{search.err}</div> : null}
              {search.searching ? <div className="iv-fv-note"><span className="iv-spin" /> Mencari…</div> : null}
              {search.found ? (
                <>
                  <div className="iv-fv-note">{searchNote(search.found)}</div>
                  {search.found.entries.map(e => {
                    const click = () => (e.dir ? openFolder(e.path) : setPreview(e.path))
                    return (
                      <div key={e.path} role="button" tabIndex={0} className="iv-fv-row" title={e.path} onClick={click} onContextMenu={ctx(entryMenu(e.path, !!e.dir))} onKeyDown={k => { if (k.target === k.currentTarget && k.key === 'Enter') click() }}>
                        <span className="iv-tree-ico" style={e.dir ? { color: 'var(--accent)' } : undefined}><I n={e.dir ? 'folder' : 'file'} s={18} /></span>
                        <span className="iv-fv-name">{e.name}</span>
                        <span className="iv-fv-sub">{shortPath(e.path.slice(0, e.path.length - e.name.length - 1))}</span>
                        <RowMenu>{entryMenu(e.path, !!e.dir)}</RowMenu>
                      </div>
                    )
                  })}
                </>
              ) : null}
            </>
          ) : (
            <>
              {prefs.view === 'list' ? entries.map(e => {
                const p = join(path!, e.name)
                return (
                  <div
                    key={e.name}
                    role="button"
                    tabIndex={0}
                    className={`iv-fv-row${e.hidden ? ' dim' : ''}${select.sel.has(e.name) ? ' sel' : ''}`}
                    title={p}
                    {...itemProps(e)}
                    onKeyDown={k => {
                      if (k.target === k.currentTarget && (k.key === 'Enter' || k.key === ' ')) {
                        k.preventDefault()
                        k.currentTarget.click()
                      }
                    }}
                  >
                    <span className="iv-tree-ico" style={e.dir ? { color: 'var(--accent)' } : undefined}><I n={e.dir ? 'folder' : 'file'} s={18} /></span>
                    <span className="iv-fv-name">{e.name}{e.link ? <span className="iv-tree-link"> ↗</span> : null}</span>
                    {e.dir && e.count !== undefined ? <span className="iv-tree-count">{e.count} item</span> : null}
                    {!e.dir ? <span className="iv-fv-sub">{fmtSize(e.size)}</span> : null}
                    <span className="iv-fv-sub">{fmtTime(e.mtime)}</span>
                    <GitMark code={e.git} />
                    <RowMenu>{itemMenu(e)}</RowMenu>
                  </div>
                )
              }) : (
                <div className="iv-fv-grid">
                  {entries.map(e => {
                    const p = join(path!, e.name)
                    return (
                      <button key={e.name} className={`iv-fv-card${e.hidden ? ' dim' : ''}${select.sel.has(e.name) ? ' sel' : ''}`} title={p} {...itemProps(e)}>
                        <span className="iv-fv-card-ico" style={e.dir ? { color: 'var(--accent)' } : undefined}><I n={e.dir ? 'folder' : 'file'} s={34} w={1.4} /></span>
                        <span className="iv-fv-card-name">{e.name}</span>
                        <span className="iv-fv-sub">{e.dir ? (e.count !== undefined ? `${e.count} item` : '') : fmtSize(e.size)}</span>
                      </button>
                    )
                  })}
                </div>
              )}
              {d && !search.active && !d.entries.length && !d.hidden ? <div className="iv-fv-note">Folder kosong</div> : null}
              {d?.hidden && !search.active ? <button className="iv-fv-note link" onClick={() => setPref({ all: true })}>{d.hidden} item disembunyikan, tampilkan</button> : null}
              {d?.truncated && !search.active ? <div className="iv-fv-note">{d.truncated} item lagi tidak ditampilkan</div> : null}
            </>
          )}
        </div>
        {picked.length && !search.active ? (
          <div className="iv-selbar">
            <span>{picked.length} dipilih</span>
            <button className="iv-btn-mini primary" onClick={() => download(pickedPaths)}><I n="download" s={14} /> {zipped ? 'Unduh ZIP' : 'Unduh'}</button>
            <button className="iv-icon-btn" onClick={select.clear} title="Batal pilih (Esc)"><I n="close" s={14} /></button>
          </div>
        ) : null}
      </div>
      {select.box ? <div className="iv-marquee" style={select.box} /> : null}
      {menu}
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
