import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ChatItem } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { groupItems } from '../lib/group'
import { modelsFor } from '../lib/models'
import { useSendGuard } from '../lib/useSendGuard'
import Composer from './Composer'
import { FileCwd } from './FileLinks'
import Markdown from './Markdown'
import RequestCard from './RequestCard'
import SessionTools from './SessionTools'
import { browserActive } from '../lib/tools'
import AgentChip from './AgentChip'
import { Message } from './Message'
import { BrowserBadge, CompactBar, ShellBadge, WorkingRow } from './SessionBadges'
import ToolBlock from './ToolBlock'
import { sentPrompt } from './promptStore'
import { Dialog, I, setUI, useUI } from './ui'
import { useAttach, useDrop } from './useAttach'
import { useDraftText } from './useDraft'

const EMPTY: ChatItem[] = []

// rentang teks pertama yang memuat `q` (tanpa membedakan huruf besar/kecil) di dalam elemen
function findText(root: Element, q: string): Range | null {
  const needle = q.toLowerCase()
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const i = (n.textContent ?? '').toLowerCase().indexOf(needle)
    if (i < 0) continue
    const r = document.createRange()
    r.setStart(n, i)
    r.setEnd(n, i + needle.length)
    return r
  }
  return null
}

export default function SessionView({ id }: { id: string }) {
  const c = useClient()
  const ui = useUI()
  const [text, setText] = useDraftText(id)
  const att = useAttach(id)
  const { drag, bind } = useDrop(att.add)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const prevHeight = useRef(0)
  const [atBottom, setAtBottom] = useState(true)
  const [switchTo, setSwitchTo] = useState<string | null>(null) // model yang menunggu konfirmasi ganti saat Claude bekerja

  const chat = c.chats.get(id)
  const run = c.runs.get(id)
  const summary = c.sessions.find(x => x.id === id)
  const status = run?.status ?? summary?.status ?? 'closed'
  // menunggu tanpa giliran berjalan = izin dari sub-agent latar: tidak ada yang bisa dihentikan, pesan boleh langsung dikirim
  const busy = status === 'running' || status === 'starting' || (status === 'waiting' && !!run?.turnSince)
  const items = chat?.items ?? EMPTY
  const { nodes, results } = useMemo(() => groupItems(items), [items])

  // lompatan dari pencarian lanjutan: setelah riwayat dari pesan itu termuat, gulir ke sana dan sorot sebentar
  useEffect(() => {
    const jump = c.takeJump(id)
    if (!jump) return
    const uuid = jump.target.split('-').slice(0, 5).join('-')
    const el = document.querySelector(`[data-ids~="${CSS.escape(jump.target)}"]`) ?? document.querySelector(`[data-ids*="${CSS.escape(uuid)}"]`)
    if (!el) return
    // berhenti menempel di bawah; tanda "ke pesan terbaru" ikut diperbarui oleh onScroll setelah menggulir
    stick.current = false
    // pesan bisa sangat panjang: tuju kata yang dicari di dalamnya dan pilih kata itu, bukan sekadar tengah pesannya
    const range = jump.q ? findText(el, jump.q) : null
    if (range) {
      const box = range.getBoundingClientRect()
      const sc = scroller.current
      if (sc) sc.scrollTop += box.top - sc.getBoundingClientRect().top - sc.clientHeight / 2
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    } else {
      el.scrollIntoView({ block: el.getBoundingClientRect().height > (scroller.current?.clientHeight ?? 0) ? 'start' : 'center' })
    }
    el.classList.add('iv-jump-hl')
    setTimeout(() => el.classList.remove('iv-jump-hl'), 2600)
  }, [c, id, items])

  // daftar sub-agent dari disk, supaya sesi yang tidak berjalan (atau baru direstart) tetap menampilkan riwayat sub-agent
  useEffect(() => {
    c.requestAgents(id)
  }, [c, id, status])

  // pasang langganan sesi ini; dipanggil ulang kalau pindah sesi (komponen diberi key=id)
  useLayoutEffect(() => {
    c.openChat(id)
    return () => c.closeChat(id)
  }, [c, id])

  // tetap menempel di bawah saat pesan baru atau teks mengalir; riwayat lama yang dimuat di atas tidak menggeser tampilan
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (prevHeight.current) {
      el.scrollTop += el.scrollHeight - prevHeight.current
      prevHeight.current = 0
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight
    }
  })

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    stick.current = near
    setAtBottom(near)
    if (el.scrollTop < 200 && chat?.loaded && !chat.loading && chat.before !== null) {
      prevHeight.current = el.scrollHeight
      void c.loadHistory(id, true)
    }
  }
  const toBottom = () => {
    stick.current = true
    setAtBottom(true)
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }

  const guard = useSendGuard()
  const canSend = (!!text.trim() || att.items.length > 0) && !guard.sending
  const send = () => {
    if (!canSend) return
    stick.current = true
    const t = text.trim()
    void guard.run(`${t}|${att.items.map(a => a.uri).join()}`, async ref => {
      await c.send(t, { sessionId: id, images: att.items, ref })
      sentPrompt(id, id, t)
      setText('')
      att.clear()
    })
  }

  return (
    <FileCwd.Provider value={summary?.cwd}>
      <div className="iv-col" {...bind}>
        {!ui.sidebarOpen ? <button className="iv-icon-btn iv-side-show" onClick={() => setUI({ sidebarOpen: true })} title="Tampilkan sidebar (Ctrl+B)"><I n="sidebar" /></button> : null}

        {status === 'terminal' ? <div className="iv-banner">Sesi ini sedang terbuka di terminal Bima. Tutup di sana dulu untuk melanjutkannya dari sini.</div> : null}

        <div className="iv-scroll" ref={scroller} onScroll={onScroll}>
          <div className="iv-stream">
            {chat?.loading ? <div className="iv-top-note"><span className="iv-spin" style={{ display: 'inline-block' }} /> Memuat riwayat…</div> : chat?.loaded && chat.before === null ? <div className="iv-top-note">Awal sesi</div> : null}
            {nodes.map((n, i) => n.kind === 'tools'
              ? <div key={n.tools[0].id} data-ids={n.tools.map(t => t.id).join(' ')}><ToolBlock tools={n.tools} results={results} running={busy} /></div>
              : <div key={n.item.id + i} data-ids={n.item.id}><Message item={n.item} sessionId={id} /></div>)}
            {chat?.streaming ? <div className="iv-msg"><Markdown text={chat.streaming} /></div> : null}
            {(run?.pending ?? []).map(p => <RequestCard key={p.id} req={p} onAnswer={a => c.answer(a)} />)}
            {busy ? <WorkingRow since={run?.turnSince} waiting={!!run?.pending.length} /> : null}
          </div>
        </div>

        {!atBottom ? <button className="iv-jump" onClick={toBottom}><I n="arrowDown" s={14} /> Ke pesan terbaru</button> : null}

        <div className="iv-compose-wrap">
          {run?.compactingSince ? <CompactBar since={run.compactingSince} /> : null}
          <Composer
            value={text}
            onChange={setText}
            onSend={send}
            sending={guard.sending}
            error={guard.error}
            onDismissError={guard.clearError}
            onStop={() => c.interrupt(id)}
            busy={busy}
            canSend={canSend}
            placeholder={status === 'closed' ? 'Kirim pesan untuk melanjutkan sesi ini' : 'Pesan untuk Claude'}
            drag={drag}
            source={run?.source ?? c.settings?.source}
            models={modelsFor(c.models, run?.source ?? c.settings?.source)}
            model={run?.model}
            effort={run?.effort}
            onModel={v => (busy && v !== run?.model ? setSwitchTo(v) : c.setModel(id, v))}
            onEffort={v => c.setEffort(id, v)}
            attach={att.items}
            attachBusy={att.busy}
            onFiles={att.add}
            onRemoveAttach={att.remove}
            extra={
              <>
                <BrowserBadge active={status !== 'closed' && browserActive(items)} />
                <AgentChip sessionId={id} agents={c.sessionAgents(id)} />
                <ShellBadge shells={run?.shells ?? []} />
                <SessionTools id={id} />
              </>
            }
          />
          <div className="iv-hint">Enter kirim · Shift+Enter baris baru · Alt+↑ prompt sebelumnya · Alt+Shift+↑ riwayat · Esc hentikan · <button className="iv-tools-head" style={{ padding: 0, display: 'inline' }} onClick={() => setUI({ shortcuts: true })}>pintasan</button></div>
        </div>
        {switchTo ? (
          <Dialog title="Ganti model saat Claude bekerja?" width={440} onClose={() => setSwitchTo(null)}>
            <p style={{ margin: '0 0 14px', color: 'var(--dim)' }}>
              Claude sedang mengerjakan tugas. Berpindah model di tengah eksekusi tidak disarankan: model baru melanjutkan tanpa
              cache konteks sebelumnya, sehingga lebih lambat dan lebih boros, dan hasilnya bisa berbeda dari yang sedang berjalan.
              Tetap ganti sekarang?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="iv-btn" onClick={() => setSwitchTo(null)}>Batal</button>
              <button className="iv-btn primary" onClick={() => { c.setModel(id, switchTo); setSwitchTo(null) }}>Tetap ganti</button>
            </div>
          </Dialog>
        ) : null}
        {drag ? <div className="iv-dropmask">Lepas gambar untuk melampirkan</div> : null}
      </div>
    </FileCwd.Provider>
  )
}
