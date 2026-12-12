import { router, useGlobalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { useClient } from '../lib/client'
import { shortPath } from '../lib/format'
import { termUrl } from './TerminalPanel'
import { I, setUI } from './ui'

// Isi tab Terminal di area utama: satu sesi terminal (?id=) di iframe /terminal.html, tinggi penuh. Shell-nya hidup di Bima,
// jadi pindah ke terminal lain tidak menghentikannya; kalau sudah berhenti, dibuka lagi di folder terakhirnya.
export default function TermView() {
  const c = useClient()
  const id = useGlobalSearchParams<{ id?: string }>().id
  const t = c.terms?.find(x => x.id === id)
  useEffect(() => {
    if (!c.terms) void c.loadTerms()
    else if (!t && c.terms[0]) router.replace(termUrl(c.terms[0].id))
  }, [c, c.terms, t])
  if (c.termsErr) return <div className="iv-center" style={{ padding: 24, textAlign: 'center' }}>{c.termsErr}</div>
  if (c.terms && !c.terminalEnabled) {
    return (
      <div className="iv-center" style={{ flexDirection: 'column', gap: 12, padding: 24, textAlign: 'center' }}>
        <div>Terminal masih mati di server. Shell berjalan sebagai user Bima tanpa batas folder, jadi nyalakan hanya kalau perlu.</div>
        <button className="iv-btn" onClick={() => setUI({ settings: true })}>Buka Pengaturan</button>
      </div>
    )
  }
  if (!t) return <div className="iv-center">Memuat…</div>
  return (
    <div className="iv-col">
    <section className="iv-term iv-term-full" aria-label={`Terminal ${t.name}`}>
      <div className="iv-term-head">
        <I n="terminal" s={15} />
        <b>{t.name}</b>
        <span className="iv-term-cwd" title={t.cwd}>{shortPath(t.cwd)}</span>
        <div className="iv-spacer" />
        <span style={{ fontSize: 12 }}>Folder terakhir diingat, shell tetap hidup saat pindah</span>
      </div>
      <TermFrame key={t.id} id={t.id} cwd={t.cwd} title={`Terminal ${t.name}`} />
    </section>
    </div>
  )
}

// alamat dibuat sekali per sesi: daftar yang dimuat ulang (folder berubah) tidak boleh memuat ulang iframe
function TermFrame({ id, cwd, title }: { id: string; cwd: string; title: string }) {
  const c = useClient()
  const [src] = useState(() => c.terminalUrl(id, cwd))
  return <iframe className="iv-term-frame" src={src} title={title} allow="clipboard-read; clipboard-write" />
}
