import { useEffect, useState } from 'react'
import { useClient } from '../lib/client'
import { Dialog } from './ui'

// Dialog hapus massal / hapus folder: meminta password halaman Cred (membuatnya dulu kalau belum ada). Memindahkan grup tidak lewat sini,
// karena itu hanya label dan tidak butuh password.

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function CredConfirm({ title, children, confirm, onClose, onConfirm }: {
  title: string
  children: React.ReactNode
  confirm: string
  onClose: () => void
  onConfirm: (password: string) => Promise<void>
}) {
  const c = useClient()
  const [isSet, setIsSet] = useState<boolean | null>(null)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    c.credLock().then(l => setIsSet(l.set), e => setErr(errText(e)))
  }, [c])

  const creating = isSet === false
  const submit = async () => {
    if (creating && pw !== pw2) return setErr('Konfirmasi password tidak sama')
    setBusy(true)
    setErr('')
    try {
      if (creating) await c.setCredLock(pw)
      await onConfirm(pw)
    } catch (e) {
      setErr(errText(e))
      setBusy(false)
    }
  }

  return (
    <Dialog title={title} onClose={onClose} width={440}>
      <form className="iv-cred-reveal-form" onSubmit={e => { e.preventDefault(); if (isSet !== null && pw && !busy) void submit() }}>
        <div className="iv-cred-hint" style={{ margin: 0 }}>{children}</div>
        <p className="iv-cred-hint">
          {isSet === null ? 'Memeriksa…' : creating ? 'Buat password halaman Cred dulu. Password ini yang diminta untuk hapus massal dan Tampilkan, dan tidak bisa dibaca agen.' : 'Masukkan password halaman Cred untuk melanjutkan. Bisa dibatalkan dengan itsvibes cred undo.'}
        </p>
        <input className="iv-field" type="password" autoFocus autoComplete={creating ? 'new-password' : 'current-password'} value={pw} placeholder={creating ? 'Password baru (minimal 6 karakter)' : 'Password halaman Cred'} onChange={e => setPw(e.target.value)} />
        {creating ? <input className="iv-field" type="password" autoComplete="new-password" value={pw2} placeholder="Ulangi password" onChange={e => setPw2(e.target.value)} /> : null}
        {err ? <div className="iv-folder-err">{err}</div> : null}
        <div className="iv-cred-actions">
          <button type="submit" className="iv-btn-mini" style={{ color: 'var(--err)', borderColor: 'var(--err)' }} disabled={busy || isSet === null || !pw}>{busy ? 'Menghapus…' : confirm}</button>
          <button type="button" className="iv-btn-mini" onClick={onClose}>Batal</button>
        </div>
      </form>
    </Dialog>
  )
}
