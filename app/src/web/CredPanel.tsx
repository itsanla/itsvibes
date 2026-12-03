import { router, useGlobalSearchParams, usePathname } from 'expo-router'
import { useClient } from '../lib/client'
import { useCreds } from './creds'
import { I } from './ui'

// Tab Cred di sidebar: daftar grup kredensial (odoo, email, ...). Isinya diedit di area utama (CredView).

export default function CredPanel() {
  const c = useClient()
  const { list, err, missing } = useCreds(c)
  const onCred = usePathname() === '/cred'
  const params = useGlobalSearchParams<{ g?: string; new?: string }>()
  if (missing) {
    return (
      <div className="iv-list">
        <div className="iv-tree-note" style={{ display: 'block', padding: '16px 10px', lineHeight: 1.55 }}>
          Server Bima belum mengenal halaman Cred. Jalankan <code>systemctl --user restart itsvibes</code> di Bima, lalu muat ulang halaman ini.
        </div>
      </div>
    )
  }
  return (
    <>
      <button className="iv-new" onClick={() => router.push('/cred?new=1')}>
        <I n="plus" s={18} w={2.4} /> Cred baru
      </button>
      <div className="iv-list iv-tree">
        {err ? <div className="iv-tree-note err">{err}</div> : null}
        {!list && !err ? <div className="iv-tree-note"><span className="iv-spin" /> Memuat…</div> : null}
        {list && !list.length ? <div className="iv-tree-note" style={{ padding: '12px 10px', lineHeight: 1.5 }}>Belum ada kredensial. Tambahkan Odoo, email, atau token API supaya agen bisa memakainya tanpa pernah membaca isinya.</div> : null}
        {list?.map(g => (
          <div
            key={g.name}
            role="button"
            tabIndex={0}
            className={`iv-tree-row iv-short${onCred && params.g === g.name ? ' active' : ''}`}
            onClick={() => router.push(`/cred?g=${encodeURIComponent(g.name)}`)}
            onKeyDown={e => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault()
                router.push(`/cred?g=${encodeURIComponent(g.name)}`)
              }
            }}
          >
            <span className="iv-tree-ico" style={{ color: 'var(--accent)', marginLeft: 6 }}><I n="shield" s={16} /></span>
            <span className="iv-tree-name">
              <span className="iv-short-label">{g.name}</span>
              <span className="iv-short-path">{g.fields.length} variabel</span>
            </span>
          </div>
        ))}
      </div>
    </>
  )
}
