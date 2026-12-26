// Simpanan kecil yang dibaca langsung (tanpa menunggu), untuk pilihan dan riwayat yang bukan rahasia. Di Android satu berkas JSON di
// folder aplikasi yang dimuat sekali saat aplikasi dibuka; versi web ada di kv.web.ts (localStorage).

const mem = new Map<string, string>()

const file = async () => {
  const FS = await import('expo-file-system/legacy')
  return FS.documentDirectory ? { FS, path: `${FS.documentDirectory}kv.json` } : null
}

const ready = (async () => {
  try {
    const f = await file()
    if (!f) return
    const saved = JSON.parse(await f.FS.readAsStringAsync(f.path)) as Record<string, unknown>
    for (const [k, v] of Object.entries(saved)) if (typeof v === 'string' && !mem.has(k)) mem.set(k, v)
  } catch {
    // belum pernah disimpan
  }
})()

let timer: ReturnType<typeof setTimeout> | undefined
export const kv = {
  ready, // tunggu ini sebelum menulis nilai yang disusun dari isi lama, supaya isi lama tidak tertimpa
  get: (key: string): string | null => mem.get(key) ?? null,
  set: (key: string, value: string) => {
    mem.set(key, value)
    clearTimeout(timer)
    timer = setTimeout(() => {
      void ready
        .then(file)
        .then(f => f?.FS.writeAsStringAsync(f.path, JSON.stringify(Object.fromEntries(mem))))
        .catch(() => undefined)
    }, 300)
  },
}
