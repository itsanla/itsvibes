// Riwayat prompt yang berhasil terkirim, untuk PgUp/PgDn di kolom ketik web (seperti riwayat bash). Terbaru paling akhir.
// Satu daftar untuk semua sesi, di localStorage, maks 200 entri.
const KEY = 'itsvibes.history'
const MAX = 200

export function loadPrompts(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function recordPrompt(text: string) {
  const t = text.trim()
  if (!t) return
  const list = loadPrompts()
  if (list[list.length - 1] === t) return
  list.push(t)
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)))
  } catch {
    // penyimpanan penuh atau mode privat: riwayat tidak tersimpan
  }
}
