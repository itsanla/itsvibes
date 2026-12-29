import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import type { EffortLevel } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { shortPath } from '../lib/format'
import { modelsFor } from '../lib/models'
import { useSendGuard } from '../lib/useSendGuard'
import Composer from './Composer'
import SessionTools from './SessionTools'
import { sentPrompt } from './promptStore'
import { I, Popover, setUI, useUI } from './ui'
import { useAttach, useDrop } from './useAttach'
import { useDraftText } from './useDraft'

// Layar awal dan "Sesi baru": kolom ketik besar di tengah, folder kerja bawaan ~ (home Bima) bisa diganti
export default function Welcome({ initialCwd }: { initialCwd?: string }) {
  const c = useClient()
  const ui = useUI()
  const att = useAttach('new')
  const { drag, bind } = useDrop(att.add)
  const [text, setText] = useDraftText('new')
  const [model, setModel] = useState<string>()
  const [effort, setEffort] = useState<EffortLevel>()
  const [cwd, setCwd] = useState<string | undefined>(initialCwd)
  const [dirs, setDirs] = useState<string[]>([])
  const [q, setQ] = useState('')

  useEffect(() => {
    c.requestModels()
  }, [c])

  // tiap sumber punya daftar model sendiri: ganti sumber kembali ke model bawaannya
  const source = c.settings?.source
  useEffect(() => setModel(undefined), [source])

  const guard = useSendGuard()
  const canSend = (!!text.trim() || att.items.length > 0) && !guard.sending
  const start = () => {
    const t = text.trim()
    void guard.run(`${t}|${att.items.map(a => a.uri).join()}|${model}|${effort}|${cwd}`, async ref => {
      const id = await c.send(t, { images: att.items, model, effort, cwd, ref })
      sentPrompt('new', id, t)
      setText('')
      att.clear()
      router.push(`/session/${id}`)
    })
  }

  const folder = (
    <Popover
      dir="up"
      trigger={(open, toggle) => (
        <button
          className="iv-chip"
          title="Folder kerja"
          onClick={e => {
            if (!open) c.cwds().then(setDirs, () => undefined)
            toggle(e)
          }}
        >
          <I n="folder" s={15} /><span>{cwd ? shortPath(cwd) : '~'}</span><I n="chevronDown" s={14} />
        </button>
      )}
    >
      {close => (
        <>
          <div className="iv-pop-title">Folder kerja</div>
          <input className="iv-pop-search" autoFocus placeholder="Cari folder" value={q} onChange={e => setQ(e.target.value)} />
          <button className="iv-pop-item" onClick={() => { setCwd(undefined); close() }}><span><span className="n">~ (home Bima)</span><small>bawaan</small></span>{!cwd ? <span className="ck"><I n="check" s={18} w={2.2} /></span> : null}</button>
          {dirs.filter(d => !q || d.toLowerCase().includes(q.toLowerCase())).slice(0, 80).map(d => (
            <button key={d} className="iv-pop-item" onClick={() => { setCwd(d); close() }}>
              <span className="n" style={{ fontWeight: 500, wordBreak: 'break-all' }}>{shortPath(d)}</span>
              {cwd === d ? <span className="ck"><I n="check" s={18} w={2.2} /></span> : null}
            </button>
          ))}
        </>
      )}
    </Popover>
  )

  return (
    <div className="iv-col" {...bind}>
      <header className="iv-head" style={{ borderBottomColor: 'transparent' }}>
        {!ui.sidebarOpen ? <button className="iv-icon-btn" onClick={() => setUI({ sidebarOpen: true })} title="Tampilkan sidebar (Ctrl+B)"><I n="sidebar" /></button> : null}
      </header>
      <div className="iv-welcome">
        <h1>Mau mengerjakan apa di Bima?</h1>
        <p className="sub">Claude Code berjalan langsung di server Bima, dengan folder proyek, memory, dan skill yang sama seperti di terminal.</p>
        <div className="iv-compose-wrap" style={{ maxWidth: 820 }}>
          <Composer
            value={text}
            onChange={setText}
            onSend={start}
            sending={guard.sending}
            error={guard.error}
            onDismissError={guard.clearError}
            busy={false}
            canSend={canSend}
            placeholder="Tulis pesan pertama untuk Claude"
            autoFocus
            drag={drag}
            source={c.settings?.source}
            models={modelsFor(c.models, c.settings?.source)}
            model={model}
            effort={effort}
            onModel={setModel}
            onEffort={v => setEffort(v === 'default' ? undefined : v)}
            attach={att.items}
            attachBusy={att.busy}
            onFiles={att.add}
            onRemoveAttach={att.remove}
            extra={<>{folder}<SessionTools /></>}
          />
          <div className="iv-hint">{guard.sending ? 'Mengirim…' : 'Enter kirim · Shift+Enter baris baru · Alt+↑ prompt sebelumnya · Alt+Shift+↑ riwayat · Ctrl+V tempel gambar'}</div>
        </div>
      </div>
      {drag ? <div className="iv-dropmask">Lepas gambar untuk melampirkan</div> : null}
    </div>
  )
}
