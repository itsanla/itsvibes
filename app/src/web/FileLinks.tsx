import { createPortal } from 'react-dom'
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { useClient } from '../lib/client'
import { canPreview, isImage, splitPaths } from '../lib/filepaths'
import { ZoomableImg } from './Lightbox'
import { Drawer, I } from './ui'

// folder kerja sesi, untuk menyelesaikan path relatif di sisi server
export const FileCwd = createContext<string | undefined>(undefined)

export function FileChip({ path, children }: { path: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <a
        href="#"
        className="iv-filelink"
        title="Lihat berkas"
        onClick={e => {
          e.preventDefault()
          setOpen(true)
        }}
      >
        {children ?? path}
      </a>
      {open ? createPortal(<span onClick={e => e.stopPropagation()}><FilePreview path={path} onClose={() => setOpen(false)} /></span>, document.body) : null}
    </>
  )
}

// gambar buatan GPT tampil langsung di percakapan; klik untuk pratinjau
export const isGenerated = (p: string) => /\/generated\/gpt-[\w-]+\.(?:png|jpeg|webp)$/.test(p)
export function InlineImage({ path }: { path: string }) {
  const c = useClient()
  const [url, setUrl] = useState('')
  const [err, setErr] = useState(false)
  useEffect(() => {
    let own = ''
    let dead = false
    c.fetchFile(path).then(
      r => {
        own = r.url
        if (dead) URL.revokeObjectURL(own)
        else setUrl(own)
      },
      () => !dead && setErr(true),
    )
    return () => {
      dead = true
      if (own) URL.revokeObjectURL(own)
    }
  }, [c, path])
  if (err) return <FileChip path={path} />
  return <FileChip path={path}>{url ? <img className="iv-gen" src={url} alt="Gambar buatan GPT" /> : 'Memuat gambar…'}</FileChip>
}

// teks polos dengan path yang bisa diklik
export function Linkified({ text }: { text: string }) {
  const parts = splitPaths(text)
  if (parts.length === 1 && typeof parts[0] === 'string') return <>{text}</>
  return <>{parts.map((p, i) => (typeof p === 'string' ? p : <FileChip key={i} path={p.path} />))}</>
}

// juga dibuka dari pohon berkas di sidebar (mode Folder)
export function FilePreview({ path, onClose }: { path: string; onClose: () => void }) {
  const cwd = useContext(FileCwd)
  return isImage(path) ? <MediaPreview path={path} cwd={cwd} onClose={onClose} /> : <DocPreview path={path} cwd={cwd} onClose={onClose} />
}

// pdf, docx, pptx, xlsx, dan berkas teks: penampil /viewer.html (folder viewer/) di dalam drawer, berkas dibaca ulang setiap dibuka.
// Klik halaman pdf/docx/pptx membuka layar penuh (penampil mengirim pesan 'open').
function DocPreview({ path, cwd, onClose }: { path: string; cwd?: string; onClose: () => void }) {
  const c = useClient()
  const [url] = useState(() => c.viewerUrl(path, cwd))
  const frame = useRef<HTMLIFrameElement>(null)
  const [full, setFull] = useState(false)
  const name = path.split('/').pop() ?? path
  const [err, setErr] = useState('')
  useEffect(() => {
    const msg = (e: MessageEvent) => {
      if (e.source === frame.current?.contentWindow && e.data?.iv === 'open') setFull(true)
    }
    window.addEventListener('message', msg)
    return () => window.removeEventListener('message', msg)
  }, [])
  const download = () => {
    setErr('')
    c.fetchFile(path, cwd).then(
      f => {
        const a = document.createElement('a')
        a.href = f.url
        a.download = f.name
        a.click()
        setTimeout(() => URL.revokeObjectURL(f.url), 10_000)
      },
      e => setErr(e instanceof Error ? e.message : String(e)),
    )
  }
  return (
    <Drawer title={name} sub={path} onClose={onClose} wide half>
      <div className="iv-file-bar">
        <a href={url} target="_blank" rel="noreferrer"><I n="file" s={14} /> Buka di tab baru</a>
        {canPreview(path) ? <a href="#" onClick={e => { e.preventDefault(); download() }}>Unduh</a> : null}
      </div>
      {err ? <div className="iv-sys">{err}</div> : null}
      <iframe ref={frame} className="iv-file-doc" src={url} title={name} />
      {full ? createPortal(<DocFull url={c.viewerUrl(path, cwd, true)} title={name} onClose={() => setFull(false)} />, document.body) : null}
    </Drawer>
  )
}

// dokumen layar penuh di tengah layar: ctrl + roda atau cubit trackpad untuk zoom (ditangani penampil), Esc menutup
function DocFull({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    // fase capture: Esc hanya menutup layar penuh, drawer di belakangnya tetap terbuka
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    // Esc saat fokus di dalam penampil dikirim lewat pesan 'close'
    const msg = (e: MessageEvent) => {
      if (e.source === frame.current?.contentWindow && e.data?.iv === 'close') onClose()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('message', msg)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('message', msg)
    }
  }, [onClose])
  return (
    <div className="iv-docfull" role="dialog" aria-label={title}>
      <iframe ref={frame} src={url} title={title} onLoad={() => frame.current?.contentWindow?.focus()} />
      <button className="iv-lightbox-close iv-icon-btn" onClick={onClose} aria-label="Tutup"><I n="close" /></button>
    </div>
  )
}

function MediaPreview({ path, cwd, onClose }: { path: string; cwd?: string; onClose: () => void }) {
  const c = useClient()
  const [f, setF] = useState<{ url: string; type: string; name: string } | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let url = ''
    let dead = false
    c.fetchFile(path, cwd).then(
      r => {
        url = r.url
        if (dead) URL.revokeObjectURL(url)
        else setF(r)
      },
      e => !dead && setErr(e instanceof Error ? e.message : String(e)),
    )
    return () => {
      dead = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [c, path, cwd])
  return (
    <Drawer title={f?.name ?? path.split('/').pop() ?? path} sub={path} onClose={onClose} wide half>
      {err ? <div className="iv-sys">{err}</div> : !f ? <div className="iv-wait"><span className="iv-spin" /> Memuat…</div> : (
        <>
          <div className="iv-file-bar">
            <a href={f.url} target="_blank" rel="noreferrer"><I n="file" s={14} /> Buka di tab baru</a>
            <a href={f.url} download={f.name}>Unduh</a>
          </div>
          <ZoomableImg src={f.url} alt={f.name} />
        </>
      )}
    </Drawer>
  )
}
