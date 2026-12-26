import { useEffect, useState } from 'react'
import type { TreeSearch } from '../../../shared/protocol'
import { useClient } from './client'

// Pencarian di folder yang dibuka dan anak-anaknya, dipakai Drive di web dan HP. Dicari 300 ms setelah berhenti mengetik.
// tick: tombol muat ulang, hasilnya dibaca lagi.

export function useFolderSearch(path: string | undefined, all: boolean, tick: number) {
  const c = useClient()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [res, setRes] = useState<{ key: string; found?: TreeSearch; err?: string }>()
  const word = q.trim()
  const active = open && !!path && word.length >= 2
  const key = `${path}|${all}|${tick}|${word}`

  // pindah folder menutup pencarian; kalau tidak, isi folder baru tertutup hasil pencarian folder lama
  const [at, setAt] = useState(path)
  if (at !== path) {
    setAt(path)
    setOpen(false)
    setQ('')
  }

  useEffect(() => {
    if (!active) return
    let dead = false // jawaban pencarian lama yang datang belakangan tidak boleh menimpa yang baru
    const id = setTimeout(() => {
      c.searchTree(path!, word, all).then(
        found => !dead && setRes({ key, found }),
        e => !dead && setRes({ key, err: e instanceof Error ? e.message : String(e) }),
      )
    }, 300)
    return () => {
      dead = true
      clearTimeout(id)
    }
  }, [c, active, path, word, all, key])

  const cur = active && res?.key === key ? res : undefined
  return {
    open, q, active, setQ,
    searching: active && !cur,
    found: cur?.found,
    err: cur?.err ?? '',
    show: () => setOpen(true),
    close: () => {
      setOpen(false)
      setQ('')
    },
  }
}

export function searchNote(f: TreeSearch): string {
  const more = f.truncated ? `, ${f.truncated} lagi tidak ditampilkan` : ''
  const partial = f.partial ? '. Folder ini terlalu besar untuk ditelusuri sampai habis, buka subfoldernya supaya hasilnya lengkap' : ''
  return `${f.entries.length ? `${f.entries.length} hasil untuk "${f.q}"${more}` : `Tidak ada berkas atau folder yang cocok dengan "${f.q}"`}${partial}`
}
