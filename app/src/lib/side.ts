import { router } from 'expo-router'
import { useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { drawer } from './drawer'
import { codeUrl, lastCodeFile } from './projects'

// Keadaan sidebar HP (pasangan web/ui.ts): tab yang dibuka (Sesi, Folder, Kode, Cred, Terminal), project mode Kode, dan penampilan Drive.
// Disimpan di berkas aplikasi supaya tetap sama setelah aplikasi dibuka ulang.

export type SideMode = 'sesi' | 'folder' | 'kode' | 'cred' | 'terminal'
export type Sort = 'name' | 'mtime' | 'size'
export type View = 'list' | 'grid'
export interface Side { mode: SideMode; codeRoot?: string; all: boolean; sort: Sort; view: View }

let side: Side = { mode: 'sesi', all: false, sort: 'name', view: 'list' }
const subs = new Set<() => void>()

const prefsFile = async () => {
  if (Platform.OS === 'web') return null
  const FS = await import('expo-file-system/legacy')
  return FS.documentDirectory ? { FS, path: `${FS.documentDirectory}sidebar-folders.json` } : null
}

void prefsFile()
  .then(f => f && f.FS.readAsStringAsync(f.path))
  .then(raw => {
    if (!raw) return
    const v = JSON.parse(raw) as Partial<Side>
    side = {
      mode: v.mode === 'folder' || v.mode === 'kode' || v.mode === 'cred' || v.mode === 'terminal' ? v.mode : 'sesi',
      codeRoot: typeof v.codeRoot === 'string' ? v.codeRoot : undefined,
      all: !!v.all,
      sort: v.sort === 'mtime' || v.sort === 'size' ? v.sort : 'name',
      view: v.view === 'grid' ? 'grid' : 'list',
    }
    subs.forEach(f => f())
  })
  .catch(() => undefined) // belum pernah disimpan

let timer: ReturnType<typeof setTimeout> | undefined
export function setSide(p: Partial<Side>) {
  side = { ...side, ...p }
  subs.forEach(f => f())
  clearTimeout(timer)
  timer = setTimeout(() => {
    void prefsFile()
      .then(f => f && f.FS.writeAsStringAsync(f.path, JSON.stringify(side)))
      .catch(() => undefined)
  }, 400)
}

export function useSide(): Side {
  return useSyncExternalStore(
    f => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => side,
  )
}

// "Buka sesi di sini": layar Sesi baru dengan folder kerja ini
export function sessionHere(path: string) {
  drawer.close()
  setSide({ mode: 'sesi' })
  router.replace(`/new?cwd=${encodeURIComponent(path)}`)
}

// mode Kode untuk satu project, melanjutkan berkas terakhirnya
export function openCode(root: string) {
  drawer.close()
  setSide({ mode: 'kode', codeRoot: root })
  router.replace(codeUrl(root, lastCodeFile(root)))
}

// tombol "Kembali ke folder" di mode Kode
export function leaveCode(root: string) {
  setSide({ mode: 'folder' })
  openFolder(root.replace(/\/+$/, '') || '/')
}

// ---------- riwayat Drive, seperti tombol mundur/maju di browser berkas ----------
// pindah lewat openFolder menambah entri; mundur/maju (dan tombol back Android) hanya berjalan di dalamnya

const hist: string[] = []
let at = -1
const histSubs = new Set<() => void>()
const histNotify = () => histSubs.forEach(l => l())

export function useHistPos(): number {
  return useSyncExternalStore(
    f => {
      histSubs.add(f)
      return () => histSubs.delete(f)
    },
    () => at,
  )
}
export const histLen = () => hist.length

export function pushHist(path: string) {
  if (hist[at] === path) return
  hist.splice(at + 1)
  hist.push(path)
  if (hist.length > 100) hist.shift()
  at = hist.length - 1
  histNotify()
}

export const folderUrl = (path: string) => `/folder?path=${encodeURIComponent(path)}`

// isi folder di layar Drive
export function openFolder(path: string) {
  drawer.close()
  pushHist(path)
  router.replace(folderUrl(path))
}

export function histGo(by: number): boolean {
  const j = at + by
  if (j < 0 || j >= hist.length) return false
  at = j
  histNotify()
  router.replace(folderUrl(hist[at]))
  return true
}
