import { useRef, useState } from 'react'
import { IMPORT_EXAMPLE, useCredImport } from '../lib/useCredImport'
import { Dialog, I, copyText } from './ui'

// Dialog "Impor JSON" di tab Cred: contoh format, pilih atau seret berkas, periksa pratinjaunya, lalu simpan jadi satu folder.
export default function CredImport({ folders, onClose, onDone }: { folders: string[]; onClose: () => void; onDone: (folder: string) => void }) {
  const imp = useCredImport()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [copied, setCopied] = useState(false)
  const take = (f?: File) => {
    if (f) void imp.load(f.name, f.size, () => f.text())
  }
  const exists = folders.some(f => f.toLowerCase() === imp.type.trim().toLowerCase())
  const submit = async () => {
    const folder = await imp.submit(folders)
    if (folder) onDone(folder)
  }
  return (
    <Dialog title="Impor JSON" onClose={onClose} width={560}>
      <form
        className="iv-cred-import"
        onSubmit={e => { e.preventDefault(); if (imp.ready) void submit() }}
        onDragOver={e => { e.preventDefault(); setOver(true) }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
        onDrop={e => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }}
      >
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; take(f) }} />
        <button type="button" className={`iv-cred-drop${over ? ' over' : ''}`} disabled={imp.busy} onClick={() => input.current?.click()}>
          {imp.busy ? <span className="iv-spin" /> : <I n={imp.file ? 'file' : 'upload'} s={18} />}
          <span>{imp.file || 'Pilih atau seret berkas .json ke sini'}</span>
        </button>
        {imp.error ? <div className="iv-folder-err" style={{ whiteSpace: 'pre-line' }} role="alert">{imp.error}</div> : null}
        {imp.preview ? (
          <>
            <label className="iv-cred-label" htmlFor="iv-cred-import-type">Nama folder</label>
            <input id="iv-cred-import-type" className="iv-field" value={imp.type} maxLength={24} spellCheck={false} onChange={e => imp.setType(e.target.value)} />
            {exists ? <p className="iv-cred-hint">Folder ini sudah ada, jadi grupnya ditambahkan ke sana.</p> : null}
            <div className="iv-cred-label">{imp.preview.groups.length} grup akan dibuat</div>
            <div className="iv-cred-import-list">
              {imp.preview.groups.map(g => (
                <div key={g.name}>
                  <b>{g.name}</b>
                  <span>{g.fields.map(f => `${f.key}${f.empty ? ' (kosong)' : ''}`).join(', ')}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <p className="iv-cred-hint">Satu berkas menjadi satu folder dengan nama berkasnya. Isinya nama grup, lalu kunci dan nilainya:</p>
            <pre className="iv-cred-code">{IMPORT_EXAMPLE}</pre>
            <div><button type="button" className="iv-btn-mini" onClick={() => { copyText(IMPORT_EXAMPLE); setCopied(true) }}><I n={copied ? 'check' : 'copy'} s={14} /> {copied ? 'Contoh disalin' : 'Salin contoh'}</button></div>
          </>
        )}
        <div className="iv-cred-actions" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="iv-btn-mini" onClick={onClose}>Batal</button>
          <button type="submit" className="iv-btn-mini primary" disabled={!imp.ready}>{imp.preview ? `Impor ${imp.preview.groups.length} grup` : 'Impor'}</button>
        </div>
      </form>
    </Dialog>
  )
}
