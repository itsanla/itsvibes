import { useSyncExternalStore } from 'react'
import { storage } from './storage'

// Sidebar ala Gemini di HP: daftar sesi yang ditarik dari kiri lewat tombol ☰. Keadaan buka/tutup dibagi ke semua layar.
let open = false
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())

export const drawer = {
  open() {
    open = true
    emit()
  },
  close() {
    if (!open) return
    open = false
    emit()
  },
}

export function useDrawerOpen(): boolean {
  return useSyncExternalStore(
    f => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => open,
  )
}

// percakapan terakhir yang dibuka: layar awal aplikasi di HP kembali ke sana
const LAST = 'itsvibes.lastSession'
export const lastSession = {
  get: () => storage.get(LAST).catch(() => null),
  set: (id: string) => void storage.set(LAST, id).catch(() => undefined),
}
