import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useClient } from '../lib/client'
import { MODES, liveLine } from '../lib/format'
import DirPicker from './DirPicker'
import { linkProject, openCode, useProjects } from './project'
import { Dialog, I, Popover, copyText, setUI } from './ui'

// "Hubungkan path project": menautkan folder project ke sesi, lalu tombol Project membuka mode Kode untuk folder itu
function ProjectDialog({ id, current, onClose }: { id: string; current?: string; onClose: () => void }) {
  const c = useClient()
  const start = current ?? c.sessions.find(s => s.id === id)?.cwd ?? ''
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const save = (value: string | null) => {
    setBusy(true)
    setErr('')
    linkProject(c, id, value).then(
      () => {
        c.showToast(value ? 'Project dihubungkan' : 'Hubungan project diputus')
        onClose()
      },
      e => {
        setErr(e instanceof Error ? e.message : String(e))
        setBusy(false)
      },
    )
  }
  return createPortal(
    <Dialog title="Hubungkan path project" width={520} onClose={onClose}>
      <p style={{ margin: '0 0 12px', color: 'var(--dim)', fontSize: 13 }}>
        Pilih folder project dengan klik. Tombol Project di sebelah mode izin membukanya sebagai pohon berkas dan isi kode. Folder kerja sesi tidak berubah.
      </p>
      <DirPicker start={start} onPick={save} onError={setErr} />
      {err ? <div className="iv-folder-err" style={{ marginTop: 8 }}>{err}</div> : null}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
        {current ? <button type="button" className="iv-btn danger" disabled={busy} onClick={() => save(null)}>Putuskan</button> : null}
        <button type="button" className="iv-btn" onClick={onClose}>Batal</button>
      </div>
    </Dialog>,
    document.body,
  )
}

// Kendali sesi di kolom ketik, di sebelah pilihan model: mode izin, angka penggunaan (buka drawer), dan menu lainnya
export default function SessionTools({ id }: { id?: string }) {
  const c = useClient()
  const run = id ? c.runs.get(id) : undefined
  const mode = MODES.find(m => m.mode === run?.mode)
  const active = !!run && run.status !== 'closed'
  const projects = useProjects()
  const project = id ? projects[id] : undefined
  const [linking, setLinking] = useState(false)
  return (
    <>
      {id ? (
        <Popover
          dir="up"
          trigger={(_, toggle) => (
            <button className="iv-chip" onClick={toggle} title="Mode izin"><span>{mode?.label ?? 'Mode izin'}</span><I n="chevronDown" s={14} /></button>
          )}
        >
          {close => (
            <>
              <div className="iv-pop-title">Mode izin</div>
              {active ? MODES.map(m => (
                <button key={m.mode} className="iv-pop-item" onClick={() => { c.setMode(id, m.mode); close() }}>
                  <span><span className="n">{m.label}</span><small>{m.hint}</small></span>
                  {run?.mode === m.mode ? <span className="ck"><I n="check" s={18} w={2.2} /></span> : null}
                </button>
              )) : <div style={{ padding: '6px 10px 8px', color: 'var(--dim)', fontSize: 13 }}>Mode bisa diubah setelah sesi berjalan. Kirim pesan untuk melanjutkannya.</div>}
            </>
          )}
        </Popover>
      ) : null}
      {project ? (
        <button className="iv-chip" onClick={() => openCode(project)} title={`Buka project sebagai kode: ${project}`}><I n="folder" s={14} /><span>Project</span></button>
      ) : null}
      <button className="iv-chip tab" onClick={() => setUI({ panelOpen: true })} title="Kuota 5 jam, kuota mingguan, token konteks (Ctrl+\)">
        <span>{liveLine(c.planOf(id), id ? c.tokens.get(id) : undefined) || 'Penggunaan'}</span>
      </button>
      {id ? (
        <Popover
          dir="up"
          trigger={(_, toggle) => <button className="iv-icon-btn" onClick={toggle} title="Lainnya"><I n="dots" /></button>}
        >
          {close => (
            <>
              {active ? <button className="iv-pop-item" onClick={() => { c.stop(id); close() }} style={{ color: 'var(--err)' }}><span className="n">Hentikan proses sesi ini</span></button> : null}
              <button className="iv-pop-item" onClick={() => { setLinking(true); close() }}><span><span className="n">{project ? 'Ubah path project' : 'Hubungkan path project'}</span>{project ? <small>{project}</small> : null}</span></button>
              <button className="iv-pop-item" onClick={() => { copyText(`claude --resume ${id}`); c.showToast('Perintah resume disalin'); close() }}><span><span className="n">Salin perintah claude --resume</span></span></button>
              <button className="iv-pop-item" onClick={() => { copyText(id); c.showToast('ID sesi disalin'); close() }}><span><span className="n">Salin ID sesi</span><small>{id}</small></span></button>
              <button className="iv-pop-item" onClick={() => { c.toggleTimes(id); close() }}><span><span className="n">{c.showTimes(id) ? 'Sembunyikan waktu pesan' : 'Tampilkan waktu pesan'}</span></span></button>
              <button className="iv-pop-item" onClick={() => { void c.loadHistory(id); close() }}><span><span className="n">Muat ulang riwayat</span></span></button>
            </>
          )}
        </Popover>
      ) : null}
      {linking && id ? <ProjectDialog id={id} current={project} onClose={() => setLinking(false)} /> : null}
    </>
  )
}
