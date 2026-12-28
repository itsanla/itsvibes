import { router, useGlobalSearchParams, usePathname } from 'expo-router'
import { useState } from 'react'
import type { CredGroup } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import CredConfirm from './CredConfirm'
import CredImport from './CredImport'
import { DEFAULT_TYPE, TOTP_TYPE, TYPES, addExtraType, cleanType, extraTypes, removeExtraType, setCreds, setRevealed, typeOf, useCreds } from './creds'
import { I } from './ui'

// Tab Cred di sidebar: menu Settings (koneksi Google dan spreadsheet), lalu grup kredensial dikelompokkan per jenis (PAT, MCP, OAuth,
// SSH, TOTP, ...) sebagai folder yang bisa dilipat. Isinya diedit di area utama (CredView).
// Mengatur grup: seret satu atau banyak grup ke folder lain untuk memindahkan (hanya label, tanpa password); pilih banyak lewat kotak
// centang, Ctrl/Cmd+klik, atau Shift+klik; hapus banyak grup atau satu folder beserta isinya wajib password halaman Cred.

// urutan folder: jenis bawaan sesuai daftar, jenis buatan sendiri menyusul urut abjad, JAVAN paling bawah
const rank = (t: string) => (t === DEFAULT_TYPE ? 1e3 : TYPES.includes(t) ? TYPES.indexOf(t) : 100)
const MIME = 'application/x-itsvibes-cred'
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

interface Pending { groups: string[]; title: string; what: string }

export default function CredPanel() {
  const c = useClient()
  const { list, err, missing } = useCreds(c)
  const onCred = usePathname() === '/cred'
  const totpCount = (list ?? []).filter(g => typeOf(g.type) === TOTP_TYPE).length
  const params = useGlobalSearchParams<{ g?: string; new?: string; settings?: string; totp?: string; all?: string }>()
  const [open, setOpen] = useState<Set<string>>(() => new Set()) // folder terbuka; bawaan semua tertutup
  const [closed, setClosed] = useState<Set<string>>(() => new Set()) // folder yang sengaja ditutup, walau grupnya sedang dibuka
  const [extra, setExtra] = useState<string[]>(() => extraTypes())
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [query, setQuery] = useState('')
  const [addName, setAddName] = useState('')
  const [addErr, setAddErr] = useState('')
  const [sel, setSel] = useState<Set<string>>(() => new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [dragging, setDragging] = useState<Set<string>>(() => new Set())
  const [pending, setPending] = useState<Pending | null>(null)
  if (missing) {
    return (
      <div className="iv-list">
        <div className="iv-tree-note" style={{ display: 'block', padding: '16px 10px', lineHeight: 1.55 }}>
          Server Bima belum mengenal halaman Cred. Jalankan <code>systemctl --user restart itsvibes</code> di Bima, lalu muat ulang halaman ini.
        </div>
      </div>
    )
  }
  // TOTP tidak jadi folder: kodenya tampil di satu menu tersendiri, seperti Settings
  const byType = new Map<string, CredGroup[]>((list ? [...TYPES, ...extra] : []).filter(t => t !== TOTP_TYPE).map(t => [t, []]))
  for (const g of list ?? []) {
    if (typeOf(g.type) === TOTP_TYPE) continue
    byType.set(typeOf(g.type), [...(byType.get(typeOf(g.type)) ?? []), g])
  }
  const q = query.trim().toLowerCase()
  const shown = q ? new Map([...byType].map(([t, gs]) => [t, gs.filter(g => g.name.toLowerCase().includes(q) || g.fields.some(f => f.key.toLowerCase().includes(q)))])) : byType
  const types = [...shown.keys()].filter(t => !q || (shown.get(t) ?? []).length).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const toggle = (t: string) => {
    if (isOpen(t)) {
      setOpen(s => { const n = new Set(s); n.delete(t); return n })
      setClosed(s => new Set(s).add(t))
    } else {
      setClosed(s => { const n = new Set(s); n.delete(t); return n })
      setOpen(s => new Set(s).add(t))
    }
  }
  // folder yang berisi grup yang sedang dibuka ikut terbuka, kecuali pengguna baru saja menutupnya
  const isOpen = (t: string) => !!q || (!closed.has(t) && (open.has(t) || (onCred && !!params.g && !!byType.get(t)?.some(g => g.name === params.g))))
  const order = types.flatMap(t => (isOpen(t) ? (byType.get(t) ?? []).map(g => g.name) : []))

  const pick = (name: string) => {
    setSel(s => {
      const n = new Set(s)
      if (n.has(name)) n.delete(name)
      else n.add(name)
      return n
    })
    setAnchor(name)
  }
  const pickRange = (name: string) => {
    const a = anchor ? order.indexOf(anchor) : -1
    const b = order.indexOf(name)
    if (a < 0 || b < 0) return pick(name)
    const [from, to] = a < b ? [a, b] : [b, a]
    setSel(s => new Set([...s, ...order.slice(from, to + 1)]))
  }

  const moveTo = (names: string[], type: string) => {
    const cur = new Map((list ?? []).map(g => [g.name, typeOf(g.type)]))
    const todo = names.filter(n => cur.has(n) && cur.get(n) !== type)
    if (!todo.length) return
    c.moveCreds(todo, type).then(
      l => {
        setCreds(l)
        setSel(new Set())
        setClosed(s => { const n = new Set(s); n.delete(type); return n })
        setOpen(s => new Set(s).add(type))
        c.showToast(`${todo.length} grup dipindah ke ${type}`)
      },
      e => c.showToast(errText(e)),
    )
  }
  const remove = async (p: Pending, password: string) => {
    const l = await c.deleteCreds(p.groups, password)
    setCreds(l)
    setRevealed(null)
    setSel(new Set())
    setPending(null)
    c.showToast(`${p.groups.length} grup dihapus`)
    if (params.g && p.groups.includes(params.g)) router.replace('/cred?new=1')
  }

  const isCredDrag = (e: React.DragEvent) => e.dataTransfer.types.includes(MIME)
  const dragStart = (e: React.DragEvent, name: string) => {
    const names = sel.has(name) ? [...sel] : [name]
    e.dataTransfer.setData(MIME, JSON.stringify(names))
    e.dataTransfer.setData('text/plain', names.join(', '))
    e.dataTransfer.effectAllowed = 'move'
    if (names.length > 1) {
      const ghost = document.createElement('div')
      ghost.className = 'iv-cred-ghost'
      ghost.textContent = `${names.length} grup`
      document.body.appendChild(ghost)
      e.dataTransfer.setDragImage(ghost, 12, 12)
      setTimeout(() => ghost.remove(), 0)
    }
    setDragging(new Set(names))
  }
  const dropOn = (e: React.DragEvent, type: string) => {
    if (!isCredDrag(e)) return
    e.preventDefault()
    setOver(null)
    setDragging(new Set())
    try {
      const names = JSON.parse(e.dataTransfer.getData(MIME)) as unknown
      if (Array.isArray(names)) moveTo(names.filter((n): n is string => typeof n === 'string'), type)
    } catch {
      // bukan seretan dari sini
    }
  }

  const row = (key: string, active: boolean, go: () => void, body: React.ReactNode, indent = 6) => (
    <div
      key={key}
      role="button"
      tabIndex={0}
      className={`iv-tree-row iv-short${active ? ' active' : ''}`}
      onClick={go}
      onKeyDown={e => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          go()
        }
      }}
      style={{ paddingLeft: indent }}
    >
      {body}
    </div>
  )

  const folderGroups = (t: string) => shown.get(t) ?? []
  const folderAll = (t: string) => byType.get(t) ?? []
  const names = (gs: string[]) => (gs.length > 8 ? `${gs.slice(0, 8).join(', ')} dan ${gs.length - 8} lainnya` : gs.join(', '))
  const addFolder = () => {
    const name = cleanType(addName)
    if (!name) return setAddErr('Nama folder kosong')
    if ([...byType.keys()].some(t => t.toLowerCase() === name.toLowerCase())) return setAddErr(`Folder ${name} sudah ada`)
    addExtraType(name)
    setExtra(extraTypes())
    setClosed(s => { const n = new Set(s); n.delete(name); return n })
    setOpen(s => new Set(s).add(name))
    setAdding(false)
    setAddName('')
    setAddErr('')
    router.push(`/cred?new=1&type=${encodeURIComponent(name)}`)
  }

  return (
    <>
      <button className="iv-new" onClick={() => router.push('/cred?new=1')}>
        <I n="plus" s={18} w={2.4} /> Cred baru
      </button>
      <div className="iv-folder-bar">
        <button className="iv-btn-mini" onClick={() => { setAdding(!adding); setAddErr('') }}><I n="plus" s={15} w={2.2} /> Folder baru</button>
        <button className="iv-btn-mini" style={{ marginLeft: 6 }} onClick={() => setImporting(true)} title="Satu berkas JSON jadi satu folder berisi banyak grup"><I n="upload" s={15} /> Impor JSON</button>
      </div>
      {adding ? (
        <form className="iv-folder-add" onSubmit={e => { e.preventDefault(); addFolder() }} onKeyDown={e => e.key === 'Escape' && setAdding(false)}>
          <input autoFocus placeholder="Nama folder, misalnya Odoo" value={addName} maxLength={24} spellCheck={false} onChange={e => setAddName(e.target.value)} />
          {addErr ? <div className="iv-folder-err">{addErr}</div> : null}
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
            <button type="button" className="iv-btn-mini" onClick={() => setAdding(false)}>Batal</button>
            <button type="submit" className="iv-btn-mini primary" disabled={!cleanType(addName)}>Tambah</button>
          </div>
        </form>
      ) : null}
      <div className="iv-cred-search">
        <I n="search" s={14} />
        <input placeholder="Cari grup atau kunci" value={query} spellCheck={false} onChange={e => setQuery(e.target.value)} />
        {query ? <button className="iv-icon-btn" onClick={() => setQuery('')} title="Bersihkan"><I n="close" s={13} /></button> : null}
      </div>
      {sel.size ? (
        <div className="iv-cred-bulk">
          <span>{sel.size} dipilih. Seret ke folder untuk memindahkan.</span>
          <button className="iv-btn-mini" style={{ color: 'var(--err)' }} onClick={() => setPending({ groups: [...sel], title: `Hapus ${sel.size} grup`, what: names([...sel]) })}><I n="trash" s={14} /> Hapus</button>
          <button className="iv-btn-mini" onClick={() => setSel(new Set())}>Batal</button>
        </div>
      ) : null}
      <div className={`iv-list iv-tree${sel.size ? ' picking' : ''}`}>
        {row('settings', onCred && (!!params.settings || params.g === 'google'), () => router.push('/cred?settings=1'), (
          <>
            <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="gear" s={16} /></span>
            <span className="iv-tree-name"><span className="iv-short-label">Settings</span><span className="iv-short-path">Google dan spreadsheet</span></span>
          </>
        ))}
        {row('all', onCred && !!params.all, () => router.push('/cred?all=1'), (
          <>
            <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="list" s={16} /></span>
            <span className="iv-tree-name"><span className="iv-short-label">Semua</span><span className="iv-short-path">Semua nilai, satu password</span></span>
          </>
        ))}
        {row('totp', onCred && !!params.totp, () => router.push('/cred?totp=1'), (
          <>
            <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="shield" s={16} /></span>
            <span className="iv-tree-name"><span className="iv-short-label">TOTP</span><span className="iv-short-path">Kode sekali pakai</span></span>
            <span className="iv-tree-count">{totpCount}</span>
          </>
        ))}
        {err ? <div className="iv-tree-note err">{err}</div> : null}
        {!list && !err ? <div className="iv-tree-note"><span className="iv-spin" /> Memuat…</div> : null}
        {list && !list.length ? <div className="iv-tree-note" style={{ padding: '12px 10px', lineHeight: 1.5 }}>Belum ada kredensial. Tambahkan Odoo, email, atau token API supaya agen bisa memakainya tanpa pernah membaca isinya.</div> : null}
        {types.map(t => (
          <div
            key={t}
            className={`iv-cred-folder${over === t ? ' drop' : ''}`}
            onDragOver={e => {
              if (!isCredDrag(e)) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (over !== t) setOver(t)
            }}
            onDragLeave={e => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null)
            }}
            onDrop={e => dropOn(e, t)}
          >
            {row(`t:${t}`, false, () => toggle(t), (
              <>
                <span className="iv-tree-chev"><I n={isOpen(t) ? 'chevronDown' : 'chevronRight'} s={14} /></span>
                <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="folder" s={16} /></span>
                <span className="iv-tree-name"><span className="iv-short-label">{t}</span></span>
                {!folderAll(t).length && extra.some(x => x.toLowerCase() === t.toLowerCase()) ? (
                  <button
                    className="iv-cred-folder-del"
                    title={`Hapus folder kosong ${t}`}
                    onClick={e => {
                      e.stopPropagation()
                      removeExtraType(t)
                      setExtra(extraTypes())
                    }}
                  >
                    <I n="trash" s={13} />
                  </button>
                ) : null}
                {folderAll(t).length ? (
                  <button
                    className="iv-cred-folder-del"
                    title={`Hapus folder ${t} beserta isinya`}
                    onClick={e => {
                      e.stopPropagation()
                      const gs = folderAll(t).map(g => g.name)
                      setPending({ groups: gs, title: `Hapus folder ${t}`, what: `semua ${gs.length} grup di folder ${t}: ${names(gs)}` })
                    }}
                  >
                    <I n="trash" s={13} />
                  </button>
                ) : null}
                <span className="iv-tree-count">{q ? `${folderGroups(t).length}/${folderAll(t).length}` : folderAll(t).length}</span>
              </>
            ), 2)}
            {!isOpen(t) || !folderGroups(t).length ? null : folderGroups(t).map(g => (
              <div
                key={g.name}
                role="button"
                tabIndex={0}
                draggable
                className={`iv-tree-row iv-short${onCred && params.g === g.name ? ' active' : ''}${sel.has(g.name) ? ' sel' : ''}${dragging.has(g.name) ? ' dragging' : ''}`}
                style={{ paddingLeft: 22 }}
                onDragStart={e => dragStart(e, g.name)}
                onDragEnd={() => {
                  setDragging(new Set())
                  setOver(null)
                }}
                onClick={e => {
                  if (e.ctrlKey || e.metaKey) pick(g.name)
                  else if (e.shiftKey) pickRange(g.name)
                  else router.push(`/cred?g=${encodeURIComponent(g.name)}`)
                }}
                onKeyDown={e => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    router.push(`/cred?g=${encodeURIComponent(g.name)}`)
                  }
                }}
              >
                <span
                  role="checkbox"
                  aria-checked={sel.has(g.name)}
                  aria-label={`Pilih ${g.name}`}
                  className={`iv-cred-check${sel.has(g.name) ? ' on' : ''}`}
                  onClick={e => {
                    e.stopPropagation()
                    if (e.shiftKey) pickRange(g.name)
                    else pick(g.name)
                  }}
                >
                  <I n="check" s={11} w={3} />
                </span>
                <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="shield" s={15} /></span>
                <span className="iv-tree-name"><span className="iv-short-label">{g.name}</span><span className="iv-short-path">{g.fields.length} variabel</span></span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {importing ? (
        <CredImport
          folders={[...byType.keys(), TOTP_TYPE]}
          onClose={() => setImporting(false)}
          onDone={t => {
            setImporting(false)
            setClosed(s => { const n = new Set(s); n.delete(t); return n })
            setOpen(s => new Set(s).add(t))
            if (t === TOTP_TYPE) router.push('/cred?totp=1')
          }}
        />
      ) : null}
      {pending ? (
        <CredConfirm title={pending.title} confirm={`Hapus ${pending.groups.length} grup`} onClose={() => setPending(null)} onConfirm={pw => remove(pending, pw)}>
          Akan dihapus beserta nilainya: {pending.what}.
        </CredConfirm>
      ) : null}
    </>
  )
}
