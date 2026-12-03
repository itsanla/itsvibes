import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useClient } from '../lib/client'
import { canPreview, isImage } from '../lib/filepaths'
import { toLines } from '../lib/codeLines'
import { FilePreview } from './FileLinks'
import { errText, openFolder } from './FolderParts'
import { codeUrl, rememberCodeFile } from './project'
import { TerminalButton } from './Terminal'
import { I, copyText, setUI, useUI } from './ui'

// Mode Kode di area utama: berkas terbuka sebagai tab, isinya berbaris dan berwarna seperti editor (hanya membaca).
// Project dan berkas ada di ?path= dan ?file=; pohon berkasnya ada di sidebar (CodePanel).

// tab yang terbuka per project, tetap ada saat pindah ke mode Drive lalu kembali
const tabsByRoot = new Map<string, string[]>()

// berkas yang sedang diedit (iframe /editor.html tetap terpasang selama tab-nya terbuka) dan yang belum disimpan
const editing = new Map<string, string>() // path berkas -> alamat editor (sekali dibuat, supaya iframe tidak dimuat ulang)
const dirty = new Set<string>()

const base = (p: string) => p.split('/').pop() ?? p

function FileCode({ path, tick }: { path: string; tick: number }) {
  const c = useClient()
  const [res, setRes] = useState<{ path: string; tick: number; text?: string; truncated?: boolean; err?: string; binary?: boolean }>()
  const [preview, setPreview] = useState(false)
  useEffect(() => {
    let dead = false
    c.readText(path).then(
      r => !dead && setRes({ path, tick, text: r.text, truncated: r.truncated }),
      e => !dead && setRes({ path, tick, err: errText(e), binary: (e as { status?: number }).status === 415 }),
    )
    return () => {
      dead = true
    }
  }, [c, path, tick])
  const cur = res && res.path === path ? res : undefined
  const lines = useMemo(() => (cur?.text !== undefined ? toLines(cur.text, path) : []), [cur?.text, path])
  if (!cur) return <div className="iv-fv-note"><span className="iv-spin" /> Memuat…</div>
  if (cur.err) {
    return (
      <div className="iv-fv-note err" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
        {cur.err}
        {cur.binary && (isImage(path) || canPreview(path)) ? <button className="iv-btn" onClick={() => setPreview(true)}>Buka pratinjau</button> : null}
        {preview ? createPortal(<FilePreview path={path} onClose={() => setPreview(false)} />, document.body) : null}
      </div>
    )
  }
  const digits = String(lines.length).length
  return (
    <>
      {cur.truncated ? <div className="iv-fv-note">Berkas besar, hanya 2 MB pertama yang ditampilkan</div> : null}
      <div className="iv-code hljs" style={{ ['--ln' as string]: digits }}>
        {lines.map((l, i) => (
          <div key={i} className="iv-code-line">
            <span className="iv-code-ln">{i + 1}</span>
            <span className="iv-code-tx">{l.map((t, j) => (t.cls ? <span key={j} className={t.cls}>{t.text}</span> : t.text))}</span>
          </div>
        ))}
      </div>
    </>
  )
}

export default function CodeView() {
  const c = useClient()
  const ui = useUI()
  const { path: root, file } = useLocalSearchParams<{ path?: string; file?: string }>()
  const [tick, setTick] = useState(0)
  const [, force] = useState(0)

  // kabar dari editor di iframe: 'dirty' | 'clean' | 'saved'
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { itsvibes?: string; file?: string; m?: string } | null
      if (e.origin !== window.location.origin || d?.itsvibes !== 'editor' || !d.file) return
      if (d.m === 'dirty') dirty.add(d.file)
      else dirty.delete(d.file)
      force(x => x + 1)
    }
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirty.size) e.preventDefault()
    }
    window.addEventListener('message', onMsg)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('message', onMsg)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [])

  // halaman ini membuka mode Kode di sidebar, juga saat dibuka lewat URL langsung
  useEffect(() => {
    if (root) setUI({ sideMode: 'kode', codeRoot: root })
  }, [root])
  useEffect(() => {
    if (!root) return
    rememberCodeFile(root, file)
    const tabs = tabsByRoot.get(root) ?? []
    if (file && !tabs.includes(file)) {
      tabsByRoot.set(root, [...tabs, file])
      force(x => x + 1)
    }
  }, [root, file])

  if (!root) return <div className="iv-col"><div className="iv-fv-note">Belum ada project yang dibuka.</div></div>
  const tabs = tabsByRoot.get(root) ?? []
  const shown = file && !tabs.includes(file) ? [...tabs, file] : tabs
  const rootClean = root.replace(/\/+$/, '')
  const rel = file ? (file.startsWith(`${rootClean}/`) ? file.slice(rootClean.length + 1) : file) : ''
  const stopEdit = (f: string) => {
    if (dirty.has(f) && !window.confirm(`${base(f)} punya perubahan yang belum disimpan. Buang perubahan?`)) return false
    dirty.delete(f)
    editing.delete(f)
    setTick(t => t + 1)
    force(x => x + 1)
    return true
  }
  const startEdit = (f: string) => {
    editing.set(f, c.editorUrl(f))
    force(x => x + 1)
  }
  const close = (f: string) => {
    if (!stopEdit(f)) return
    const next = tabs.filter(t => t !== f)
    tabsByRoot.set(root, next)
    if (f === file) {
      const i = tabs.indexOf(f)
      router.replace(codeUrl(root, next[i] ?? next[i - 1]))
    } else force(x => x + 1)
  }

  return (
    <div className="iv-col">
      <div className="iv-head iv-fv-head">
        {!ui.sidebarOpen ? <button className="iv-icon-btn" onClick={() => setUI({ sidebarOpen: true })} title="Tampilkan sidebar (Ctrl+B)"><I n="sidebar" /></button> : null}
        <div className="iv-fv-bar">
          <nav className="iv-fv-crumbs" aria-label="Lokasi berkas">
            <span className="iv-fv-crumb" title={root}>{base(rootClean) || '/'}</span>
            {rel ? rel.split('/').map((p, i, a) => (
              <span key={i} style={{ display: 'contents' }}>
                <span className="iv-fv-sep">/</span>
                <span className={`iv-fv-crumb${i === a.length - 1 ? ' cur' : ''}`}>{p}</span>
              </span>
            )) : null}
          </nav>
        </div>
        {file ? <button className="iv-icon-btn" onClick={() => { copyText(file); c.showToast('Path berkas disalin') }} title="Salin path berkas"><I n="copy" /></button> : null}
        {file && !isImage(file) && !canPreview(file) ? (
          editing.has(file)
            ? <button className="iv-btn-mini" onClick={() => stopEdit(file)} title="Kembali ke tampilan baca">Selesai edit</button>
            : <button className="iv-btn-mini" onClick={() => startEdit(file)} title="Edit isi berkas ini"><I n="pencil" s={14} /> Edit</button>
        ) : null}
        <TerminalButton cwd={rootClean} />
        <button className="iv-btn-mini" onClick={() => { setUI({ sideMode: 'folder' }); openFolder(rootClean) }} title="Lihat project ini sebagai Drive">Buka di Drive</button>
        <button className="iv-icon-btn" onClick={() => setTick(t => t + 1)} title="Muat ulang isi berkas"><I n="refresh" s={16} /></button>
      </div>
      {shown.length ? (
        <div className="iv-code-tabs" role="tablist">
          {shown.map(t => (
            <div key={t} role="tab" aria-selected={t === file} className={`iv-code-tab${t === file ? ' on' : ''}`} title={t} onClick={() => router.push(codeUrl(root, t))}>
              <span>{base(t)}{dirty.has(t) ? ' ●' : ''}</span>
              <button className="iv-icon-btn" onClick={e => { e.stopPropagation(); close(t) }} title="Tutup tab"><I n="close" s={12} /></button>
            </div>
          ))}
        </div>
      ) : null}
      <div className="iv-code-body">
        {file && !editing.has(file) ? <FileCode path={file} tick={tick} /> : null}
        {!file ? <div className="iv-fv-note">Pilih berkas di pohon sebelah kiri untuk melihat isinya.</div> : null}
        {[...editing].map(([f, src]) => <iframe key={f} className="iv-edit-frame" src={src} title={`Edit ${base(f)}`} style={{ display: f === file ? 'block' : 'none' }} />)}
      </div>
    </div>
  )
}
