import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { I } from './ui'

type View = { s: number; x: number; y: number }
const MIN = 1
const MAX = 8
const clamp = (s: number) => Math.min(MAX, Math.max(MIN, s))

// gambar di drawer: klik untuk layar penuh
export function ZoomableImg({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <img className="iv-file-img iv-zoomable" src={src} alt={alt} title="Klik untuk layar penuh" onClick={() => setOpen(true)} />
      {open ? createPortal(<Lightbox src={src} alt={alt} onClose={() => setOpen(false)} />, document.body) : null}
    </>
  )
}

// Gambar layar penuh: roda tetikus atau cubit (pinch) memperbesar di titik kursor, seret untuk menggeser,
// klik ganda bergantian 1x dan 2,5x, Esc atau klik area kosong menutup.
function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const [v, setV] = useState<View>({ s: 1, x: 0, y: 0 })
  const box = useRef<HTMLDivElement>(null)
  const ptrs = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ v: View; dist: number; mid: { x: number; y: number }; moved: boolean; bg: boolean } | null>(null)

  // titik layar relatif ke tengah layar; gambar diskalakan dari tengahnya, jadi titik di bawah kursor tetap di tempat
  const rel = (x: number, y: number) => ({ x: x - innerWidth / 2, y: y - innerHeight / 2 })
  const zoomAt = (from: View, s: number, px: number, py: number): View => {
    const ns = clamp(s)
    if (ns === 1) return { s: 1, x: 0, y: 0 }
    const p = rel(px, py)
    return { s: ns, x: p.x - (ns * (p.x - from.x)) / from.s, y: p.y - (ns * (p.y - from.y)) / from.s }
  }

  useEffect(() => {
    // fase capture: Esc hanya menutup layar penuh, drawer di belakangnya tetap terbuka
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    // roda dan pinch trackpad (ctrl+roda) harus non-passive supaya browser tidak ikut memperbesar halaman
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      setV(cur => zoomAt(cur, cur.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY))
    }
    const el = box.current
    window.addEventListener('keydown', key, true)
    el?.addEventListener('wheel', wheel, { passive: false })
    return () => {
      window.removeEventListener('keydown', key, true)
      el?.removeEventListener('wheel', wheel)
    }
    // zoomAt hanya memakai ukuran jendela, aman dibuat ulang tiap render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose])

  const start = (cur: View, bg = gesture.current?.bg ?? false) => {
    const pts = [...ptrs.current.values()]
    const mid = pts.length > 1 ? { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 } : pts[0]
    const dist = pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0
    gesture.current = { v: cur, dist, mid, moved: gesture.current?.moved ?? false, bg }
  }

  return (
    <div
      ref={box}
      className="iv-lightbox"
      role="dialog"
      aria-label={alt}
      onPointerDown={e => {
        if ((e.target as HTMLElement).closest('button')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (ptrs.current.size === 1) gesture.current = null
        // pointer capture membuat target pointerup selalu kotak ini, jadi asal sentuhan dicatat di sini
        start(v, ptrs.current.size === 1 ? e.target === e.currentTarget : undefined)
      }}
      onPointerMove={e => {
        const g = gesture.current
        if (!g || !ptrs.current.has(e.pointerId)) return
        ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        const pts = [...ptrs.current.values()]
        if (pts.length > 1 && g.dist) {
          const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }
          const z = zoomAt(g.v, (g.v.s * Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)) / g.dist, g.mid.x, g.mid.y)
          setV(z.s === 1 ? z : { ...z, x: z.x + mid.x - g.mid.x, y: z.y + mid.y - g.mid.y })
          g.moved = true
        } else {
          const dx = pts[0].x - g.mid.x
          const dy = pts[0].y - g.mid.y
          if (Math.abs(dx) + Math.abs(dy) > 4) g.moved = true
          if (g.v.s > 1) setV({ ...g.v, x: g.v.x + dx, y: g.v.y + dy })
        }
      }}
      onPointerUp={e => {
        ptrs.current.delete(e.pointerId)
        const g = gesture.current
        if (ptrs.current.size) return start(v)
        // klik tanpa menggeser di luar gambar menutup
        if (g && !g.moved && g.bg) onClose()
      }}
      onPointerCancel={e => {
        ptrs.current.delete(e.pointerId)
      }}
      onDoubleClick={e => setV(cur => (cur.s > 1 ? { s: 1, x: 0, y: 0 } : zoomAt(cur, 2.5, e.clientX, e.clientY)))}
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})`, cursor: v.s > 1 ? 'grab' : 'zoom-in' }}
      />
      <button className="iv-lightbox-close iv-icon-btn" onClick={onClose} aria-label="Tutup"><I n="close" /></button>
      <div className="iv-lightbox-bar">
        <button onClick={() => setV(cur => zoomAt(cur, cur.s / 1.5, innerWidth / 2, innerHeight / 2))} aria-label="Perkecil">−</button>
        <button onClick={() => setV({ s: 1, x: 0, y: 0 })} title="Ukuran semula">{Math.round(v.s * 100)}%</button>
        <button onClick={() => setV(cur => zoomAt(cur, cur.s * 1.5, innerWidth / 2, innerHeight / 2))} aria-label="Perbesar">+</button>
      </div>
    </div>
  )
}
