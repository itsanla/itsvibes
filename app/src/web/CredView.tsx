import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import type { CredGroup } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import CredSettings from './CredSettings'
import { DEFAULT_TYPE, PRESETS, TOTP_TYPE, TYPES, typeOf, setCreds, setRevealed, useCreds, varName } from './creds'
import { TotpCard, TotpRow, useTotpFeed } from './TotpCode'
import { Drawer, I, copyText, setUI, useUI } from './ui'

// Formulir kredensial di area utama: satu grup (mis. odoo) berisi pasangan KUNCI = nilai. Nilai disimpan di Bima dan baru dikirim
// ke browser lewat tombol Tampilkan, setelah password halaman Cred benar; tanpa itu kolom yang sudah terisi kosong dan hanya
// berubah kalau diketik ulang. Agen hanya melihat nama variabelnya (ODOO_PASSWORD, ...) dan memakainya lewat `itsvibes cred run`.

interface Row { key: string; value: string; had: boolean; empty?: boolean }
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function CredView() {
  const c = useClient()
  const ui = useUI()
  const { list } = useCreds(c)
  const { g, settings, totp, type, all } = useLocalSearchParams<{ g?: string; new?: string; settings?: string; totp?: string; type?: string; all?: string }>()
  const group = g ? list?.find(x => x.name === g) : undefined
  // nilai yang dibuka ditutup lagi begitu halaman Cred ditinggalkan
  useEffect(() => () => setRevealed(null), [])
  // menu Settings (koneksi Google + spreadsheet); ?g=google = alamat lama halaman koneksi Google
  if (settings || g === 'google') return <CredSettings />
  if (totp) return <TotpList />
  if (all) return <GlobalView />
  return (
    <div className="iv-col">
      <div className="iv-head">
        {!ui.sidebarOpen ? <button className="iv-icon-btn" onClick={() => setUI({ sidebarOpen: true })} title="Tampilkan sidebar (Ctrl+B)"><I n="sidebar" /></button> : null}
        <span className="iv-head-title">{g ? g : 'Cred baru'}</span>
        {g ? <span className="iv-pill ok"><I n="shield" s={13} /> Tersimpan di Bima</span> : null}
      </div>
      <div className="iv-fv-body">
        {g && !list ? <div className="iv-fv-note"><span className="iv-spin" /> Memuat…</div> : null}
        {g && list && !group ? <div className="iv-fv-note err">Grup &quot;{g}&quot; tidak ditemukan.</div> : null}
        {group ? <RevealBar /> : null}
        {group && typeOf(group.type) === TOTP_TYPE && group.fields.some(f => f.key === 'SEED') ? <TotpCodeBox group={group.name} /> : null}
        {!g || group ? <CredForm key={g ?? `baru:${type ?? ''}`} group={group} initialType={g ? undefined : type} /> : null}
      </div>
    </div>
  )
}

// daftar semua kode TOTP, dibuka dari menu TOTP di sidebar: ikon salin menyalin kode, klik area lain membuka detail grup
function TotpList() {
  const c = useClient()
  const ui = useUI()
  const { list } = useCreds(c)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const q = query.trim().toLowerCase()
  const all = (list ?? []).filter(g => typeOf(g.type) === TOTP_TYPE).sort((a, b) => a.name.localeCompare(b.name))
  const groups = q ? all.filter(g => g.name.toLowerCase().includes(q)) : all
  useTotpFeed(c, all.filter(g => g.fields.some(f => f.key === 'SEED')).map(g => g.name))
  const opened = open ? all.find(g => g.name === open) : undefined
  return (
    <div className="iv-col">
      <div className="iv-head">
        {!ui.sidebarOpen ? <button className="iv-icon-btn" onClick={() => setUI({ sidebarOpen: true })} title="Tampilkan sidebar (Ctrl+B)"><I n="sidebar" /></button> : null}
        <span className="iv-head-title">TOTP</span>
        <span className="iv-pill ok"><I n="shield" s={13} /> {all.length} akun</span>
        <div className="iv-cred-search iv-cred-search-head">
          <I n="search" s={14} />
          <input placeholder="Cari akun TOTP" value={query} spellCheck={false} onChange={e => setQuery(e.target.value)} />
          {query ? <button className="iv-icon-btn" onClick={() => setQuery('')} title="Bersihkan"><I n="close" s={13} /></button> : null}
        </div>
      </div>
      <div className="iv-fv-body">
        <div className="iv-totp-list">
          <p className="iv-cred-hint">Kode dihitung di server dan selalu terlihat, tanpa password. Ikon salin menyalin kode; klik baris untuk melihat detailnya. Seed tetap tersembunyi sampai Tampilkan.</p>
          {!list ? <div className="iv-fv-note"><span className="iv-spin" /> Memuat…</div> : null}
          {list && !all.length ? <div className="iv-fv-note">Belum ada akun TOTP. Tambahkan lewat Cred baru, pilih isi cepat TOTP.</div> : null}
          {list && all.length && !groups.length ? <div className="iv-fv-note">Tidak ada akun yang cocok dengan &quot;{query.trim()}&quot;.</div> : null}
          {groups.map(g => (
            <TotpRow key={g.name} name={g.name} onCopy={code => { copyText(code); c.showToast('Kode disalin') }} onOpen={() => setOpen(g.name)} />
          ))}
        </div>
      </div>
      {opened ? (
        <Drawer title={opened.name} sub="TOTP" onClose={() => setOpen(null)} wide>
          <TotpCodeBox group={opened.name} />
          <CredForm key={opened.name} group={opened} />
        </Drawer>
      ) : null}
    </div>
  )
}

// kode TOTP berjalan untuk grup jenis TOTP: selalu terlihat, tanpa Tampilkan (kodenya dihitung server, seed tidak dikirim)
function TotpCodeBox({ group }: { group: string }) {
  const c = useClient()
  useTotpFeed(c, [group])
  return <TotpCard name={group} onCopy={code => { copyText(code); c.showToast('Kode disalin') }} />
}

// semua kredensial sekaligus: satu password membuka nilai semua grup, bisa dicari dan disalin per baris
function GlobalView() {
  const c = useClient()
  const ui = useUI()
  const { list, revealed } = useCreds(c)
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const groups = (list ?? []).filter(g => !q || g.name.toLowerCase().includes(q) || typeOf(g.type).toLowerCase().includes(q) || g.fields.some(f => f.key.toLowerCase().includes(q)))
  const count = (list ?? []).reduce((n, g) => n + g.fields.length, 0)
  return (
    <div className="iv-col">
      <div className="iv-head">
        {!ui.sidebarOpen ? <button className="iv-icon-btn" onClick={() => setUI({ sidebarOpen: true })} title="Tampilkan sidebar (Ctrl+B)"><I n="sidebar" /></button> : null}
        <span className="iv-head-title">Semua kredensial</span>
        <span className="iv-pill ok"><I n="shield" s={13} /> {(list ?? []).length} grup, {count} nilai</span>
        <div className="iv-cred-search iv-cred-search-head">
          <I n="search" s={14} />
          <input placeholder="Cari grup, jenis, atau kunci" value={query} spellCheck={false} onChange={e => setQuery(e.target.value)} />
          {query ? <button className="iv-icon-btn" onClick={() => setQuery('')} title="Bersihkan"><I n="close" s={13} /></button> : null}
        </div>
      </div>
      <div className="iv-fv-body">
        <div className="iv-cred-global">
          <RevealBar label="Tampilkan semua" />
          {!list ? <div className="iv-fv-note"><span className="iv-spin" /> Memuat…</div> : null}
          {list && !groups.length ? <div className="iv-fv-note">{q ? `Tidak ada yang cocok dengan "${query.trim()}".` : 'Belum ada kredensial.'}</div> : null}
          {groups.map(g => (
            <div key={g.name} className="iv-cred-global-group">
              <div className="iv-cred-global-head">
                <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="shield" s={15} /></span>
                <b>{g.name}</b>
                <span className="iv-pill">{typeOf(g.type)}</span>
              </div>
              {g.fields.map(f => {
                const value = revealed?.[g.name]?.[f.key]
                return (
                  <div key={f.key} className="iv-cred-global-row">
                    <span className="iv-cred-global-key">{f.key}</span>
                    <span className="iv-cred-global-val" title={value}>{value ?? (f.empty ? 'belum diisi' : '••••••••')}</span>
                    {value !== undefined ? <button className="iv-icon-btn" title="Salin nilai" onClick={() => { copyText(value); c.showToast('Disalin') }}><I n="copy" s={15} /></button> : null}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// tombol Tampilkan: minta password halaman Cred (membuatnya kalau belum ada), lalu membuka nilai semua grup
function RevealBar({ label = 'Tampilkan' }: { label?: string }) {
  const c = useClient()
  const { revealed } = useCreds(c)
  const [open, setOpen] = useState(false)
  const [isSet, setIsSet] = useState<boolean | null>(null)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const show = () => {
    setOpen(true)
    setErr('')
    setIsSet(null)
    c.credLock().then(l => setIsSet(l.set), e => setErr(errText(e)))
  }
  const close = () => {
    setOpen(false)
    setPw('')
    setPw2('')
    setErr('')
  }
  const creating = isSet === false
  const submit = async () => {
    if (creating && pw !== pw2) return setErr('Konfirmasi password tidak sama')
    setBusy(true)
    setErr('')
    try {
      if (creating) await c.setCredLock(pw)
      setRevealed(await c.revealCreds(pw))
      close()
    } catch (e) {
      setErr(errText(e))
    }
    setBusy(false)
  }

  if (revealed) {
    return (
      <div className="iv-cred-reveal">
        <span className="iv-pill warn"><I n="eye" s={13} /> Nilai sedang ditampilkan</span>
        <button className="iv-btn-mini" onClick={() => setRevealed(null)}>Sembunyikan</button>
      </div>
    )
  }
  if (!open) {
    return (
      <div className="iv-cred-reveal">
        <button className="iv-btn-mini" onClick={show}><I n="eye" s={15} /> {label}</button>
      </div>
    )
  }
  return (
    <form className="iv-cred-reveal-form" onSubmit={e => { e.preventDefault(); if (isSet !== null && pw) void submit() }}>
      <p className="iv-cred-hint">
        {isSet === null ? 'Memeriksa…' : creating ? 'Buat password untuk halaman Cred. Password ini yang diminta setiap kali Anda menekan Tampilkan, dan tidak bisa dibaca agen.' : 'Masukkan password halaman Cred untuk menampilkan nilai kredensial.'}
      </p>
      <input className="iv-field" type="password" autoFocus autoComplete={creating ? 'new-password' : 'current-password'} value={pw} placeholder={creating ? 'Password baru (minimal 6 karakter)' : 'Password halaman Cred'} onChange={e => setPw(e.target.value)} />
      {creating ? <input className="iv-field" type="password" autoComplete="new-password" value={pw2} placeholder="Ulangi password" onChange={e => setPw2(e.target.value)} /> : null}
      {err ? <div className="iv-folder-err">{err}</div> : null}
      <div className="iv-cred-actions">
        <button type="submit" className="iv-btn-mini primary" disabled={busy || isSet === null || !pw}>{busy ? 'Memeriksa…' : creating ? 'Buat dan tampilkan' : 'Tampilkan'}</button>
        <button type="button" className="iv-btn-mini" onClick={close}>Batal</button>
      </div>
    </form>
  )
}

// formulir satu grup; dibuat ulang (key) tiap pindah grup supaya isian grup lain tidak terbawa
function CredForm({ group, initialType }: { group?: CredGroup; initialType?: string }) {
  const c = useClient()
  const { revealed, list } = useCreds(c)
  // tanpa Tampilkan, nilai tersimpan tidak sampai ke sini: baris lama hanya penanda "sudah terisi"
  const [name, setName] = useState(group?.name ?? '')
  const [type, setType] = useState(typeOf(group?.type ?? initialType))
  const [rows, setRows] = useState<Row[]>(() => (group ? group.fields.map(f => ({ key: f.key, value: '', had: true, empty: f.empty })) : [{ key: '', value: '', had: false }]))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const g = group?.name

  const preset = (p: (typeof PRESETS)[number]) => {
    setName(n => n || p.name)
    setType(p.type)
    setRows(p.keys.map(key => ({ key, value: '', had: false })))
  }
  const setRow = (i: number, patch: Partial<Row>) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const clean = name.trim().toLowerCase()
  const used = rows.filter(r => r.key.trim())
  const ready = !!clean && used.length > 0 && used.every(r => r.had || r.value !== '')

  const save = () => {
    setBusy(true)
    setErr('')
    c.saveCred(clean, used.map(r => ({ key: r.key.trim(), value: r.value })), type.trim() || DEFAULT_TYPE).then(
      l => {
        setCreds(l)
        setBusy(false)
        setRows(rs => rs.filter(r => r.key.trim()).map(r => ({ ...r, value: '', had: true, empty: r.empty && r.value === '' })))
        c.showToast('Tersimpan di Bima')
        router.replace(`/cred?g=${encodeURIComponent(clean)}`)
      },
      e => {
        setErr(errText(e))
        setBusy(false)
      },
    )
  }
  const remove = () => {
    if (!group) return
    setBusy(true)
    c.deleteCred(group.name).then(
      l => {
        setCreds(l)
        setBusy(false)
        c.showToast('Grup dihapus')
        router.replace('/cred?new=1')
      },
      e => {
        setErr(errText(e))
        setBusy(false)
      },
    )
  }

  const vars = used.map(r => varName(clean || 'grup', r.key.trim()))
  return (
        <div className="iv-cred">
          <p className="iv-cred-hint">Isi kredensial di sini, bukan di percakapan. Agen tidak membaca nilainya: ia hanya tahu nama variabel dan memakainya lewat <code>itsvibes cred run</code>, dan keluaran perintahnya disensor.</p>
          {!g ? (
            <div className="iv-cred-presets">
              <span>Isi cepat</span>
              {PRESETS.map(p => <button key={p.label} className="iv-btn-mini" onClick={() => preset(p)}>{p.label}</button>)}
            </div>
          ) : null}
          <label className="iv-cred-label">Nama grup</label>
          <input className="iv-field" value={name} readOnly={!!g} maxLength={32} placeholder="odoo" spellCheck={false} onChange={e => setName(e.target.value)} />
          <label className="iv-cred-label">Jenis</label>
          <input className="iv-field" list="iv-cred-types" value={type} maxLength={24} placeholder={DEFAULT_TYPE} spellCheck={false} onChange={e => setType(e.target.value)} />
          <datalist id="iv-cred-types">{[...new Set([...TYPES, ...(list ?? []).map(x => typeOf(x.type))])].map(t => <option key={t} value={t} />)}</datalist>
          <p className="iv-cred-hint">Jadi folder di sidebar dan sheet di spreadsheet. Pilih dari daftar atau ketik jenis baru.</p>
          <label className="iv-cred-label">Isi</label>
          {rows.map((r, i) => {
            const open = r.had && g ? revealed?.[g]?.[r.key.toUpperCase()] : undefined
            return (
            <div key={i} className="iv-cred-row">
              <input className="iv-field iv-cred-key" value={r.key} readOnly={r.had} placeholder="PASSWORD" spellCheck={false} maxLength={40} onChange={e => setRow(i, { key: e.target.value.toUpperCase() })} />
              <input
                className="iv-field iv-cred-val"
                type={open !== undefined ? 'text' : 'password'}
                autoComplete="new-password"
                spellCheck={false}
                value={r.value !== '' ? r.value : open ?? ''}
                placeholder={r.had ? (r.empty ? 'Belum diisi. Ketik nilainya' : 'Tersimpan. Ketik untuk mengganti') : 'Nilai'}
                style={r.empty && r.value === '' && open === undefined ? { borderColor: 'var(--warn, #d4a72c)' } : undefined}
                onChange={e => setRow(i, { value: e.target.value })}
              />
              {open !== undefined ? <button className="iv-icon-btn" onClick={() => { copyText(r.value !== '' ? r.value : open); c.showToast('Disalin') }} title="Salin nilai"><I n="copy" s={15} /></button> : null}
              <code className="iv-cred-var" title="Nama variabel untuk agen">{r.key.trim() ? `$${varName(clean || 'grup', r.key.trim())}` : ''}</code>
              <button className="iv-icon-btn" onClick={() => setRows(rs => rs.filter((_, j) => j !== i))} title="Hapus baris"><I n="close" s={15} /></button>
            </div>
            )
          })}
          <div><button className="iv-btn-mini" onClick={() => setRows(rs => [...rs, { key: '', value: '', had: false }])}><I n="plus" s={15} w={2.2} /> Tambah baris</button></div>
          {err ? <div className="iv-folder-err">{err}</div> : null}
          <div className="iv-cred-actions">
            <button className="iv-btn-mini primary" disabled={!ready || busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan'}</button>
            {group ? (
              sure
                ? <><button className="iv-btn-mini" style={{ color: 'var(--err)' }} disabled={busy} onClick={remove}>Ya, hapus grup ini</button><button className="iv-btn-mini" onClick={() => setSure(false)}>Batal</button></>
                : <button className="iv-btn-mini" onClick={() => setSure(true)}>Hapus grup</button>
            ) : null}
          </div>
          {vars.length ? (
            <div className="iv-cred-use">
              <div className="iv-cred-label">Untuk agen</div>
              <div className="iv-cred-chips">
                {vars.map(v => <button key={v} className="iv-btn-mini" onClick={() => { copyText(`$${v}`); c.showToast('Disalin') }} title="Salin nama variabel"><code>${v}</code></button>)}
              </div>
              <p className="iv-cred-hint">Sebut saja tugasnya, misalnya &quot;cek COA saya di Odoo&quot;. Agen mencari nama variabel lewat <code>itsvibes cred list</code> lalu menjalankan:</p>
              <pre className="iv-cred-code">{`itsvibes cred run -- <perintah>\nitsvibes cred run --use=${clean || 'grup'} 'curl -s "$${vars[0]}/..."'`}</pre>
              <p className="iv-cred-hint">Sesi yang sudah berjalan sebelum fitur ini dipasang perlu dimulai ulang agar tahu cara memakainya.</p>
            </div>
          ) : null}
        </div>
  )
}
