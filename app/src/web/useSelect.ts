import { type MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from 'react'

// Pilih banyak item di penjelajah berkas seperti di desktop: seret kotak (blok), Ctrl+klik, Shift+klik, Ctrl+A, Esc.
// Item ditandai atribut data-name di dalam badan yang bergulir (ref `body`).

export interface Box { left: number; top: number; width: number; height: number }
interface Mods { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }

const NONE = new Set<string>()
// klik di sini tidak memulai seretan: menu baris, popover, bilah pilihan, dan kolom ketik
const NO_DRAG = 'input, textarea, .iv-tree-act, .iv-pop, .iv-ctx, .iv-selbar, .iv-fv-note.link'

export function useSelect(folder: string | undefined, names: string[], enabled: boolean) {
  const [state, setState] = useState<{ folder?: string; names: Set<string> }>({ names: NONE })
  const [box, setBox] = useState<Box | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const anchor = useRef<string | null>(null)
  const dragged = useRef(false)
  const stopDrag = useRef<() => void>(() => undefined)
  // pilihan milik satu folder: pindah folder mengosongkannya, item yang hilang setelah dimuat ulang ikut gugur
  const sel = state.folder === folder && state.names.size ? new Set(names.filter(n => state.names.has(n))) : NONE
  const set = (next: Set<string>) => setState({ folder, names: next })
  const clear = () => setState({ names: NONE })

  const live = useRef({ names, count: sel.size, set, clear })
  useEffect(() => {
    live.current = { names, count: sel.size, set, clear }
  })
  useEffect(() => () => stopDrag.current(), [])

  useEffect(() => {
    if (!enabled) return
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input, textarea, select, [contenteditable]')) return
      // menu, drawer, atau dialog yang terbuka di atas daftar menangani tombolnya sendiri
      if (document.querySelector('.iv-ctx, .iv-pop, .iv-drawer, .iv-dialog')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        live.current.set(new Set(live.current.names))
      } else if (e.key === 'Escape' && live.current.count) live.current.clear()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [enabled])

  // true = klik dipakai untuk memilih, jadi item tidak dibuka
  const pick = (e: Mods, name: string): boolean => {
    const add = e.ctrlKey || e.metaKey
    if (e.shiftKey) {
      const from = names.indexOf(anchor.current ?? '')
      const to = names.indexOf(name)
      const range = from < 0 ? [name] : names.slice(Math.min(from, to), Math.max(from, to) + 1)
      set(new Set([...(add ? sel : []), ...range]))
      return true
    }
    anchor.current = name
    if (!add) {
      clear()
      return false
    }
    const next = new Set(sel)
    if (!next.delete(name)) next.add(name)
    set(next)
    return true
  }

  const onMouseDown = (e: ReactMouseEvent) => {
    dragged.current = false
    const el = body.current
    const target = e.target as Element
    if (!enabled || e.button !== 0 || !el || target.closest(NO_DRAG)) return
    if (target === el && e.clientX - el.getBoundingClientRect().left >= el.clientWidth) return // bilah gulir
    const keep = e.ctrlKey || e.metaKey || e.shiftKey
    const base = keep ? sel : NONE
    const onItem = !!target.closest('[data-name]')
    const x0 = e.clientX
    const y0 = e.clientY + el.scrollTop // ikut isi, supaya titik awal tetap di tempatnya saat daftar bergulir
    let x = e.clientX
    let y = e.clientY
    const update = () => {
      const sy = y0 - el.scrollTop
      const r = { left: Math.min(x0, x), right: Math.max(x0, x), top: Math.min(sy, y), bottom: Math.max(sy, y) }
      const hit = new Set(base)
      for (const item of el.querySelectorAll<HTMLElement>('[data-name]')) {
        const b = item.getBoundingClientRect()
        if (b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) hit.add(item.dataset.name!)
      }
      const view = el.getBoundingClientRect()
      const top = Math.max(r.top, view.top)
      setBox({ left: r.left, top, width: r.right - r.left, height: Math.max(0, Math.min(r.bottom, view.bottom) - top) })
      live.current.set(hit)
    }
    const move = (ev: MouseEvent) => {
      x = ev.clientX
      y = ev.clientY
      if (!dragged.current && Math.abs(x - x0) + Math.abs(y + el.scrollTop - y0) < 6) return
      dragged.current = true
      const view = el.getBoundingClientRect()
      if (y > view.bottom - 30) el.scrollTop += 16
      else if (y < view.top + 30) el.scrollTop -= 16
      update()
    }
    const scroll = () => {
      if (dragged.current) update()
    }
    const up = () => {
      stopDrag.current()
      setBox(null)
      // klik di ruang kosong tanpa menyeret mengosongkan pilihan
      if (!dragged.current && !keep && !onItem) live.current.clear()
      // klik susulan dari seretan datang segera setelah mouseup; sesudah itu klik (juga Enter) berlaku lagi
      setTimeout(() => (dragged.current = false), 0)
    }
    stopDrag.current = () => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
      el.removeEventListener('scroll', scroll)
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
    el.addEventListener('scroll', scroll)
  }

  // klik yang mengakhiri seretan tidak boleh membuka item
  const onClickCapture = (e: ReactMouseEvent) => {
    if (!dragged.current) return
    e.preventDefault()
    e.stopPropagation()
  }

  return { sel, box, pick, clear, bind: { ref: body, onMouseDown, onClickCapture } }
}
