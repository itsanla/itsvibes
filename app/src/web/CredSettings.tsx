import { useEffect, useState } from 'react'
import type { CredSync, DriveFolder, GoogleStatus } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import GoogleConnect from './GoogleConnect'
import { I, setUI, useUI } from './ui'

// Menu Settings di tab Cred: koneksi Google (OAuth2) dan sinkronisasi spreadsheet kredensial. Spreadsheet dibuat di folder Drive
// yang dipilih di sini, satu sheet per jenis (folder di sidebar), dan diperbarui otomatis tiap kali kredensial disimpan atau dihapus.

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const when = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export default function CredSettings() {
  const ui = useUI()
  return (
    <div className="iv-col">
      <div className="iv-head">
        {!ui.sidebarOpen ? <button className="iv-icon-btn" onClick={() => setUI({ sidebarOpen: true })} title="Tampilkan sidebar (Ctrl+B)"><I n="sidebar" /></button> : null}
        <span className="iv-head-title">Settings</span>
      </div>
      <div className="iv-fv-body">
        <GoogleConnect />
        <SyncCard />
      </div>
    </div>
  )
}

function SyncCard() {
  const c = useClient()
  const [gs, setGs] = useState<GoogleStatus | null>(null)
  const [sync, setSync] = useState<CredSync | null>(null)
  const [picking, setPicking] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    c.googleStatus().then(setGs, () => setGs(null))
    c.credSync().then(setSync, e => setErr(errText(e)))
  }, [c])
  // sinkronisasi otomatis berjalan di server: selama berjalan, status dibaca ulang sampai selesai
  useEffect(() => {
    if (!sync?.running) return
    const t = setTimeout(() => c.credSync().then(setSync, () => {}), 2000)
    return () => clearTimeout(t)
  }, [c, sync])

  const act = (p: Promise<CredSync>) => {
    setBusy(true)
    setErr('')
    p.then(
      s => {
        setSync(s)
        setBusy(false)
        if (s.lastError) setErr(s.lastError)
      },
      e => {
        setErr(errText(e))
        setBusy(false)
      },
    )
  }

  const ready = !!gs?.connected && gs.drive
  return (
    <div className="iv-cred-reveal-form">
      <div className="iv-cred-label" style={{ marginTop: 0 }}>Spreadsheet kredensial</div>
      <p className="iv-cred-hint">
        Semua kredensial disalin ke satu spreadsheet di Google Drive, satu sheet per jenis (sama dengan folder di sidebar), <b>termasuk nilainya</b>. Diperbarui otomatis
        beberapa detik setelah kredensial disimpan atau dihapus. Ubah kredensial di sini, bukan di spreadsheet: isinya ditulis ulang tiap sinkronisasi.
      </p>
      {!gs?.connected ? <div className="iv-cred-hint">Hubungkan Google dulu di atas.</div> : null}
      {gs?.connected && !gs.drive ? <div className="iv-folder-err">Koneksi Google ini belum punya izin Drive. Klik <b>Hubungkan ulang</b> di atas dan centang semua izin.</div> : null}
      <div className="iv-cred-sync-row">
        <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="folder" s={16} /></span>
        <span className="iv-cred-sync-path">{sync?.folderPath || (sync?.folderId ? sync.folderId : 'Belum ada folder tujuan')}</span>
        <button className="iv-btn-mini" disabled={!ready || busy} onClick={() => setPicking(p => !p)}>{picking ? 'Tutup' : sync?.folderId ? 'Ganti folder' : 'Pilih folder'}</button>
      </div>
      {picking && ready ? <FolderPicker onPick={(id, p) => { setPicking(false); act(c.setSyncFolder(id, p)) }} /> : null}
      {sync?.folderId ? (
        <div className="iv-cred-sync-row">
          <span className="iv-cred-hint" style={{ flex: 1 }}>
            {sync.running || busy ? <><span className="iv-spin" /> Menyinkronkan…</> : sync.lastSync ? `Terakhir sinkron ${when(sync.lastSync)}` : 'Belum pernah sinkron'}
          </span>
          {sync.url ? <a className="iv-btn-mini" href={sync.url} target="_blank" rel="noreferrer"><I n="external" s={14} /> Buka spreadsheet</a> : null}
          <button className="iv-btn-mini primary" disabled={!ready || busy || sync.running} onClick={() => act(c.runCredSync())}><I n="refresh" s={14} /> Sinkronkan sekarang</button>
        </div>
      ) : null}
      {err || sync?.lastError ? <div className="iv-folder-err">{err || sync?.lastError}</div> : null}
    </div>
  )
}

// penjelajah folder Drive Saya: masuk ke subfolder, kembali lewat jejak di atas, lalu pilih folder yang sedang dibuka
function FolderPicker({ onPick }: { onPick: (id: string, path: string) => void }) {
  const c = useClient()
  const [trail, setTrail] = useState<DriveFolder[]>([{ id: 'root', name: 'Drive Saya' }])
  const [items, setItems] = useState<DriveFolder[] | null>(null)
  const [err, setErr] = useState('')
  const here = trail[trail.length - 1]

  useEffect(() => {
    let live = true
    c.driveFolders(here.id).then(
      f => { if (live) { setItems(f); setErr('') } },
      e => { if (live) setErr(errText(e)) },
    )
    return () => { live = false }
  }, [c, here.id])

  const go = (next: DriveFolder[]) => {
    setItems(null)
    setTrail(next)
  }
  return (
    <div className="iv-cred-picker">
      <div className="iv-cred-crumbs">
        {trail.map((f, i) => (
          <span key={f.id}>
            {i ? <span className="iv-cred-crumb-sep">/</span> : null}
            <button className="iv-cred-crumb" disabled={i === trail.length - 1} onClick={() => go(trail.slice(0, i + 1))}>{f.name}</button>
          </span>
        ))}
      </div>
      <div className="iv-cred-picker-list">
        {err ? <div className="iv-folder-err">{err}</div> : null}
        {!items && !err ? <div className="iv-tree-note"><span className="iv-spin" /> Memuat…</div> : null}
        {items && !items.length ? <div className="iv-tree-note">Tidak ada subfolder.</div> : null}
        {items?.map(f => (
          <div key={f.id} role="button" tabIndex={0} className="iv-tree-row" onClick={() => go([...trail, f])} onKeyDown={e => { if (e.key === 'Enter') go([...trail, f]) }}>
            <span className="iv-tree-ico" style={{ marginLeft: 6 }}><I n="folder" s={15} /></span>
            <span className="iv-tree-name">{f.name}</span>
            <span className="iv-tree-chev"><I n="chevronRight" s={14} /></span>
          </div>
        ))}
      </div>
      <div className="iv-cred-actions">
        <button className="iv-btn-mini primary" onClick={() => onPick(here.id, trail.map(f => f.name).join(' / '))}>Simpan ke &quot;{here.name}&quot;</button>
      </div>
    </div>
  )
}
