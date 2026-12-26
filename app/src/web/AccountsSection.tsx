import { useState } from 'react'
import { useClient } from '../lib/client'
import { TYPE_NAME, canLogin, canReadModels, canRemove, formReady, formTitle, loginTitle, stateText, useAccounts, type LoginType } from '../lib/useAccounts'
import { copyText } from './ui'

// Bagian "Akun AI" di Pengaturan: tambah, login ulang, ubah, dan hapus sumber AI tanpa terminal (logikanya di lib/useAccounts).
// Claude: buka alamat login, setujui, lalu tempel kode yang tampil. Grok dan GPT: setujui kode di browser. API lain: alamat, model, key.

export default function AccountsSection() {
  const c = useClient()
  const { job, active, code, setCode, form, setForm, busy, sources, hidden, login, sendCode, closeJob, readModels, submit, remove: removeAccount, restore } = useAccounts()
  const [confirm, setConfirm] = useState<string | null>(null)
  const remove = async (id: string) => {
    if (await removeAccount(id)) setConfirm(null)
  }

  const claudeLogin = job?.type === 'claude'
  return (
    <>
      <h5>Akun AI</h5>
      <p>Tambah akun Claude, Grok, atau GPT (ChatGPT), atau sambungkan API lain yang berformat Anthropic. Kredensial disimpan di Bima dan tidak pernah dikirim balik ke layar ini.</p>

      <div className="iv-acc-list">
        {sources.map(s => (
          <div className="iv-acc" key={s.id}>
            <div className="iv-acc-main">
              <div className="iv-acc-name">
                {s.label}
                <span className="iv-acc-type">{TYPE_NAME[s.type]}</span>
                <span className={`iv-acc-state${s.ready ? ' ok' : ''}`}>{stateText(s)}</span>
              </div>
              {s.baseUrl ? <div className="iv-acc-sub">{s.baseUrl}{s.model ? ` · ${s.model}` : ''}</div> : null}
            </div>
            <div className="iv-acc-act">
              {confirm === s.id ? (
                <>
                  <span className="iv-acc-ask">{s.id === 'merapi' ? 'Hapus key?' : 'Hapus akun?'}</span>
                  <button className="iv-btn-mini" disabled={busy} onClick={() => void remove(s.id)}>Ya</button>
                  <button className="iv-btn-mini" onClick={() => setConfirm(null)}>Batal</button>
                </>
              ) : (
                <>
                  {canLogin(s) ? (
                    <button className="iv-btn-mini" disabled={active || busy} onClick={() => void login(s.type as LoginType, s.id)}>{s.ready ? 'Login ulang' : 'Login'}</button>
                  ) : null}
                  {s.type === 'api' ? (
                    <button className="iv-btn-mini" onClick={() => setForm({ kind: 'api', id: s.id, label: s.label, baseUrl: s.baseUrl ?? '', model: s.model ?? '', key: '' })}>Ubah</button>
                  ) : null}
                  {s.id === 'merapi' ? <button className="iv-btn-mini" onClick={() => setForm({ kind: 'key', id: s.id, key: '' })}>{s.hasKey ? 'Ganti key' : 'Isi key'}</button> : null}
                  {!s.builtin && s.type !== 'api' ? <button className="iv-btn-mini" onClick={() => setForm({ kind: 'rename', id: s.id, label: s.label })}>Nama</button> : null}
                  {canRemove(s) ? <button className="iv-btn-mini" onClick={() => setConfirm(s.id)}>Hapus</button> : null}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      {hidden.map(id => (
        <div className="iv-acc-sub" key={id}>
          {id === 'personal' ? 'Personal' : 'Produk'} sudah dihapus dari daftar.{' '}
          <button className="iv-btn-mini" disabled={busy} onClick={() => void restore(id)}>Kembalikan</button>
        </div>
      ))}

      {job ? (
        <div className="iv-acc-flow">
          <div className="iv-acc-flowhead">
            <b>{loginTitle(job.type)}: {job.label}</b>
            {active ? <button className="iv-btn-mini" onClick={closeJob}>Batalkan</button> : null}
          </div>
          {job.status === 'starting' ? <p>Menyiapkan alamat login…</p> : null}
          {(job.status === 'waiting' || job.status === 'checking') && job.url ? (
            claudeLogin ? (
              <>
                <p>1. Buka halaman login Claude di browser, masuk dengan akun yang ingin dipakai, lalu setujui.</p>
                <div className="iv-acc-row">
                  <a className="iv-btn primary" href={job.url} target="_blank" rel="noreferrer">Buka halaman login</a>
                  <button className="iv-btn" onClick={() => { copyText(job.url!); c.showToast('Alamat disalin') }}>Salin alamat</button>
                </div>
                <p style={{ marginTop: 10 }}>2. Salin kode yang tampil di halaman itu, tempel di bawah.</p>
                <div className="iv-acc-row">
                  <input
                    className="iv-field iv-acc-grow"
                    placeholder="Tempel kode di sini"
                    value={code}
                    disabled={job.status === 'checking'}
                    onChange={e => setCode(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && code.trim() && void sendCode()}
                  />
                  <button className="iv-btn primary" disabled={busy || job.status === 'checking' || !code.trim()} onClick={() => void sendCode()}>
                    {job.status === 'checking' ? 'Memeriksa…' : 'Kirim kode'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>Buka halaman ini, pastikan kodenya sama, lalu setujui. Halaman ini menunggu sampai disetujui.</p>
                <div className="iv-bigcode">{job.userCode}</div>
                <div className="iv-acc-row" style={{ justifyContent: 'center' }}>
                  <a className="iv-btn primary" href={job.url} target="_blank" rel="noreferrer">{job.type === 'gpt' ? 'Buka halaman OpenAI' : 'Buka halaman xAI'}</a>
                </div>
                <p style={{ textAlign: 'center', marginTop: 8 }}>Menunggu persetujuan…</p>
              </>
            )
          ) : null}
          {job.status === 'done' ? <p>Selesai. {job.label} sudah ada di pilihan Sumber AI.</p> : null}
          {job.status === 'error' ? (
            <>
              <p className="iv-acc-err">{job.error}</p>
              <button className="iv-btn" onClick={() => void login(job.type, job.account)}>Coba lagi</button>{' '}
              <button className="iv-btn" onClick={closeJob}>Tutup</button>
            </>
          ) : null}
          {job.status === 'done' ? <button className="iv-btn" onClick={closeJob}>Tutup</button> : null}
        </div>
      ) : null}

      {form ? (
        <div className="iv-acc-flow">
          <div className="iv-acc-flowhead">
            <b>{formTitle(form)}</b>
          </div>
          {form.kind === 'api' ? (
            <div className="iv-acc-form">
              <label>Nama tampilan<input className="iv-field" value={form.label} placeholder="Contoh: Kantor" onChange={e => setForm({ ...form, label: e.target.value })} /></label>
              <label>Alamat API<input className="iv-field" value={form.baseUrl} placeholder="https://api.contoh.com" onChange={e => setForm({ ...form, baseUrl: e.target.value, list: undefined })} /></label>
              <label>Key<input className="iv-field" type="password" autoComplete="off" value={form.key} placeholder={form.id ? 'Kosongkan bila tidak diganti' : 'Key atau token API'} onChange={e => setForm({ ...form, key: e.target.value, list: undefined })} /></label>
              {form.list?.length ? (
                <label>Model bawaan
                  <select className="iv-field" value={form.model} onChange={e => setForm({ ...form, model: e.target.value })}>
                    {form.list.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
              ) : form.list ? (
                <label>Model (API ini tidak menyediakan daftar, jadi ketik namanya)
                  <input className="iv-field" value={form.model} onChange={e => setForm({ ...form, model: e.target.value })} />
                </label>
              ) : (
                <div><button className="iv-btn" disabled={busy || !canReadModels(form)} onClick={() => void readModels(form)}>Baca daftar model</button></div>
              )}
              <p>API harus berbicara format Anthropic Messages (endpoint /v1/messages). Model lain dari daftarnya bisa dipilih di kolom ketik.</p>
            </div>
          ) : form.kind === 'key' ? (
            <div className="iv-acc-form">
              <label>Key<input className="iv-field" type="password" autoComplete="off" value={form.key} placeholder="Key Merapi" onChange={e => setForm({ ...form, key: e.target.value })} /></label>
            </div>
          ) : (
            <div className="iv-acc-form">
              <label>Nama tampilan<input className="iv-field" value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} /></label>
            </div>
          )}
          <div className="iv-acc-row">
            <button
              className="iv-btn primary"
              disabled={busy || !formReady(form)}
              onClick={() => void submit()}
            >Simpan</button>
            <button className="iv-btn" onClick={() => setForm(null)}>Batal</button>
          </div>
        </div>
      ) : null}

      {!job && !form ? (
        <div className="iv-acc-row" style={{ marginTop: 12 }}>
          <button className="iv-btn" disabled={busy} onClick={() => void login('claude')}>+ Akun Claude</button>
          <button className="iv-btn" disabled={busy} onClick={() => void login('grok')}>+ Akun Grok</button>
          <button className="iv-btn" disabled={busy} onClick={() => void login('gpt')}>+ Akun GPT</button>
          <button className="iv-btn" onClick={() => setForm({ kind: 'api', label: '', baseUrl: '', model: '', key: '' })}>+ API lain</button>
        </div>
      ) : null}
    </>
  )
}
