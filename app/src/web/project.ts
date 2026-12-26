import { router } from 'expo-router'
import { codeUrl, lastCodeFile } from '../lib/projects'
import { openFolder } from './FolderParts'
import { setUI } from './ui'

// Pintu masuk dan keluar mode Kode di desktop. Daftar project per sesi ada di lib/projects (dipakai juga oleh HP).

export { codeUrl, lastCodeFile, linkProject, loadProjects, rememberCodeFile, useProjects } from '../lib/projects'

export function openCode(root: string) {
  setUI({ sideMode: 'kode', codeRoot: root, sidebarOpen: true })
  router.push(codeUrl(root, lastCodeFile(root)))
}

// tombol "Kembali ke folder": daftar pintasan di sidebar, isi folder project ini di area utama
export function leaveCode(root: string) {
  setUI({ sideMode: 'folder' })
  openFolder(root.replace(/\/+$/, '') || '/')
}
