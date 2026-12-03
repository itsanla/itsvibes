import { useSyncExternalStore } from 'react'
import type { client } from './client'

type Client = typeof client

// Path project yang dihubungkan ke tiap sesi (disimpan di Bima, sama di web dan HP), dan berkas terakhir per project di mode Kode.

let map: Record<string, string> = {}
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

export function useProjects(): Record<string, string> {
  return useSyncExternalStore(
    cb => {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
    () => map,
  )
}

export function loadProjects(c: Client) {
  c.projects().then(m => {
    map = m
    emit()
  }, () => undefined)
}

// path = null memutus hubungan; galat dari server (path salah, di luar folder yang diizinkan) dilempar ke pemanggil
export async function linkProject(c: Client, session: string, path: string | null) {
  map = await c.setProject(session, path)
  emit()
}

// berkas terakhir dibuka per project, supaya kembali ke mode Kode melanjutkan berkas yang sama
const lastFile = new Map<string, string>()
export const rememberCodeFile = (root: string, file?: string) => {
  if (file) lastFile.set(root, file)
  else lastFile.delete(root)
}
export const lastCodeFile = (root: string) => lastFile.get(root)

export const codeUrl = (root: string, file?: string) => `/code?path=${encodeURIComponent(root)}${file ? `&file=${encodeURIComponent(file)}` : ''}`
