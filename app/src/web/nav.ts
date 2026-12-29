import { router } from 'expo-router'
import { useSyncExternalStore } from 'react'
import type { SessionSummary } from '../../../shared/protocol'
import type { client } from '../lib/client'
import { getLast } from './last'
import { getUI, setUI } from './ui'

// Perpindahan tab, sesi, dan kolom ketik yang dipakai bersama oleh klik di sidebar dan pintasan keyboard.

type Client = typeof client
export type Tab = 'sesi' | 'folder' | 'cred' | 'terminal'

// tab sidebar sekaligus berpindah halaman: ke sesi atau folder yang terakhir dibuka di web ini
export function showTab(c: Client, tab: Tab) {
  const path = window.location.pathname
  setUI({ sideMode: tab })
  if (tab === 'sesi') {
    if (!/^\/(folder|code|cred|terminal)/.test(path)) return
    const id = getLast().chat
    router.push(id && (!c.sessions.length || c.sessions.some(s => s.id === id)) ? `/session/${id}` : '/')
  } else if (tab === 'folder') {
    if (path.startsWith('/folder')) return
    const folder = getLast().folder
    router.push(folder ? `/folder?path=${encodeURIComponent(folder)}` : '/folder')
  } else if (tab === 'cred') {
    if (!path.startsWith('/cred')) router.push('/cred?new=1')
  } else if (!path.startsWith('/terminal')) {
    router.push('/terminal') // sesi terminal yang terakhir dipakai (TermView memilihnya sendiri bila ?id= kosong)
  }
}

// halaman tujuan baru terpasang setelah navigasi: tunggu elemennya sampai sekitar satu detik
function whenReady(find: () => HTMLElement | null | undefined, then: (el: HTMLElement) => void, tries = 20) {
  const el = find()
  if (el) then(el)
  else if (tries) setTimeout(() => whenReady(find, then, tries - 1), 50)
}

const composer = () => document.getElementById('iv-composer') as HTMLTextAreaElement | null

export function focusComposer(c: Client) {
  if (!composer()) showTab(c, 'sesi')
  whenReady(composer, el => {
    const ta = el as HTMLTextAreaElement
    if (document.activeElement === ta) return
    ta.focus()
    ta.setSelectionRange(ta.value.length, ta.value.length)
  })
}

// ---------- urutan sesi ----------

function bucket(ms: number): string {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const day = 86_400_000
  if (ms >= today.getTime()) return 'Hari ini'
  if (ms >= today.getTime() - day) return 'Kemarin'
  if (ms >= today.getTime() - 7 * day) return '7 hari terakhir'
  if (ms >= today.getTime() - 30 * day) return 'Lebih dari seminggu lalu'
  return 'Lebih dari sebulan lalu'
}

export interface SessionGroup { label: string; items: SessionSummary[] }

export function groupSessions(sessions: SessionSummary[]): SessionGroup[] {
  const list = [...sessions].sort((a, b) => (b.lastAt ?? b.mtime) - (a.lastAt ?? a.mtime))
  const attention = list.filter(s => s.pending > 0 || s.status === 'waiting')
  const running = list.filter(s => !attention.includes(s) && (s.status === 'running' || s.status === 'starting'))
  const rest = list.filter(s => !attention.includes(s) && !running.includes(s))
  const groups: SessionGroup[] = []
  if (attention.length) groups.push({ label: 'Perlu jawaban', items: attention })
  if (running.length) groups.push({ label: 'Berjalan', items: running })
  for (const s of rest) {
    const label = bucket(s.lastAt ?? s.mtime)
    const g = groups.find(x => x.label === label)
    if (g) g.items.push(s)
    else groups.push({ label, items: [s] })
  }
  return groups
}

// urutan yang sedang tampil di sidebar (ikut kotak cari dan urutan yang dikunci); null = daftar sesi tidak tampil
let shown: string[] | null = null
export const setShownSessions = (ids: string[] | null) => {
  shown = ids
}

export function openNth(c: Client, n: number) {
  const id = (shown ?? groupSessions(c.sessions).flatMap(g => g.items).map(s => s.id))[n - 1]
  if (!id) return
  setUI({ sideMode: 'sesi', search: false, prompts: false })
  if (window.location.pathname !== `/session/${id}`) {
    // kolom ketik sesi lama masih terpasang sampai halaman berganti, jadi yang ditunggu adalah kolom ketik yang baru
    const old = composer()
    router.push(`/session/${id}`)
    whenReady(() => (composer() === old ? null : composer()), el => el.focus())
  } else composer()?.focus()
}

// ---------- Alt ditahan dan fokus sidebar ----------

// hold: urutan sesi dikunci (Alt ditahan, atau sidebar sedang ditelusuri dengan keyboard); badge: nomor 1-9 ditampilkan
interface Keys { alt: boolean; badge: boolean; browse: boolean }
let keys: Keys = { alt: false, badge: false, browse: false }
const subs = new Set<() => void>()
let badgeTimer: ReturnType<typeof setTimeout> | undefined

function setKeys(patch: Partial<Keys>) {
  const next = { ...keys, ...patch }
  if (next.alt === keys.alt && next.badge === keys.badge && next.browse === keys.browse) return
  keys = next
  for (const s of subs) s()
}
export const getKeys = () => keys
export const useKeys = () => useSyncExternalStore(cb => {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}, () => keys)

export function holdAlt(down: boolean) {
  if (down === keys.alt) return
  clearTimeout(badgeTimer)
  setKeys({ alt: down, badge: false })
  // nomor muncul sesaat kemudian, supaya tidak berkedip saat menekan Alt+huruf dengan cepat
  if (down) badgeTimer = setTimeout(() => setKeys({ badge: true }), 180)
}
export const setBrowse = (browse: boolean) => setKeys({ browse })

const sideRows = () => [...document.querySelectorAll<HTMLElement>('.iv-side .iv-item[tabindex], .iv-side .iv-tree-row[tabindex]')].filter(el => el.offsetParent)

export function focusSidebar() {
  if (!getUI().sidebarOpen) setUI({ sidebarOpen: true })
  whenReady(() => sideRows().find(el => el.classList.contains('active')) ?? sideRows()[0], el => {
    setBrowse(true)
    el.focus()
  })
}

// pindah baris di sidebar; true = tombolnya dipakai
export function moveInSidebar(key: string): boolean {
  const rows = sideRows()
  const at = rows.indexOf(document.activeElement as HTMLElement)
  if (at < 0) return false
  const to = key === 'ArrowDown' || key === 'PageDown' ? at + 1 : key === 'ArrowUp' || key === 'PageUp' ? at - 1 : key === 'Home' ? 0 : key === 'End' ? rows.length - 1 : -2
  if (to === -2) return false
  setBrowse(true)
  rows[Math.max(0, Math.min(rows.length - 1, to))].focus()
  return true
}
