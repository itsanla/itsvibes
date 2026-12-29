import { useCallback, useState } from 'react'
import type { Attachment } from '../lib/images'
import { readDraft, saveDraft } from './promptStore'

// Draf pesan yang belum terkirim, per sesi ('new' untuk halaman sesi baru). Teks di localStorage (sinkron, langsung ada saat
// dibuka) dan dicadangkan ke Bima (promptStore); lampiran di IndexedDB karena gambar base64 terlalu besar untuk localStorage. Sama-sama bertahan saat aplikasi ditutup.

const DB = 'itsvibes-drafts'
const STORE = 'att'

export function useDraftText(key: string): [string, (v: string) => void] {
  const [text, set] = useState(() => readDraft(key))
  const setText = useCallback(
    (v: string) => {
      set(v)
      saveDraft(key, v)
    },
    [key],
  )
  return [text, setText]
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function loadAttachments(key: string): Promise<Attachment[]> {
  try {
    const db = await open()
    const items = await new Promise<Attachment[] | undefined>((resolve, reject) => {
      const r = db.transaction(STORE).objectStore(STORE).get(key)
      r.onsuccess = () => resolve(r.result as Attachment[] | undefined)
      r.onerror = () => reject(r.error)
    })
    db.close()
    // blob: dari sesi sebelumnya sudah tidak berlaku; gambar dibuat ulang dari datanya
    return (items ?? []).map(a => (a.doc ? a : { ...a, uri: `data:${a.mediaType};base64,${a.data}` }))
  } catch {
    return []
  }
}

export async function saveAttachments(key: string, items: Attachment[]): Promise<void> {
  try {
    const db = await open()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      if (items.length) tx.objectStore(STORE).put(items, key)
      else tx.objectStore(STORE).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // IndexedDB tidak tersedia: lampiran hanya bertahan selama halaman terbuka
  }
}
