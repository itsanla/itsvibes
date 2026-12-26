import { router, useGlobalSearchParams, usePathname } from 'expo-router'
import { type ReactNode, useEffect } from 'react'
import { useClient } from '../lib/client'
import { CSS } from './styles'
import SettingsDialog from './SettingsDialog'
import ShortcutsDialog from './ShortcutsDialog'
import SearchOverlay from './SearchOverlay'
import { loadLast, remember } from './last'
import { loadProjects } from './project'
import Sidebar, { newSession } from './Sidebar'
import UsagePanel from './UsagePanel'
import TerminalDrawer from './Terminal'
import { getUI, setUI, useUI } from './ui'

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

// Pintasan keyboard global. Sengaja hanya kombinasi yang boleh dicegat browser (Ctrl+N, Ctrl+T, Ctrl+W tidak bisa).
function useHotkeys(termCwd: string, termOn: boolean) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (e.ctrlKey && e.key === '`' && termOn) {
        e.preventDefault()
        setUI({ terminal: getUI().terminal === null ? termCwd : null })
      } else if (mod && k === 'k') {
        e.preventDefault()
        setUI({ sidebarOpen: true, sideMode: 'sesi' })
        setTimeout(() => (document.getElementById('iv-search') as HTMLInputElement | null)?.focus(), 30)
      } else if (mod && e.shiftKey && k === 'o') {
        e.preventDefault()
        newSession()
      } else if (mod && k === 'b') {
        e.preventDefault()
        setUI({ sidebarOpen: !getUI().sidebarOpen })
      } else if (mod && k === '\\') {
        e.preventDefault()
        setUI({ panelOpen: !getUI().panelOpen })
      } else if ((mod && k === '/') || (!mod && e.key === '?' && !typing(e.target))) {
        e.preventDefault()
        setUI({ shortcuts: true })
      } else if (!mod && e.key === '/' && !typing(e.target)) {
        e.preventDefault()
        document.getElementById('iv-composer')?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [termCwd, termOn])
}

export default function Shell({ children }: { children: ReactNode }) {
  const c = useClient()
  const ui = useUI()
  const path = usePathname()

  // judul tab: jumlah permintaan yang menunggu, atau tanda sedang berjalan
  const runs = [...c.runs.values()]
  const pending = runs.reduce((n, r) => n + r.pending.length, 0)
  const running = runs.some(r => r.status === 'running' || r.status === 'starting')
  const activeId = /^\/session\/([^/]+)/.exec(path)?.[1]
  const sessionTitle = activeId ? c.sessions.find(s => s.id === activeId)?.title : undefined
  const title = `${pending ? `(${pending}) ` : running ? '● ' : ''}${sessionTitle ? `${sessionTitle} · ` : ''}itsvibes`
  useEffect(() => {
    document.title = title
  }, [title])

  // sesi dan folder terakhir dibuka diingat di Bima (khusus web), dipakai tab Sesi/Folder di sidebar
  const folderPath = useGlobalSearchParams<{ path?: string }>().path
  useHotkeys((path === '/folder' || path === '/code') && folderPath ? folderPath : '~', c.terminalEnabled)
  const signedIn = c.ready && c.paired
  useEffect(() => {
    if (!signedIn) return
    loadLast(c)
    loadProjects(c)
  }, [c, signedIn])
  useEffect(() => {
    if (!signedIn) return
    if (activeId) remember(c, { chat: activeId })
    else if (path === '/folder' && folderPath) remember(c, { folder: folderPath })
  }, [c, signedIn, activeId, path, folderPath])

  const toast = c.toast
  // layar browser dibuka di tab sendiri: tanpa sidebar
  if (path === '/browser') return <><style>{CSS}</style>{c.ready ? children : <div className="iv-center">Memuat…</div>}</>
  return (
    <>
      <style>{CSS}</style>
      {!c.ready ? <div className="iv-center">Memuat…</div> : (
        <div className="iv-app">
          {c.paired && ui.sidebarOpen ? <Sidebar /> : null}
          <main className="iv-main" style={{ flexDirection: 'column' }}>
            {c.conn === 'unauthorized' ? (
              <div className="iv-banner err">
                Token browser ini tidak berlaku lagi (mungkin dicabut).
                <button className="iv-btn" onClick={() => void c.logout().then(() => router.replace('/pair'))}>Pasangkan ulang</button>
              </div>
            ) : null}
            <div style={{ flex: 1, display: 'flex', minHeight: 0, minWidth: 0 }}>{children}</div>
            {ui.terminal !== null && c.terminalEnabled && c.paired ? <TerminalDrawer key={ui.terminal} cwd={ui.terminal} /> : null}
          </main>
        </div>
      )}
      {ui.panelOpen ? <UsagePanel key={activeId ?? 'new'} id={activeId} /> : null}
      {ui.settings ? <SettingsDialog /> : null}
      {ui.shortcuts ? <ShortcutsDialog /> : null}
      {ui.search ? <SearchOverlay /> : null}
      {toast ? <div className="iv-toast" role="status">{toast}</div> : null}
    </>
  )
}
