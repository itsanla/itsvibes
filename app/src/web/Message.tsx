import { type MouseEvent, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ChatItem } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { itemTime } from '../lib/format'
import { ZoomableImg } from './Lightbox'
import Markdown from './Markdown'
import { Drawer, I, copyText } from './ui'

function UserImages({ sessionId, uuid, count }: { sessionId: string; uuid: string; count: number }) {
  const c = useClient()
  const [urls, setUrls] = useState<string[] | null>(null)
  const [big, setBig] = useState<string | null>(null)
  useEffect(() => {
    let dead = false
    c.userImages(sessionId, uuid).then(u => !dead && setUrls(u), () => !dead && setUrls([]))
    return () => {
      dead = true
    }
  }, [c, sessionId, uuid])
  if (urls && !urls.length) return <small>{count} gambar</small>
  return (
    <>
      <div className="iv-thumbs">
        {(urls ?? Array.from({ length: count }, () => '')).map((u, i) => u
          ? <button key={i} className="iv-thumb" onClick={() => setBig(u)} title="Lihat gambar"><img src={u} alt={`Gambar ${i + 1}`} /></button>
          : <span key={i} className="iv-thumb"><span className="iv-spin" /></span>)}
      </div>
      {big ? createPortal(<span onClick={e => e.stopPropagation()}><Drawer title="Gambar" sub={`${count} gambar di pesan ini`} onClose={() => setBig(null)} wide><ZoomableImg src={big} alt="Gambar" /></Drawer></span>, document.body) : null}
    </>
  )
}

// klik pesan (bukan tautan/tombol, dan bukan saat memilih teks) menampilkan atau menyembunyikan waktunya
function useTimeToggle() {
  const [own, setOwn] = useState(false)
  const onClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('a, button, input, summary, pre, code')) return
    if (!window.getSelection()?.isCollapsed) return
    setOwn(v => !v)
  }
  return { own, onClick }
}

export function Message({ item, sessionId }: { item: ChatItem; sessionId: string }) {
  const c = useClient()
  const [done, setDone] = useState(false)
  const t = useTimeToggle()
  const time = (t.own || c.showTimes(sessionId)) && 'ts' in item ? <div className="iv-time">{itemTime(item)}</div> : null
  switch (item.k) {
    case 'user':
      return (
        <div className="iv-msg user" onClick={t.onClick}>
          <div className="iv-user">
            {item.text}
            {item.images ? <UserImages sessionId={sessionId} uuid={item.id} count={item.images} /> : null}
          </div>
          {time}
        </div>
      )
    case 'assistant':
      return (
        <div className="iv-msg" onClick={t.onClick}>
          <button
            className="iv-copy"
            title="Salin jawaban"
            onClick={() => {
              copyText(item.text)
              setDone(true)
              setTimeout(() => setDone(false), 1500)
            }}
          >
            <I n={done ? 'check' : 'copy'} s={15} />
          </button>
          <Markdown text={item.text} />
          {time}
        </div>
      )
    case 'thinking':
      return (
        <details className="iv-think">
          <summary>Berpikir… <span>{item.text.replace(/\s+/g, ' ').slice(0, 90)}</span></summary>
          <div>{item.text}</div>
        </details>
      )
    case 'system':
      return <div className="iv-sys">{item.text}</div>
    default:
      return null
  }
}
