import { kv } from './kv'

// Riwayat prompt yang berhasil terkirim, untuk Alt+panah di kolom ketik web (seperti riwayat bash) dan tombol riwayat di HP.
// Di web daftar ini hanya salinan cepat; cadangan lengkapnya di Bima (web/promptStore.ts).
// Terbaru paling akhir. Satu daftar untuk semua sesi, disimpan di perangkat ini, maks 200 entri.
const KEY = 'itsvibes.history'
const MAX = 200

export function loadPrompts(): string[] {
  try {
    const v = JSON.parse(kv.get(KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function savePrompts(list: string[]) {
  kv.set(KEY, JSON.stringify(list.slice(-MAX)))
}

export function recordPrompt(text: string) {
  const t = text.trim()
  if (!t) return
  void kv.ready.then(() => {
    const list = loadPrompts()
    if (list[list.length - 1] !== t) kv.set(KEY, JSON.stringify([...list, t].slice(-MAX)))
  })
}
