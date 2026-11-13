import { createPortal } from 'react-dom'
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { useClient } from '../lib/client'
import { isOffice, splitPaths } from '../lib/filepaths'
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

// teks polos dengan path yang bisa diklik
export function Linkified({ text }: { text: string }) {
  const parts = splitPaths(text)
  if (parts.length === 1 && typeof parts[0] === 'string') return <>{text}</>
  return <>{parts.map((p, i) => (typeof p === 'string' ? p : <FileChip key={i} path={p.path} />))}</>
}

function FilePreview({ path, onClose }: { path: string; onClose: () => void }) {
  const cwd = useContext(FileCwd)
  return isOffice(path) ? <DocPreview path={path} cwd={cwd} onClose={onClose} /> : <MediaPreview path={path} cwd={cwd} onClose={onClose} />
}

// docx, pptx, xlsx: penampil /viewer.html (folder viewer/) di dalam drawer, berkas dibaca ulang setiap dibuka
function DocPreview({ path, cwd, onClose }: { path: string; cwd?: string; onClose: () => void }) {
  const c = useClient()
  const [url] = useState(() => c.viewerUrl(path, cwd))
  const name = path.split('/').pop() ?? path
  const [err, setErr] = useState('')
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
    <Drawer title={name} sub={path} onClose={onClose} wide>
      <div className="iv-file-bar">
        <a href={url} target="_blank" rel="noreferrer"><I n="file" s={14} /> Buka di tab baru</a>
        <a href="#" onClick={e => { e.preventDefault(); download() }}>Unduh</a>
      </div>
      {err ? <div className="iv-sys">{err}</div> : null}
      <iframe className="iv-file-doc" src={url} title={name} />
    </Drawer>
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
  const pdf = f?.type === 'application/pdf'
  return (
    <Drawer title={f?.name ?? path.split('/').pop() ?? path} sub={path} onClose={onClose} wide>
      {err ? <div className="iv-sys">{err}</div> : !f ? <div className="iv-wait"><span className="iv-spin" /> Memuat…</div> : (
        <>
          <div className="iv-file-bar">
            <a href={f.url} target="_blank" rel="noreferrer"><I n="file" s={14} /> Buka di tab baru</a>
            <a href={f.url} download={f.name}>Unduh</a>
          </div>
          {pdf ? <iframe className="iv-file-pdf" src={f.url} title={f.name} /> : <ZoomableImg src={f.url} alt={f.name} />}
        </>
      )}
    </Drawer>
  )
}
