import { useEffect, useRef, useState } from 'react'
import type { GoogleStatus } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { setCreds } from './creds'
import { I } from './ui'

// Setup OAuth2 Google tanpa menyentuh berkas di server: unggah berkas client OAuth (client_secret_*.json) dari browser, buka Google untuk
// menyetujui, lalu tempel alamat tujuan yang muncul di bilah alamat. Hasilnya jadi grup kredensial biasa (mis. GOOGLE_REFRESH_TOKEN).
// Berkasnya hanya dibaca di browser dan dikirim ke Bima; isinya tidak ditampilkan lagi.

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const MAX_FILE = 8_000

export default function GoogleConnect({ group }: { group?: string }) {
  const c = useClient()
  const [name, setName] = useState(group ?? 'google')
  const [st, setSt] = useState<GoogleStatus | null>(null)
  const [redirect, setRedirect] = useState('')
  const [pasted, setPasted] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const clean = name.trim().toLowerCase()

  useEffect(() => {
    if (clean) c.googleStatus(clean).then(setSt, () => setSt(null))
  }, [c, clean])

  const run = (p: Promise<GoogleStatus>, done?: string) => {
    setBusy(true)
    setErr('')
    p.then(
      s => {
        setSt(s)
        setBusy(false)
        if (done) c.showToast(done)
        c.creds().then(setCreds, () => {})
      },
      e => {
        setErr(errText(e))
        setBusy(false)
      },
    )
  }

  const upload = async (f: File) => {
    if (f.size > MAX_FILE) return setErr('Berkas terlalu besar untuk client OAuth. Pastikan ini berkas client_secret_*.json')
    run(f.text().then(text => c.googleClient(clean, text)), 'Berkas client tersimpan di Bima')
    setPasted('')
    setRedirect('')
  }
  const openGoogle = () => {
    setBusy(true)
    setErr('')
    c.googleAuthUrl(clean).then(
      r => {
        setRedirect(r.redirect)
        setBusy(false)
        window.open(r.url, '_blank', 'noopener')
      },
      e => {
        setErr(errText(e))
        setBusy(false)
      },
    )
  }

  return (
    <div className="iv-cred-reveal-form">
      <div className="iv-cred-label" style={{ marginTop: 0 }}>Hubungkan Google (OAuth2)</div>
      <p className="iv-cred-hint">Unggah berkas client OAuth dari Google Cloud Console, lalu login sekali. Token disimpan sebagai grup kredensial, dan agen hanya melihat nama variabelnya.</p>
      {!group ? <input className="iv-field" value={name} maxLength={32} spellCheck={false} placeholder="google" onChange={e => { setName(e.target.value); setSt(null); setRedirect(''); setPasted('') }} /> : null}
      {st?.connected ? <span className="iv-pill ok"><I n="shield" s={13} /> Terhubung{st.email ? ` sebagai ${st.email}` : ''}</span> : null}
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }} />
      <div className="iv-cred-actions">
        <button className="iv-btn-mini" disabled={busy || !clean} onClick={() => file.current?.click()}><I n="plus" s={15} w={2.2} /> {st?.client ? 'Ganti berkas client' : 'Unggah berkas client (.json)'}</button>
        {st?.client ? <button className="iv-btn-mini primary" disabled={busy} onClick={openGoogle}>{st.connected ? 'Hubungkan ulang' : 'Buka Google'}</button> : null}
      </div>
      {redirect ? (
        <>
          <p className="iv-cred-hint">
            Setujui di Google. Setelah itu browser dialihkan ke <code>{redirect}</code>, dan halamannya boleh saja gagal terbuka. Salin <b>alamat lengkap</b> dari bilah alamat
            (isinya memuat <code>code=</code>) lalu tempel di bawah.
          </p>
          <textarea className="iv-field" rows={3} spellCheck={false} autoComplete="off" value={pasted} placeholder={`${redirect}/?code=...&scope=...`} onChange={e => setPasted(e.target.value)} />
          <div className="iv-cred-actions">
            <button className="iv-btn-mini primary" disabled={busy || !pasted.trim()} onClick={() => run(c.googleExchange(clean, pasted).then(s => { setRedirect(''); setPasted(''); return s }), 'Google terhubung')}>{busy ? 'Memeriksa…' : 'Selesai'}</button>
          </div>
        </>
      ) : null}
      {err ? <div className="iv-folder-err">{err}</div> : null}
    </div>
  )
}
