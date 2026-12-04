import { router, useGlobalSearchParams, usePathname } from 'expo-router'
import { useState } from 'react'
import type { CredGroup } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { DEFAULT_TYPE, TOTP_TYPE, TYPES, typeOf, useCreds } from './creds'
import { TotpInline, useTotpFeed } from './TotpCode'
import { I, copyText } from './ui'

// Tab Cred di sidebar: menu Settings (koneksi Google dan spreadsheet), lalu grup kredensial dikelompokkan per jenis (PAT, MCP, OAuth,
// SSH, TOTP, ...) sebagai folder yang bisa dilipat. Isinya diedit di area utama (CredView).

// urutan folder: jenis bawaan sesuai daftar, jenis buatan sendiri menyusul urut abjad, JAVAN paling bawah
const rank = (t: string) => (t === DEFAULT_TYPE ? 1e3 : TYPES.includes(t) ? TYPES.indexOf(t) : 100)

export default function CredPanel() {
  const c = useClient()
  const { list, err, missing } = useCreds(c)
  const onCred = usePathname() === '/cred'
  const totpNames = (list ?? []).filter(g => typeOf(g.type) === TOTP_TYPE && g.fields.some(f => f.key === 'SEED')).map(g => g.name)
  useTotpFeed(c, totpNames)
  const params = useGlobalSearchParams<{ g?: string; new?: string; settings?: string }>()
  const [open, setOpen] = useState<Set<string>>(() => new Set()) // folder terbuka; bawaan semua tertutup
  if (missing) {
    return (
      <div className="iv-list">
        <div className="iv-tree-note" style={{ display: 'block', padding: '16px 10px', lineHeight: 1.55 }}>
          Server Bima belum mengenal halaman Cred. Jalankan <code>systemctl --user restart itsvibes</code> di Bima, lalu muat ulang halaman ini.
        </div>
      </div>
    )
  }
  const byType = new Map<string, CredGroup[]>((list ? TYPES : []).filter(t => t !== DEFAULT_TYPE).map(t => [t, []]))
  for (const g of list ?? []) byType.set(typeOf(g.type), [...(byType.get(typeOf(g.type)) ?? []), g])
  const types = [...byType.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const toggle = (t: string) => setOpen(s => {
    const n = new Set(s)
    if (n.has(t)) n.delete(t)
    else n.add(t)
    return n
  })
  // folder yang berisi grup yang sedang dibuka ikut terbuka, supaya tidak hilang dari pandangan setelah muat ulang
  const isOpen = (t: string) => open.has(t) || (onCred && !!params.g && !!byType.get(t)?.some(g => g.name === params.g))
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

  return (
    <>
      <button className="iv-new" onClick={() => router.push('/cred?new=1')}>
        <I n="plus" s={18} w={2.4} /> Cred baru
      </button>
      <div className="iv-list iv-tree">
        {row('settings', onCred && (!!params.settings || params.g === 'google'), () => router.push('/cred?settings=1'), (
          <>
            <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="gear" s={16} /></span>
            <span className="iv-tree-name"><span className="iv-short-label">Settings</span><span className="iv-short-path">Google dan spreadsheet</span></span>
          </>
        ))}
        {err ? <div className="iv-tree-note err">{err}</div> : null}
        {!list && !err ? <div className="iv-tree-note"><span className="iv-spin" /> Memuat…</div> : null}
        {list && !list.length ? <div className="iv-tree-note" style={{ padding: '12px 10px', lineHeight: 1.5 }}>Belum ada kredensial. Tambahkan Odoo, email, atau token API supaya agen bisa memakainya tanpa pernah membaca isinya.</div> : null}
        {types.map(t => (
          <div key={t} className="iv-cred-folder">
            {row(`t:${t}`, false, () => toggle(t), (
              <>
                <span className="iv-tree-chev"><I n={isOpen(t) ? 'chevronDown' : 'chevronRight'} s={14} /></span>
                <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="folder" s={16} /></span>
                <span className="iv-tree-name"><span className="iv-short-label">{t}</span></span>
                <span className="iv-tree-count">{byType.get(t)?.length}</span>
              </>
            ), 2)}
            {!isOpen(t) || !byType.get(t)?.length ? null : byType.get(t)?.map(g => row(g.name, onCred && params.g === g.name, () => router.push(`/cred?g=${encodeURIComponent(g.name)}`), (
              <>
                <span className="iv-tree-ico" style={{ color: 'var(--accent)' }}><I n="shield" s={15} /></span>
                <span className="iv-tree-name"><span className="iv-short-label">{g.name}</span>{t === TOTP_TYPE && totpNames.includes(g.name) ? <TotpInline name={g.name} onCopy={code => { copyText(code); c.showToast('Kode disalin') }} /> : <span className="iv-short-path">{g.fields.length} variabel</span>}</span>
              </>
            ), 26))}
          </div>
        ))}
      </div>
    </>
  )
}
