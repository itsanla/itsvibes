import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import type { GoogleStatus } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { I } from './ui'

// Setup OAuth2 Google dalam dua langkah: unggah berkas client OAuth (client_secret_*.json), lalu Hubungkan. Untuk client jenis Web
// yang alamat baliknya <origin>/google/callback, Google kembali sendiri ke halaman ini. Client jenis Desktop hanya bisa kembali ke
// localhost, jadi alamat yang gagal terbuka itu ditempel (cara cadangan). Hasilnya variabel sistem di google.env di Bima, bukan grup
// kredensial, jadi tidak ikut `itsvibes cred list/run` dan namanya tidak bisa diubah.

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const MAX_FILE = 8_000

export default function GoogleConnect() {
  const c = useClient()
  const params = useLocalSearchParams<{ google?: string; google_error?: string }>()
  const [st, setSt] = useState<GoogleStatus | null>(null)
  const [paste, setPaste] = useState(false)
  const [pasted, setPasted] = useState('')
  const [err, setErr] = useState(params.google_error ?? '')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const callback = `${window.location.origin}/google/callback`

  useEffect(() => {
    c.googleStatus().then(setSt, () => setSt(null))
  }, [c])

  // kembali dari Google: beri tahu hasilnya sekali, lalu bersihkan alamat
  useEffect(() => {
    if (!params.google && !params.google_error) return
    if (params.google === 'ok') c.showToast('Google terhubung')
    router.replace('/cred?settings=1')
  }, [c, params.google, params.google_error])

  const done = (s: GoogleStatus, toast: string) => {
    setSt(s)
    setBusy(false)
    c.showToast(toast)
  }
  const fail = (e: unknown) => {
    setErr(errText(e))
    setBusy(false)
  }

  const upload = (f: File) => {
    if (f.size > MAX_FILE) return setErr('Berkas terlalu besar untuk client OAuth. Pastikan ini berkas client_secret_*.json')
    setBusy(true)
    setErr('')
    setPaste(false)
    f.text().then(text => c.googleClient(text)).then(s => done(s, 'Berkas client tersimpan di Bima'), fail)
  }
  const connect = () => {
    setBusy(true)
    setErr('')
    c.googleAuthUrl().then(r => {
      if (st?.auto) return window.location.assign(r.url) // Google kembali ke /google/callback lalu ke halaman ini
      setBusy(false)
      setPaste(true)
      window.open(r.url, '_blank', 'noopener')
    }, fail)
  }

  return (
    <div className="iv-cred-reveal-form">
      <div className="iv-cred-label" style={{ marginTop: 0 }}>Hubungkan Google (OAuth2)</div>
      {st?.connected ? <span className="iv-pill ok"><I n="shield" s={13} /> Terhubung{st.email ? ` sebagai ${st.email}` : ''}</span> : null}
      {st?.connected && !st.drive ? <p className="iv-cred-hint">Spreadsheet kredensial butuh izin Google Drive yang belum ada di koneksi ini. Klik <b>Hubungkan ulang</b> dan centang semua izin.</p> : null}
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
      <div className="iv-cred-actions">
        <button className={`iv-btn-mini${st?.client ? '' : ' primary'}`} disabled={busy} onClick={() => file.current?.click()}>
          1. {st?.client ? 'Ganti berkas client' : 'Unggah berkas client (.json)'}
        </button>
        <button className={`iv-btn-mini${st?.client ? ' primary' : ''}`} disabled={busy || !st?.client} onClick={connect}>
          2. {busy ? 'Memproses…' : st?.connected ? 'Hubungkan ulang' : 'Hubungkan'}
        </button>
      </div>
      {st?.client && !st.auto ? (
        <p className="iv-cred-hint">
          Berkas ini client jenis Desktop, jadi Google mengembalikan login ke <code>{st.redirect ?? 'http://localhost'}</code>, bukan ke sini. Supaya cukup dua klik, buat
          OAuth client jenis <b>Web application</b> dengan Authorized redirect URI <code>{callback}</code>, lalu unggah berkasnya di langkah 1.
        </p>
      ) : null}
      {paste ? (
        <>
          <p className="iv-cred-hint">Cara cadangan: setelah menyetujui, halaman localhost akan gagal terbuka. Salin <b>alamat lengkap</b> dari bilah alamatnya (memuat <code>code=</code>) lalu tempel di sini.</p>
          <textarea className="iv-field" rows={3} spellCheck={false} autoComplete="off" value={pasted} placeholder="http://localhost/?state=...&code=..." onChange={e => setPasted(e.target.value)} />
          <div className="iv-cred-actions">
            <button className="iv-btn-mini primary" disabled={busy || !pasted.trim()} onClick={() => { setBusy(true); setErr(''); c.googleExchange(pasted).then(s => { setPaste(false); setPasted(''); done(s, 'Google terhubung') }, fail) }}>Selesai</button>
          </div>
        </>
      ) : null}
      {err ? <div className="iv-folder-err">{err}</div> : null}
    </div>
  )
}
