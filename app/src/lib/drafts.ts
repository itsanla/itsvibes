import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { storage } from './storage'
import type { Attachment } from './images'

// Draf pesan yang belum terkirim, per sesi ('new' untuk sesi baru). Teks disimpan di SecureStore; lampiran (base64 besar)
// sebagai berkas JSON di folder dokumen aplikasi. Keduanya bertahan saat aplikasi ditutup.
const KEY = 'itsvibes.draft.'
const MAX_PERSIST = 1800 // batas praktis SecureStore (~2 KB)
const mem = new Map<string, { text: string; att: Attachment[] }>()
const entry = (key: string) => {
  let e = mem.get(key)
  if (!e) mem.set(key, (e = { text: '', att: [] }))
  return e
}

export function useDraftText(key: string): [string, (v: string) => void] {
  const [text, set] = useState(() => mem.get(key)?.text ?? '')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    if (mem.get(key)?.text) return
    let live = true
    storage.get(KEY + key).then(v => {
      if (live && v) {
        entry(key).text = v
        set(cur => cur || v)
      }
    }, () => undefined)
    return () => { live = false }
  }, [key])

  const setText = useCallback(
    (v: string) => {
      set(v)
      entry(key).text = v
      clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        if (v) storage.set(KEY + key, v.slice(0, MAX_PERSIST)).catch(() => undefined)
        else storage.remove(KEY + key).catch(() => undefined)
      }, v ? 400 : 0)
    },
    [key],
  )
  return [text, setText]
}

export function draftAttachments(key: string): Attachment[] {
  return mem.get(key)?.att ?? []
}

// berkas lampiran draf; di web (tanpa FileSystem) lampiran hanya di memori
const fileOf = async (key: string) => {
  if (Platform.OS === 'web') return null
  const FS = await import('expo-file-system/legacy')
  if (!FS.documentDirectory) return null
  return { FS, dir: `${FS.documentDirectory}drafts/`, path: `${FS.documentDirectory}drafts/${key.replace(/[^a-zA-Z0-9-]/g, '_')}.json` }
}

const writeTimer: Record<string, ReturnType<typeof setTimeout>> = {}
export function saveDraftAttachments(key: string, items: Attachment[]) {
  entry(key).att = items
  clearTimeout(writeTimer[key])
  writeTimer[key] = setTimeout(() => {
    void (async () => {
      const f = await fileOf(key)
      if (!f) return
      if (!items.length) return f.FS.deleteAsync(f.path, { idempotent: true })
      await f.FS.makeDirectoryAsync(f.dir, { intermediates: true }).catch(() => undefined)
      await f.FS.writeAsStringAsync(f.path, JSON.stringify(items))
    })().catch(() => undefined)
  }, 500)
}

// lampiran draf dari disk (setelah aplikasi dibuka ulang); foto dibuat ulang dari datanya karena berkas cache-nya bisa sudah hilang
export async function loadDraftAttachments(key: string): Promise<Attachment[]> {
  try {
    const f = await fileOf(key)
    if (!f) return []
    const raw = await f.FS.readAsStringAsync(f.path)
    const items = JSON.parse(raw) as Attachment[]
    return items.map(a => (a.doc ? a : { ...a, uri: `data:${a.mediaType};base64,${a.data}` }))
  } catch {
    return []
  }
}
