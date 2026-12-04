import { router, useGlobalSearchParams, usePathname } from 'expo-router'
import { useState } from 'react'
import type { CredGroup } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import CredConfirm from './CredConfirm'
import { DEFAULT_TYPE, TOTP_TYPE, TYPES, setCreds, setRevealed, typeOf, useCreds } from './creds'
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
  const params = useGlobalSearchParams<{ g?: string; new?: string; settings?: string; totp?: string }>()
  const [open, setOpen] = useState<Set<string>>(() => new Set()) // folder terbuka; bawaan semua tertutup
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
  const byType = new Map<string, CredGroup[]>((list ? TYPES : []).filter(t => t !== TOTP_TYPE).map(t => [t, []]))
  for (const g of list ?? []) {
    if (typeOf(g.type) === TOTP_TYPE) continue
    byType.set(typeOf(g.type), [...(byType.get(typeOf(g.type)) ?? []), g])
  }
  const types = [...byType.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const toggle = (t: string) => setOpen(s => {
    const n = new Set(s)
    if (n.has(t)) n.delete(t)
    else n.add(t)
    return n
  })
  // folder yang berisi grup yang sedang dibuka ikut terbuka, supaya tidak hilang dari pandangan setelah muat ulang
  const isOpen = (t: string) => open.has(t) || (onCred && !!params.g && !!byType.get(t)?.some(g => g.name === params.g))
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

  const folderGroups = (t: string) => byType.get(t) ?? []
  const names = (gs: string[]) => (gs.length > 8 ? `${gs.slice(0, 8).join(', ')} dan ${gs.length - 8} lainnya` : gs.join(', '))

  return (
    <>
      <button className="iv-new" onClick={() => router.push('/cred?new=1')}>
        <I n="plus" s={18} w={2.4} /> Cred baru
      </button>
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
                {folderGroups(t).length ? (
                  <button
                    className="iv-cred-folder-del"
                    title={`Hapus folder ${t} beserta isinya`}
                    onClick={e => {
                      e.stopPropagation()
                      const gs = folderGroups(t).map(g => g.name)
                      setPending({ groups: gs, title: `Hapus folder ${t}`, what: `semua ${gs.length} grup di folder ${t}: ${names(gs)}` })
                    }}
                  >
                    <I n="trash" s={13} />
                  </button>
                ) : null}
                <span className="iv-tree-count">{folderGroups(t).length}</span>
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
      {pending ? (
        <CredConfirm title={pending.title} confirm={`Hapus ${pending.groups.length} grup`} onClose={() => setPending(null)} onConfirm={pw => remove(pending, pw)}>
          Akan dihapus beserta nilainya: {pending.what}.
        </CredConfirm>
      ) : null}
    </>
  )
}
