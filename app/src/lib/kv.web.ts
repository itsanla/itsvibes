// Versi web dari kv.ts: localStorage. Mode privat atau penyimpanan penuh = nilainya tidak tersimpan.
export const kv = {
  ready: Promise.resolve(),
  get: (key: string): string | null => {
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set: (key: string, value: string) => {
    try {
      window.localStorage.setItem(key, value)
    } catch {
      // tidak tersimpan
    }
  },
}
