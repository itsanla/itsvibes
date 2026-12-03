import { router } from 'expo-router'
import { type ReactNode, useEffect, useState } from 'react'
import { I, Popover, setUI } from './ui'

// Bagian yang dipakai bersama oleh daftar pintasan di sidebar (FolderPanel) dan penjelajah berkas di area utama (FolderView).

export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
export const join = (dir: string, name: string) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`)

// "Buka sesi di sini": layar Sesi baru dengan folder kerja ini (index.web.tsx membaca ?cwd=)
export function sessionHere(path: string) {
  setUI({ sideMode: 'sesi' })
  router.push(`/?cwd=${encodeURIComponent(path)}`)
  setTimeout(() => document.getElementById('iv-composer')?.focus(), 80)
}

// ---------- riwayat folder, seperti tombol mundur/maju di browser berkas ----------
// pindah lewat openFolder menambah entri; tombol mundur/maju hanya berjalan di dalamnya

const hist: string[] = []
let at = -1
const histListeners = new Set<() => void>()
const histNotify = () => histListeners.forEach(l => l())

export function useHistPos(): number {
  const [, force] = useState(0)
  useEffect(() => {
    const l = () => force(x => x + 1)
    histListeners.add(l)
    return () => {
      histListeners.delete(l)
    }
  }, [])
  return at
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

// isi folder di area utama, ?path= berisi folder yang sedang dibuka
export const openFolder = (path: string) => {
  pushHist(path)
  router.push(`/folder?path=${encodeURIComponent(path)}`)
}

export function histGo(by: number) {
  const j = at + by
  if (j < 0 || j >= hist.length) return
  at = j
  histNotify()
  router.push(`/folder?path=${encodeURIComponent(hist[at])}`)
}

const GIT_TITLE: Record<string, string> = { M: 'Diubah', A: 'Ditambahkan', D: 'Dihapus', R: 'Diganti nama', U: 'Konflik', '?': 'Belum dilacak git', '*': 'Ada perubahan di dalamnya' }
export function GitMark({ code }: { code?: string }) {
  if (!code) return null
  // tampilan ala VS Code: U = belum dilacak, ! = konflik
  return code === '*' ? <span className="iv-git dot" title={GIT_TITLE[code]} /> : <span className={`iv-git g${code === '?' ? 'u' : code}`} title={GIT_TITLE[code]}>{code === '?' ? 'U' : code === 'U' ? '!' : code}</span>
}

// tombol titik tiga di ujung baris; klik di menunya tidak ikut membuka baris
export function RowMenu({ children }: { children: (close: () => void) => ReactNode }) {
  return (
    <span className="iv-tree-act" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
      <Popover dir="down" trigger={(o, toggle) => <button className={`iv-icon-btn${o ? ' on' : ''}`} onClick={toggle} title="Lainnya"><I n="dots" s={16} /></button>}>
        {children}
      </Popover>
    </span>
  )
}
