import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react'
import { loadPrompts } from '../lib/promptHistory'
import { type Attachment, DOC_ACCEPT } from '../lib/images'
import ModelChip from './ModelChip'
import { bindComposer } from './promptStore'
import { I } from './ui'
import { useHeldSend } from '../lib/heldSend'
import type { EffortLevel, ModelOption, SourceId } from '../../../shared/protocol'

// Kolom ketik desktop: textarea yang tumbuh otomatis, lampiran gambar, chip model/upaya, kirim/hentikan.
// Enter mengirim, Shift+Enter baris baru, Esc menghentikan Claude yang sedang bekerja, Alt+panah atas/bawah menelusuri prompt yang pernah dikirim.
export default function Composer(p: {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  onStop?: () => void
  sending?: boolean
  error?: string | null
  onDismissError?: () => void
  busy: boolean
  canSend: boolean
  placeholder: string
  autoFocus?: boolean
  drag?: boolean
  source?: SourceId
  models: ModelOption[]
  model?: string
  effort?: EffortLevel
  onModel: (v: string) => void
  onEffort: (v: EffortLevel | 'default') => void
  attach: Attachment[]
  attachBusy: boolean
  onFiles: (files: File[]) => void
  onRemoveAttach: (uri: string) => void
  extra?: ReactNode
}) {
  const ta = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  // riwayat seperti bash: pos -1 = draf yang sedang diketik (disimpan di `draft` saat mulai menelusuri), 0 = prompt terbaru
  const hist = useRef({ pos: -1, draft: '' })
  const recall = (dir: 1 | -1) => {
    const list = loadPrompts()
    const h = hist.current
    if (h.pos >= 0 && p.value !== list[list.length - 1 - h.pos]) h.pos = -1 // isinya sudah berganti (terkirim atau diubah)
    const next = Math.min(Math.max(h.pos + dir, -1), list.length - 1)
    if (next === h.pos || !list.length) return
    if (h.pos === -1) h.draft = p.value
    h.pos = next
    p.onChange(next === -1 ? h.draft : list[list.length - 1 - next])
  }
  const held = useHeldSend({ attachBusy: p.attachBusy, canSend: p.canSend, busy: p.busy, onSend: p.onSend })

  // prompt yang dipilih di overlay riwayat masuk ke kolom ini
  const { onChange } = p
  useEffect(() => bindComposer(onChange), [onChange])

  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`
  }, [p.value])

  return (
    <div className={`iv-compose${p.drag ? ' drag' : ''}`}>
      {p.attach.length ? (
        <div className="iv-attach-row">
          {p.attach.map(a => (
            <div key={a.uri} className="iv-thumb">
              {a.doc ? <span className="iv-doc"><I n="paperclip" s={14} />{a.doc.name}</span> : <img src={a.uri} alt="" />}
              <button onClick={() => p.onRemoveAttach(a.uri)} aria-label="Hapus lampiran"><I n="close" s={12} w={2.4} c="#1a1a1a" /></button>
            </div>
          ))}
        </div>
      ) : null}
      {p.error ? (
        <div className="iv-send-err" role="alert">
          <span>{p.error}</span>
          <button onClick={p.onDismissError} aria-label="Tutup pesan"><I n="close" s={12} w={2.4} /></button>
        </div>
      ) : null}
      <textarea
        id="iv-composer"
        ref={ta}
        rows={1}
        value={p.value}
        placeholder={p.placeholder}
        autoFocus={p.autoFocus}
        readOnly={p.sending}
        onChange={e => {
          hist.current.pos = -1
          p.onChange(e.target.value)
        }}
        onKeyDown={e => {
          if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault()
            recall(e.key === 'ArrowUp' ? 1 : -1)
          } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            held.trySend()
          } else if (e.key === 'Escape' && p.busy && p.onStop) {
            p.onStop()
          }
        }}
      />
      <div className="iv-compose-bar">
        <button className="iv-icon-btn" title="Lampirkan gambar atau berkas" onClick={() => file.current?.click()} disabled={p.attachBusy}>
          {p.attachBusy ? <span className="iv-spin" /> : <I n="paperclip" />}
        </button>
        <input
          ref={file}
          type="file"
          accept={`image/*,${DOC_ACCEPT}`}
          multiple
          hidden
          onChange={e => {
            p.onFiles(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
        {/* satu baris yang bisa digeser (Shift + roda mouse); tidak membungkus ke baris baru */}
        <div className="iv-compose-scroll">
          <ModelChip source={p.source} models={p.models} model={p.model} effort={p.effort} onModel={p.onModel} onEffort={p.onEffort} />
          {p.extra}
        </div>
        {p.busy && p.onStop ? (
          <button className="iv-send stop" onClick={p.onStop} title="Hentikan (Esc)"><I n="stop" s={14} /></button>
        ) : (
          <button className="iv-send" onClick={held.trySend} disabled={!p.canSend && !p.attachBusy} title={held.waiting ? 'Terkirim setelah lampiran selesai diproses' : 'Kirim (Enter)'}>
            {held.waiting || p.sending ? <span className="iv-spin" /> : <I n="send" s={18} w={2.4} />}
          </button>
        )}
      </div>
    </div>
  )
}
