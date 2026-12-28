import { router, useGlobalSearchParams, usePathname } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import type { CredGroup } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { drawer } from '../lib/drawer'
import { C } from '../lib/theme'
import { DEFAULT_TYPE, TOTP_TYPE, TYPES, addExtraType, cleanType, extraTypes, removeExtraType, setCreds, setRevealed, typeOf, useCreds } from '../web/creds'
import CredImport from './CredImport'
import Icon from './Icon'
import Sheet, { Group, Row, SectionLabel } from './Sheet'

// Tab Cred di drawer HP (pasangan web/CredPanel): menu Semua, TOTP, dan Pengaturan, lalu grup kredensial per jenis sebagai folder
// yang bisa dilipat. Ketuk grup membuka formulirnya (layar /cred). Tahan grup untuk memindah atau menghapusnya; "Pilih banyak"
// memindah/menghapus beberapa grup sekaligus. Menghapus wajib password halaman Cred.

const rank = (t: string) => (t === DEFAULT_TYPE ? 1e3 : TYPES.includes(t) ? TYPES.indexOf(t) : 100)
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
type Href = `/cred?${string}`

export function openCred(href: Href) {
  drawer.close()
  router.replace(href)
}

// 'empty': folder buatan sendiri yang masih kosong, hanya bisa dihapus dari daftar
interface Menu { groups: string[]; title: string; step: 'menu' | 'move' | 'delete' | 'empty' }

export default function CredPanel() {
  const c = useClient()
  const { list, err, missing } = useCreds(c)
  const onCred = usePathname() === '/cred'
  const params = useGlobalSearchParams<{ g?: string }>()
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const [query, setQuery] = useState('')
  const [sel, setSel] = useState<Set<string> | null>(null) // null = bukan mode pilih
  const [menu, setMenu] = useState<Menu | null>(null)
  const [pw, setPw] = useState('')
  const [newType, setNewType] = useState('')
  const [menuErr, setMenuErr] = useState('')
  const [extra, setExtra] = useState<string[]>(() => extraTypes())
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [isSet, setIsSet] = useState<boolean | null>(null) // password halaman Cred sudah ada?
  const [pw2, setPw2] = useState('')
  const deleting = menu?.step === 'delete'
  useEffect(() => {
    if (deleting) c.credLock().then(l => setIsSet(l.set), e => setMenuErr(errText(e)))
  }, [c, deleting])
  const [busy, setBusy] = useState(false)

  if (missing) return <Text style={s.note}>Server Bima belum mengenal halaman Cred. Jalankan systemctl --user restart itsvibes di Bima.</Text>

  const byType = new Map<string, CredGroup[]>((list ? [...TYPES, ...extra] : []).filter(t => t !== TOTP_TYPE).map(t => [t, []]))
  for (const g of list ?? []) {
    if (typeOf(g.type) === TOTP_TYPE) continue
    byType.set(typeOf(g.type), [...(byType.get(typeOf(g.type)) ?? []), g])
  }
  const q = query.trim().toLowerCase()
  const match = (g: CredGroup) => !q || g.name.toLowerCase().includes(q) || g.fields.some(f => f.key.toLowerCase().includes(q))
  const types = [...byType.keys()].filter(t => !q || byType.get(t)!.some(match)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const isOpen = (t: string) => !!q || open.has(t) || (onCred && !!params.g && !!byType.get(t)?.some(g => g.name === params.g))
  const toggle = (t: string) => setOpen(o => {
    const n = new Set(o)
    if (isOpen(t)) n.delete(t)
    else n.add(t)
    return n
  })
  const totpCount = (list ?? []).filter(g => typeOf(g.type) === TOTP_TYPE).length
  const allTypes = [...new Set([...TYPES, ...extra, ...(list ?? []).map(g => typeOf(g.type))])].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))

  const closeMenu = () => {
    setMenu(null)
    setPw('')
    setPw2('')
    setNewType('')
    setMenuErr('')
  }
  const moveTo = (names: string[], type: string) => {
    const t = type.trim()
    if (!t) return
    setBusy(true)
    c.moveCreds(names, t).then(
      l => {
        setCreds(l)
        setBusy(false)
        setSel(null)
        setOpen(o => new Set(o).add(t))
        closeMenu()
        c.showToast(`${names.length} grup dipindah ke ${t}`)
      },
      e => {
        setBusy(false)
        setMenuErr(errText(e))
      },
    )
  }
  const creating = isSet === false
  const remove = (names: string[]) => {
    if (creating && pw !== pw2) return setMenuErr('Konfirmasi password tidak sama')
    setBusy(true)
    setMenuErr('')
    ;(creating ? c.setCredLock(pw) : Promise.resolve(null)).then(() => c.deleteCreds(names, pw)).then(
      l => {
        setCreds(l)
        setRevealed(null)
        setBusy(false)
        setSel(null)
        closeMenu()
        c.showToast(`${names.length} grup dihapus`)
        if (params.g && names.includes(params.g)) router.replace('/cred?new=1')
      },
      e => {
        setBusy(false)
        setMenuErr(errText(e))
      },
    )
  }
  const addFolder = () => {
    const name = cleanType(folderName)
    if (!name) return
    if ([...byType.keys()].some(t => t.toLowerCase() === name.toLowerCase())) return setMenuErr(`Folder ${name} sudah ada`)
    addExtraType(name)
    setExtra(extraTypes())
    setOpen(o => new Set(o).add(name))
    setAdding(false)
    setFolderName('')
    setMenuErr('')
    openCred(`/cred?new=1&type=${encodeURIComponent(name)}`)
  }
  const tapGroup = (name: string) => {
    if (!sel) return openCred(`/cred?g=${encodeURIComponent(name)}`)
    setSel(s0 => {
      const n = new Set(s0)
      if (n.has(name)) n.delete(name)
      else n.add(name)
      return n
    })
  }

  return (
    <View style={{ flex: 1 }}>
      {sel ? (
        <View style={s.selBar}>
          <Text style={s.selText}>{sel.size} dipilih</Text>
          <View style={{ flex: 1 }} />
          <Pressable style={s.mini} disabled={!sel.size} onPress={() => setMenu({ groups: [...sel], title: `${sel.size} grup`, step: 'move' })}><Text style={[s.miniText, !sel.size && s.off]}>Pindah</Text></Pressable>
          <Pressable style={s.mini} disabled={!sel.size} onPress={() => setMenu({ groups: [...sel], title: `${sel.size} grup`, step: 'delete' })}><Text style={[s.miniText, { color: C.err }, !sel.size && s.off]}>Hapus</Text></Pressable>
          <Pressable style={s.mini} onPress={() => setSel(null)}><Text style={s.miniText}>Batal</Text></Pressable>
        </View>
      ) : (
        <View style={s.newRow}>
          <Pressable style={s.newBtn} onPress={() => openCred('/cred?new=1')}>
            <Icon name="plus" size={18} color={C.bg} />
            <Text style={s.newText}>Cred baru</Text>
          </Pressable>
          <Pressable style={s.newFolder} onPress={() => { setMenuErr(''); setAdding(true) }}>
            <Icon name="folder" size={16} color={C.text} />
            <Text style={s.newFolderText}>Folder baru</Text>
          </Pressable>
          <Pressable style={s.newFolder} onPress={() => setImporting(true)} accessibilityLabel="Impor JSON">
            <Icon name="upload" size={17} color={C.text} />
          </Pressable>
        </View>
      )}
      <View style={s.search}>
        <Icon name="search" size={16} color={C.dim} />
        <TextInput style={s.searchInput} value={query} onChangeText={setQuery} placeholder="Cari grup atau kunci" placeholderTextColor={C.faint} autoCapitalize="none" autoCorrect={false} />
        {query ? <Pressable hitSlop={8} onPress={() => setQuery('')}><Icon name="close" size={15} color={C.dim} /></Pressable> : null}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 16 }}>
        <Item icon="list" label="Semua kredensial" onPress={() => openCred('/cred?all=1')} />
        <Item icon="shield" label="TOTP" count={totpCount} onPress={() => openCred('/cred?totp=1')} />
        <Item icon="settings" label="Pengaturan sinkron" onPress={() => openCred('/cred?settings=1')} />
        <View style={s.sep} />
        {err ? <Text style={[s.note, { color: C.err }]}>{err}</Text> : null}
        {!list && !err ? <Text style={s.note}>Memuat…</Text> : null}
        {types.map(t => {
          const gs = byType.get(t)!.filter(match)
          return (
            <View key={t}>
              <Pressable
                style={({ pressed }) => [s.folder, pressed && s.pressed]}
                onPress={() => toggle(t)}
                onLongPress={() => {
                  if (gs.length) setMenu({ groups: gs.map(g => g.name), title: `Folder ${t}`, step: 'delete' })
                  else if (!byType.get(t)!.length && extra.some(x => x.toLowerCase() === t.toLowerCase())) setMenu({ groups: [], title: t, step: 'empty' })
                }}
              >
                <Icon name={isOpen(t) ? 'chevronDown' : 'chevronRight'} size={15} color={C.faint} />
                <Icon name="folder" size={17} color={C.dim} />
                <Text style={s.folderName} numberOfLines={1}>{t}</Text>
                <Text style={s.count}>{gs.length}</Text>
              </Pressable>
              {isOpen(t) ? gs.map(g => {
                const on = sel ? sel.has(g.name) : onCred && params.g === g.name
                return (
                  <Pressable
                    key={g.name}
                    style={({ pressed }) => [s.group, (pressed || on) && s.pressed]}
                    onPress={() => tapGroup(g.name)}
                    onLongPress={() => !sel && setMenu({ groups: [g.name], title: g.name, step: 'menu' })}
                  >
                    {sel ? <View style={[s.box, on && s.boxOn]}>{on ? <Icon name="check" size={13} color={C.bg} strokeWidth={3} /> : null}</View> : <Icon name="key" size={16} color={on ? C.accent : C.faint} />}
                    <Text style={s.groupName} numberOfLines={1}>{g.name}</Text>
                    <Text style={s.count}>{g.fields.length}</Text>
                  </Pressable>
                )
              }) : null}
            </View>
          )
        })}
      </ScrollView>

      <Sheet
        visible={!!menu}
        onClose={closeMenu}
        title={menu?.step === 'move' ? `Pindahkan ${menu.title}` : menu?.step === 'empty' ? `Hapus folder ${menu.title}?` : menu?.step === 'delete' ? `Hapus ${menu.title}?` : menu?.title}
        onBack={menu && menu.step !== 'menu' && menu.groups.length === 1 && !sel ? () => { setMenu({ ...menu, step: 'menu' }); setMenuErr('') } : undefined}
      >
        {menu?.step === 'menu' ? (
          <Group>
            <Row first title="Buka" onPress={() => { const g = menu.groups[0]; closeMenu(); openCred(`/cred?g=${encodeURIComponent(g)}`) }} />
            <Row title="Pindah ke jenis lain" onPress={() => setMenu({ ...menu, step: 'move' })} />
            <Row title="Pilih banyak" onPress={() => { setSel(new Set(menu.groups)); closeMenu() }} />
            <Row last title="Hapus" onPress={() => setMenu({ ...menu, step: 'delete' })} />
          </Group>
        ) : menu?.step === 'move' ? (
          <>
            <SectionLabel>Jenis tujuan</SectionLabel>
            <Group>
              {allTypes.map((t, i) => <Row key={t} first={i === 0} last={i === allTypes.length - 1} title={t} onPress={() => moveTo(menu.groups, t)} />)}
            </Group>
            <SectionLabel>Atau jenis baru</SectionLabel>
            <TextInput style={s.input} value={newType} onChangeText={setNewType} placeholder="Nama jenis" placeholderTextColor={C.faint} autoCorrect={false} maxLength={24} onSubmitEditing={() => moveTo(menu.groups, newType)} />
            <Pressable style={[s.btn, (!newType.trim() || busy) && s.off]} disabled={!newType.trim() || busy} onPress={() => moveTo(menu.groups, newType)}><Text style={s.btnText}>Pindahkan</Text></Pressable>
            {menuErr ? <Text style={s.err}>{menuErr}</Text> : null}
          </>
        ) : menu?.step === 'empty' ? (
          <Group>
            <Row first title="Hapus folder kosong" onPress={() => { removeExtraType(menu.title); setExtra(extraTypes()); closeMenu() }} />
            <Row last title="Batal" onPress={closeMenu} />
          </Group>
        ) : menu ? (
          <>
            <Text style={s.warn}>{menu.groups.length > 1 ? `${menu.groups.length} grup (${menu.groups.slice(0, 6).join(', ')}${menu.groups.length > 6 ? ', …' : ''})` : `Grup ${menu.groups[0]}`} dihapus dari Bima beserta nilainya. {isSet === null ? 'Memeriksa…' : creating ? 'Buat password halaman Cred dulu. Password ini yang diminta untuk hapus dan Tampilkan, dan tidak bisa dibaca agen.' : 'Masukkan password halaman Cred.'}</Text>
            <TextInput style={s.input} value={pw} onChangeText={setPw} secureTextEntry autoFocus placeholder={creating ? 'Password baru (minimal 6 karakter)' : 'Password halaman Cred'} placeholderTextColor={C.faint} onSubmitEditing={() => !creating && isSet && pw && remove(menu.groups)} />
            {creating ? <TextInput style={s.input} value={pw2} onChangeText={setPw2} secureTextEntry placeholder="Ulangi password" placeholderTextColor={C.faint} /> : null}
            <Pressable style={[s.btn, { backgroundColor: C.err }, (!pw || busy || isSet === null) && s.off]} disabled={!pw || busy || isSet === null} onPress={() => remove(menu.groups)}><Text style={s.btnText}>{busy ? 'Menghapus…' : 'Hapus'}</Text></Pressable>
            {menuErr ? <Text style={s.err}>{menuErr}</Text> : null}
          </>
        ) : null}
      </Sheet>

      <CredImport
        visible={importing}
        folders={[...byType.keys(), TOTP_TYPE]}
        onClose={() => setImporting(false)}
        onDone={t => {
          setImporting(false)
          setOpen(o => new Set(o).add(t))
          if (t === TOTP_TYPE) openCred('/cred?totp=1')
        }}
      />

      <Sheet visible={adding} onClose={() => { setAdding(false); setMenuErr('') }} title="Folder baru">
        <TextInput style={s.input} value={folderName} onChangeText={setFolderName} autoFocus maxLength={24} autoCorrect={false} placeholder="Nama folder, misalnya Odoo" placeholderTextColor={C.faint} onSubmitEditing={addFolder} />
        {menuErr ? <Text style={[s.err, { marginTop: 0, marginBottom: 10 }]}>{menuErr}</Text> : null}
        <Pressable style={[s.btn, !cleanType(folderName) && s.off]} disabled={!cleanType(folderName)} onPress={addFolder}><Text style={s.btnText}>Tambah</Text></Pressable>
      </Sheet>
    </View>
  )
}

function Item({ icon, label, count, onPress }: { icon: string; label: string; count?: number; onPress: () => void }) {
  return (
    <Pressable style={({ pressed }) => [s.folder, pressed && s.pressed]} onPress={onPress}>
      <Icon name={icon} size={18} color={C.accent} />
      <Text style={s.folderName}>{label}</Text>
      {count !== undefined ? <Text style={s.count}>{count}</Text> : null}
    </Pressable>
  )
}

const s = StyleSheet.create({
  newRow: { flexDirection: 'row', gap: 8, marginHorizontal: 12, marginBottom: 10 },
  newFolder: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.panel2, borderRadius: 12, paddingHorizontal: 12 },
  newFolderText: { color: C.text, fontSize: 14, fontWeight: '600' },
  newBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: C.accent, borderRadius: 12, paddingVertical: 11 },
  newText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  selBar: { flexDirection: 'row', alignItems: 'center', gap: 4, marginHorizontal: 12, marginBottom: 10, paddingLeft: 12, borderRadius: 12, backgroundColor: C.panel2, minHeight: 44 },
  selText: { color: C.text, fontWeight: '700' },
  mini: { paddingHorizontal: 10, paddingVertical: 10 },
  miniText: { color: C.accent, fontWeight: '700' },
  off: { opacity: 0.4 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginBottom: 6, backgroundColor: C.bg, borderRadius: 10, paddingHorizontal: 10 },
  searchInput: { flex: 1, color: C.text, fontSize: 14, paddingVertical: 8 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: C.border, marginVertical: 6, marginHorizontal: 12 },
  note: { color: C.dim, fontSize: 13, paddingHorizontal: 16, paddingVertical: 8, lineHeight: 19 },
  folder: { flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: 8, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 10 },
  folderName: { flex: 1, color: C.text, fontSize: 15 },
  count: { color: C.faint, fontSize: 12 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 8, paddingLeft: 38, paddingRight: 10, paddingVertical: 9, borderRadius: 10 },
  groupName: { flex: 1, color: C.text, fontSize: 14 },
  pressed: { backgroundColor: C.panel2 },
  box: { width: 18, height: 18, borderRadius: 5, borderWidth: 1.5, borderColor: C.dim, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: C.accent, borderColor: C.accent },
  input: { backgroundColor: C.card, color: C.text, fontSize: 16, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12 },
  btn: { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  btnText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  warn: { color: C.dim, fontSize: 15, lineHeight: 21, marginBottom: 14, marginHorizontal: 4 },
  err: { color: C.err, fontSize: 14, marginTop: 10, marginHorizontal: 4 },
})
