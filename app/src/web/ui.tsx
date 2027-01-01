import { type CSSProperties, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

// ---------- keadaan antarmuka desktop (disimpan di localStorage) ----------

// sideMode: isi sidebar, daftar sesi, pintasan folder (mode Folder), pohon berkas project (mode Kode, codeRoot = folder project), grup kredensial (Cred), atau sesi terminal (Terminal)
interface UIState { sidebarOpen: boolean; sidebarWidth: number; sideMode: 'sesi' | 'folder' | 'kode' | 'cred' | 'terminal'; codeRoot?: string; panelOpen: boolean; terminal: string | null; settings: boolean; shortcuts: boolean; search: boolean; prompts: boolean }
const KEY = 'itsvibes.ui'
const defaults: UIState = { sidebarOpen: true, sidebarWidth: 300, sideMode: 'sesi', panelOpen: false, terminal: null, settings: false, shortcuts: false, search: false, prompts: false }

function load(): UIState {
  try {
    return { ...defaults, ...JSON.parse(window.localStorage.getItem(KEY) ?? '{}'), settings: false, shortcuts: false, panelOpen: false, terminal: null, search: false, prompts: false }
  } catch {
    return defaults
  }
}

let state = load()
const listeners = new Set<() => void>()

export function setUI(patch: Partial<UIState>) {
  state = { ...state, ...patch }
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ sidebarOpen: state.sidebarOpen, sidebarWidth: state.sidebarWidth, sideMode: state.sideMode, codeRoot: state.codeRoot }))
  } catch {
    // mode privat: pengaturan tampilan tidak disimpan
  }
  for (const l of listeners) l()
}

export const getUI = () => state

export function useUI(): UIState {
  return useSyncExternalStore(
    cb => {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
    () => state,
  )
}

// ---------- ikon garis 24x24 ----------

const PATHS: Record<string, string[]> = {
  close: ['M6 6l12 12', 'M18 6L6 18'],
  menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  plus: ['M12 5v14', 'M5 12h14'],
  search: ['M20 20l-4.5-4.5', 'M11 17a6 6 0 1 0 0-12 6 6 0 0 0 0 12z'],
  chevronRight: ['M9 6l6 6-6 6'],
  chevronDown: ['M6 9l6 6 6-6'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  copy: ['M9 9h10v11H9z', 'M5 15V4h10'],
  send: ['M12 19V5', 'M6 11l6-6 6 6'],
  arrowDown: ['M12 5v14', 'M6 13l6 6 6-6'],
  paperclip: ['M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.2a1.7 1.7 0 0 1-2.4-2.4L14.5 7.6'],
  panel: ['M4 5h16v14H4z', 'M15 5v14'],
  sidebar: ['M4 5h16v14H4z', 'M9 5v14'],
  refresh: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 5v6h-6'],
  bell: ['M6 16V11a6 6 0 0 1 12 0v5l2 2H4z', 'M10 21h4'],
  shield: ['M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z'],
  folder: ['M3 6h6l2 2h10v11H3z'],
  terminal: ['M4 5h16v14H4z', 'M7 10l3 2-3 2', 'M12 15h5'],
  chat: ['M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z'],
  code: ['M8.5 7L3.5 12l5 5', 'M15.5 7l5 5-5 5', 'M13.5 5l-3 14'],
  key: ['M14.5 14a5 5 0 1 0-4.6-3.1L3 17.8V21h3.2v-2h2v-2h2l1.6-1.6a5 5 0 0 0 2.7.6z', 'M16.5 8.5h.01'],
  pencil: ['M4 20h4L19 9l-4-4L4 16z', 'M13.5 6.5l4 4'],
  file: ['M6 3h8l4 4v14H6z', 'M14 3v4h4'],
  globe: ['M3 12h18', 'M12 3c3 3.2 3 14.8 0 18', 'M12 3c-3 3.2-3 14.8 0 18', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z'],
  agent: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z'],
  tool: ['M14.5 5.5a4 4 0 0 0-5 5L4 16l4 4 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-3-3z'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v5', 'M14 11v5'],
  list: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4.5 6h.01', 'M4.5 12h.01', 'M4.5 18h.01'],
  gear: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'],
  arrowLeft: ['M19 12H5', 'M11 6l-6 6 6 6'],
  arrowRight: ['M5 12h14', 'M13 6l6 6-6 6'],
  upload: ['M12 15V4', 'M7 9l5-5 5 5', 'M5 20h14'],
  download: ['M12 4v11', 'M7 10l5 5 5-5', 'M5 20h14'],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v6H4V6h6'],
  expand: ['M14 4h6v6', 'M20 4l-7 7', 'M10 20H4v-6', 'M4 20l7-7'],
  shrink: ['M13 5v6h6', 'M20 4l-7 7', 'M11 19v-6H5', 'M4 20l7-7'],
  keyboard: ['M3 6h18v12H3z', 'M7 10h.01', 'M11 10h.01', 'M15 10h.01', 'M7 14h10'],
  pin: ['M12 16v5', 'M9 3h6l-1 6 3 3v2H7v-2l3-3z'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  arrowUp: ['M12 19V5', 'M6 11l6-6 6 6'],
  grid: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  home: ['M3.5 11.5L12 4l8.5 7.5', 'M5.5 10v10h4.5v-5.5h4V20h4.5V10'],
  folderSearch: ['M3 18V6h6l2 2h10v4', 'M3 18h8', 'M17.5 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.7 19.7L22 22'],
  sliders: ['M4 8h7', 'M17 8h3', 'M14 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z', 'M4 16h3', 'M13 16h7', 'M10 18.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z'],
  dots: [],
  stop: [],
}

export function I({ n, s = 18, c = 'currentColor', w = 1.8 }: { n: string; s?: number; c?: string; w?: number }) {
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {(PATHS[n] ?? PATHS.tool).map((d, i) => <path key={i} d={d} />)}
      {n === 'dots' ? [5, 12, 19].map(x => <circle key={x} cx={x} cy={12} r={1.6} fill={c} stroke="none" />) : null}
      {n === 'stop' ? <rect x={7} y={7} width={10} height={10} rx={2} fill={c} stroke="none" /> : null}
    </svg>
  )
}

// ---------- popover dan dialog ----------

export function useOutside(ref: { current: HTMLElement | null }, onOutside: () => void, active: boolean) {
  useEffect(() => {
    if (!active) return
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOutside()
    }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key)
    }
  }, [ref, onOutside, active])
}

// menu mengambang yang menempel pada pemicunya; tertutup lewat klik di luar atau Esc
export function Popover({ trigger, children, dir = 'up', right = false }: {
  trigger: (open: boolean, toggle: (e?: { currentTarget?: EventTarget | null }) => void) => ReactNode
  children: (close: () => void) => ReactNode
  dir?: 'up' | 'down'
  right?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [box, setBox] = useState<CSSProperties>()
  const ref = useRef<HTMLDivElement>(null)
  const close = () => setOpen(false)
  useOutside(ref, close, open)
  // dibuka dengan posisi tetap (fixed) dari kotak pemicunya, supaya tidak terpotong wadah yang bisa digeser (deret chip composer)
  const toggle = (e?: { currentTarget?: EventTarget | null }) => {
    const host = e?.currentTarget instanceof Element ? e.currentTarget.closest('.iv-pop-wrap') : null
    if (!open && host) {
      const r = host.getBoundingClientRect()
      const x = right ? { left: 'auto', right: Math.max(8, window.innerWidth - r.right) } : { left: Math.max(8, Math.min(r.left, window.innerWidth - 388)), right: 'auto' }
      // menu ke bawah yang tidak muat di sisa layar (baris bawah pohon folder) dibuka ke atas
      const up = dir === 'up' || (r.bottom + 280 > window.innerHeight && r.top > 280)
      setBox(up ? { position: 'fixed', top: 'auto', bottom: window.innerHeight - r.top + 8, ...x } : { position: 'fixed', bottom: 'auto', top: r.bottom + 8, ...x })
    }
    setOpen(o => !o)
  }
  // roda mouse atau geser yang memindahkan pemicu menutup menu, supaya tidak tertinggal di tempat lama
  useEffect(() => {
    if (!open) return
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node) || !ref.current?.contains(e.target)) setOpen(false)
    }
    window.addEventListener('scroll', onScroll, true)
    return () => window.removeEventListener('scroll', onScroll, true)
  }, [open])
  return (
    <div className="iv-pop-wrap" ref={ref}>
      {trigger(open, toggle)}
      {open ? <div className={`iv-pop ${dir}${right ? ' right' : ''}`} style={box}>{children(close)}</div> : null}
    </div>
  )
}

// menu klik kanan di posisi kursor, isinya sama dengan menu titik tiga di baris itu
export interface CtxAt { x: number; y: number; items: (close: () => void) => ReactNode }
export function ContextMenu({ at, onClose }: { at: CtxAt; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useOutside(ref, onClose, true)
  // digeser ke dalam layar kalau kursornya dekat tepi kanan atau bawah
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - el.offsetWidth - 8))}px`
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - el.offsetHeight - 8))}px`
  }, [at])
  useEffect(() => {
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node) || !ref.current?.contains(e.target)) onClose()
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])
  return createPortal(
    <div ref={ref} className="iv-pop iv-ctx" style={{ position: 'fixed', left: at.x, top: at.y }} onContextMenu={e => e.preventDefault()}>{at.items(onClose)}</div>,
    document.body,
  )
}

// ctx(items) dipasang di onContextMenu sebuah baris; menu ditaruh sekali di akhir komponen
export function useContextMenu() {
  const [at, setAt] = useState<CtxAt | null>(null)
  const close = useCallback(() => setAt(null), [])
  const ctx = (items: CtxAt['items']) => (e: { preventDefault: () => void; stopPropagation: () => void; clientX: number; clientY: number; target: EventTarget | null }) => {
    if (e.target instanceof HTMLInputElement) return // kolom ketik tetap memakai menu bawaan (tempel, salin)
    e.preventDefault()
    e.stopPropagation()
    setAt({ x: e.clientX, y: e.clientY, items })
  }
  return { ctx, menu: at ? <ContextMenu at={at} onClose={close} /> : null }
}

export function Dialog({ title, onClose, children, width }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <div className="iv-scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="iv-dialog" role="dialog" aria-label={title} style={width ? { maxWidth: width } : undefined}>
        <div className="iv-dialog-head">
          <h3>{title}</h3>
          <button className="iv-icon-btn" onClick={onClose} aria-label="Tutup"><I n="close" /></button>
        </div>
        <div className="iv-dialog-body">{children}</div>
      </div>
    </div>
  )
}

// Drawer dari kanan ke kiri (pola Drawer di alursekolah-app): masuk 420 ms, keluar 240 ms, latar memudar, Esc dan klik latar menutup
// onEscape mengembalikan true kalau Esc sudah ditangani isi drawer; actions: tombol di sebelah tutup
export function Drawer({ title, sub, onClose, children, wide, half, className, actions, onEscape }: {
  title: string; sub?: string; onClose: () => void; children: ReactNode; wide?: boolean; half?: boolean; className?: string; actions?: ReactNode; onEscape?: () => boolean
}) {
  const [out, setOut] = useState(false)
  const close = () => {
    if (out) return
    setOut(true)
    setTimeout(onClose, 240)
  }
  const escRef = useRef(close)
  useEffect(() => {
    escRef.current = () => { if (!onEscape?.()) close() }
  })
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') escRef.current()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  return (
    <div className={`iv-drawer-scrim${out ? ' out' : ''}`} onMouseDown={e => e.target === e.currentTarget && close()}>
      <aside className={`iv-drawer${wide ? ' wide' : ''}${half ? ' half' : ''}${className ? ` ${className}` : ''}`} role="dialog" aria-label={title}>
        <div className="iv-drawer-head">
          <div style={{ minWidth: 0 }}>
            <h3>{title}</h3>
            {sub ? <small>{sub}</small> : null}
          </div>
          <div className="iv-drawer-actions">
            {actions}
            <button className="iv-icon-btn" onClick={close} aria-label="Tutup"><I n="close" /></button>
          </div>
        </div>
        <div className="iv-drawer-body">{children}</div>
      </aside>
    </div>
  )
}

export function copyText(text: string) {
  void navigator.clipboard?.writeText(text)
}
