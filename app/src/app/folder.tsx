import * as Clipboard from 'expo-clipboard'
import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { FolderShortcut, TreeEntry, TreeListing } from '../../../shared/protocol'
import { FileSheet } from '../components/FileViewer'
import { errText } from '../components/FolderPanel'
import GitMark from '../components/GitMark'
import Icon from '../components/Icon'
import Sheet, { Group, Row, SectionLabel } from '../components/Sheet'
import TerminalSheet from '../components/TerminalSheet'
import { useClient } from '../lib/client'
import { drawer } from '../lib/drawer'
import { shortPath } from '../lib/format'
import { type Sort, type View as ViewMode, histGo, histLen, openCode, openFolder, pushHist, sessionHere, setSide, useHistPos, useSide } from '../lib/side'
import { searchNote, useFolderSearch } from '../lib/useFolderSearch'
import { C } from '../lib/theme'

// Penjelajah berkas (Drive) di HP, pasangan FolderView versi web: header dengan riwayat, breadcrumb, pencarian, dan menu
// penampilan; di bawahnya isi satu folder atau hasil pencarian. Folder yang dibuka ada di ?path=; satu folder dimuat per permintaan.

const SORT_LABEL: Record<Sort, string> = { name: 'Nama', mtime: 'Terakhir diubah', size: 'Ukuran' }
const fmtSize = (n?: number) => (n === undefined ? '' : n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const fmtTime = (n?: number) => (n ? new Date(n).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
const inside = (path: string, root: string) => path === root || path.startsWith(root.endsWith('/') ? root : `${root}/`)
const join = (dir: string, name: string) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`)

// potongan breadcrumb: dari pintasan yang memuat folder ini (atau dari akar), tiap potongan membuka folder di atasnya
function crumbs(path: string, shortcuts: FolderShortcut[]): { label: string; path: string }[] {
  const root = shortcuts.filter(s => inside(path, s.path)).sort((a, b) => b.path.length - a.path.length)[0]
  const base = root ? root.path.replace(/\/+$/, '') : ''
  const out = [{ label: root ? root.label : '/', path: root ? root.path : '/' }]
  let at = base
  for (const part of path.slice(base.length).split('/').filter(Boolean)) {
    at = `${at}/${part}`
    out.push({ label: part, path: at })
  }
  return out
}

// urutan tampilan dipilih di menu penampilan; folder selalu di depan
function sortEntries(list: TreeEntry[], sort: Sort): TreeEntry[] {
  const byName = (a: TreeEntry, b: TreeEntry) => a.name.localeCompare(b.name, 'id', { numeric: true, sensitivity: 'base' })
  return [...list].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1
    if (sort === 'mtime') return (b.mtime ?? 0) - (a.mtime ?? 0) || byName(a, b)
    if (sort === 'size') return (b.size ?? 0) - (a.size ?? 0) || byName(a, b)
    return byName(a, b)
  })
}

type Menu = { path: string; dir: boolean }

export default function FolderScreen() {
  const c = useClient()
  const insets = useSafeAreaInsets()
  const cardW = Math.floor((useWindowDimensions().width - 20 - 16) / 3) // 3 kolom, padding 10 kiri-kanan, jarak 8
  const { path } = useLocalSearchParams<{ path?: string }>()
  const prefs = useSide()
  const pos = useHistPos()
  const [tick, setTick] = useState(0)
  const [shortcuts, setShortcuts] = useState<FolderShortcut[]>([])
  const [res, setRes] = useState<{ path: string; data?: TreeListing; err?: string }>()
  const [preview, setPreview] = useState<string | null>(null)
  const [viewMenu, setViewMenu] = useState(false)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [term, setTerm] = useState<string | null>(null)
  const [typing, setTyping] = useState<string | null>(null) // path absolut yang sedang diketik di bilah lokasi
  // dimuat ulang karena tombol muat ulang (bukan karena baru dibuka): status git dibaca ulang
  const seen = useRef(tick)

  // folder yang dibuka langsung (dari sidebar atau saat aplikasi dibuka ulang) juga masuk riwayat mundur/maju
  useEffect(() => {
    if (path) pushHist(path)
    setTyping(null) // eslint-disable-line react-hooks/set-state-in-effect
  }, [path])

  // tombol back Android: mundur di riwayat folder, lalu membuka sidebar (tidak keluar aplikasi)
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!histGo(-1)) drawer.open()
        return true
      })
      return () => sub.remove()
    }, []),
  )

  useEffect(() => {
    c.folders().then(setShortcuts, () => undefined)
  }, [c, tick])

  useEffect(() => {
    if (!path) return
    let dead = false
    const fresh = seen.current !== tick
    seen.current = tick
    c.tree(path, prefs.all, fresh).then(
      data => !dead && setRes({ path, data }),
      e => !dead && setRes({ path, err: errText(e) }),
    )
    return () => {
      dead = true
    }
  }, [c, path, prefs.all, tick])

  const search = useFolderSearch(path, prefs.all, tick)
  const copy = (p: string, msg = 'Path disalin') => {
    void Clipboard.setStringAsync(p)
    c.showToast(msg)
  }
  // server menilai path-nya dulu (~ dan symlink diselesaikan); yang salah tetap bisa diperbaiki
  const goTo = (raw: string) => {
    const p = raw.trim()
    if (!p || p === path) return setTyping(null)
    c.tree(p, prefs.all).then(
      d => {
        setTyping(null)
        openFolder(d.path)
      },
      e => c.showToast(errText(e)),
    )
  }
  const pin = (p: string) => c.addFolder(p).then(l => { setShortcuts(l); c.showToast('Disematkan sebagai pintasan') }, e => c.showToast(errText(e)))

  const parts = path ? crumbs(path, shortcuts) : []
  // isi lama tetap tampil saat dimuat ulang di folder yang sama; pindah folder menampilkan "Memuat"
  const cur = res && res.path === path ? res : undefined
  const d = cur?.data
  const entries = d ? sortEntries(d.entries, prefs.sort) : []
  const inSearch = search.active
  const open = (e: TreeEntry) => {
    const p = join(path!, e.name)
    if (e.dir) openFolder(p)
    else setPreview(p)
  }

  const notes = (
    <>
      {!path ? <Text style={s.note}>Pilih pintasan folder di sidebar untuk melihat isinya.</Text> : null}
      {path && !cur && !inSearch ? <View style={s.noteRow}><ActivityIndicator size="small" color={C.dim} /><Text style={s.note}>Memuat…</Text></View> : null}
      {cur?.err && !inSearch ? <Text style={[s.note, { color: C.err }]}>{cur.err}</Text> : null}
      {inSearch && search.err ? <Text style={[s.note, { color: C.err }]}>{search.err}</Text> : null}
      {search.searching ? <View style={s.noteRow}><ActivityIndicator size="small" color={C.dim} /><Text style={s.note}>Mencari…</Text></View> : null}
      {search.found ? <Text style={s.note}>{searchNote(search.found)}</Text> : null}
    </>
  )
  const footer = d && !inSearch ? (
    <>
      {!d.entries.length && !d.hidden ? <Text style={s.note}>Folder kosong</Text> : null}
      {d.hidden ? <Pressable onPress={() => setSide({ all: true })}><Text style={[s.note, { color: C.link }]}>{d.hidden} item disembunyikan, tampilkan</Text></Pressable> : null}
      {d.truncated ? <Text style={s.note}>{d.truncated} item lagi tidak ditampilkan</Text> : null}
    </>
  ) : undefined

  const refresh = <RefreshControl refreshing={false} onRefresh={() => setTick(t => t + 1)} tintColor={C.accent} colors={[C.accent]} />

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[s.header, { paddingTop: insets.top + 6 }]}>
        <Pressable onPress={() => drawer.open()} hitSlop={10} style={s.hbtn} accessibilityLabel="Buka sidebar"><Icon name="menu" size={24} /></Pressable>
        <Pressable onPress={() => histGo(-1)} disabled={pos <= 0} hitSlop={6} style={[s.hbtn, pos <= 0 && s.off]} accessibilityLabel="Mundur"><Icon name="back" size={21} /></Pressable>
        <Pressable onPress={() => histGo(1)} disabled={pos >= histLen() - 1} hitSlop={6} style={[s.hbtn, pos >= histLen() - 1 && s.off]} accessibilityLabel="Maju"><Icon name="forward" size={21} /></Pressable>
        {search.open ? (
          <View style={s.search}>
            <TextInput
              style={s.searchInput}
              autoFocus
              value={search.q}
              onChangeText={search.setQ}
              placeholder="Cari berkas atau folder"
              placeholderTextColor={C.faint}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
            {search.searching ? <ActivityIndicator size="small" color={C.dim} /> : search.q ? <Pressable hitSlop={8} onPress={() => search.setQ('')} accessibilityLabel="Bersihkan pencarian"><Icon name="close" size={16} color={C.dim} /></Pressable> : null}
          </View>
        ) : typing !== null ? (
          <View style={s.search}>
            <TextInput
              style={s.searchInput}
              autoFocus
              selectTextOnFocus
              value={typing}
              onChangeText={setTyping}
              onSubmitEditing={() => goTo(typing)}
              submitBehavior="submit"
              placeholder="/Data_A/project/... atau ~/..."
              placeholderTextColor={C.faint}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              accessibilityLabel="Path absolut folder"
            />
            <Pressable hitSlop={8} onPress={() => setTyping(null)} accessibilityLabel="Batal mengetik path"><Icon name="close" size={16} color={C.dim} /></Pressable>
          </View>
        ) : (
          // ketuk ikon rumah, folder yang sedang dibuka, atau ruang kosong di bilah untuk melihat dan mengetik path absolut
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={s.crumbs} keyboardShouldPersistTaps="handled">
            <Pressable hitSlop={6} onPress={() => setTyping(path ?? '')} accessibilityLabel="Ketik path folder"><Icon name="home" size={17} color={C.dim} /></Pressable>
            {parts.length ? parts.map((p, i) => (
              <Fragment key={p.path}>
                {i ? <Text style={s.sep}>/</Text> : null}
                {i === parts.length - 1
                  ? <Pressable hitSlop={6} onPress={() => setTyping(path ?? '')}><Text style={s.crumbCur} numberOfLines={1}>{p.label}</Text></Pressable>
                  : <Pressable hitSlop={6} onPress={() => openFolder(p.path)}><Text style={s.crumb} numberOfLines={1}>{p.label}</Text></Pressable>}
              </Fragment>
            )) : <Text style={s.crumbCur}>Folder</Text>}
            <Pressable style={s.crumbRest} onPress={() => setTyping(path ?? '')} />
          </ScrollView>
        )}
        <Pressable onPress={() => { setTyping(null); if (search.open) search.close(); else search.show() }} hitSlop={6} style={s.hbtn} accessibilityLabel="Cari berkas di folder ini">
          <Icon name={search.open ? 'close' : 'search'} size={21} color={search.open ? C.accent : C.text} />
        </Pressable>
        <Pressable onPress={() => setViewMenu(true)} hitSlop={6} style={s.hbtn} accessibilityLabel="Lainnya"><Icon name="dots" size={21} /></Pressable>
      </View>

      {inSearch ? (
        <FlatList
          key="search"
          data={search.found?.entries ?? []}
          keyExtractor={e => e.path}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={notes}
          contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
          renderItem={({ item: e }) => (
            <Pressable style={({ pressed }) => [s.row, pressed && s.pressed]} onPress={() => (e.dir ? openFolder(e.path) : setPreview(e.path))} onLongPress={() => setMenu({ path: e.path, dir: !!e.dir })}>
              <Icon name={e.dir ? 'folder' : 'file'} size={20} color={e.dir ? C.accent : C.dim} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.name} numberOfLines={1}>{e.name}</Text>
                <Text style={s.sub} numberOfLines={1}>{shortPath(e.path.slice(0, e.path.length - e.name.length - 1))}</Text>
              </View>
              <Pressable hitSlop={10} onPress={() => setMenu({ path: e.path, dir: !!e.dir })} accessibilityLabel="Lainnya"><Icon name="dots" size={18} color={C.dim} /></Pressable>
            </Pressable>
          )}
        />
      ) : prefs.view === 'grid' ? (
        <FlatList
          key="grid"
          data={entries}
          numColumns={3}
          keyExtractor={e => e.name}
          refreshControl={refresh}
          ListHeaderComponent={notes}
          ListFooterComponent={footer}
          columnWrapperStyle={{ gap: 8, paddingHorizontal: 10 }}
          contentContainerStyle={{ gap: 8, paddingTop: 8, paddingBottom: insets.bottom + 20 }}
          renderItem={({ item: e }) => (
            <Pressable style={({ pressed }) => [s.card, { width: cardW }, pressed && s.pressed, e.hidden && s.dim]} onPress={() => open(e)} onLongPress={() => setMenu({ path: join(path!, e.name), dir: e.dir })}>
              <Icon name={e.dir ? 'folder' : 'file'} size={34} color={e.dir ? C.accent : C.dim} strokeWidth={1.4} />
              <Text style={s.cardName} numberOfLines={2}>{e.name}</Text>
              <Text style={s.sub} numberOfLines={1}>{e.dir ? (e.count !== undefined ? `${e.count} item` : '') : fmtSize(e.size)}</Text>
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          key="list"
          data={entries}
          keyExtractor={e => e.name}
          refreshControl={refresh}
          ListHeaderComponent={notes}
          ListFooterComponent={footer}
          contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
          renderItem={({ item: e }) => (
            <Pressable style={({ pressed }) => [s.row, pressed && s.pressed, e.hidden && s.dim]} onPress={() => open(e)} onLongPress={() => setMenu({ path: join(path!, e.name), dir: e.dir })}>
              <Icon name={e.dir ? 'folder' : 'file'} size={20} color={e.dir ? C.accent : C.dim} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.name} numberOfLines={1}>{e.name}{e.link ? ' ↗' : ''}</Text>
                <Text style={s.sub} numberOfLines={1}>
                  {[e.dir ? (e.count !== undefined ? `${e.count} item` : '') : fmtSize(e.size), fmtTime(e.mtime)].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <GitMark code={e.git} />
              <Pressable hitSlop={10} onPress={() => setMenu({ path: join(path!, e.name), dir: e.dir })} accessibilityLabel="Lainnya"><Icon name="dots" size={18} color={C.dim} /></Pressable>
            </Pressable>
          )}
        />
      )}

      <Sheet visible={viewMenu} onClose={() => setViewMenu(false)} title={parts[parts.length - 1]?.label ?? 'Folder'}>
        {path ? (
          <Group>
            <Row first title="Buka sesi di sini" subtitle={shortPath(path)} onPress={() => { setViewMenu(false); sessionHere(path) }} />
            <Row title="Buka sebagai kode" onPress={() => { setViewMenu(false); openCode(path) }} />
            {c.terminalEnabled ? <Row title="Buka terminal di sini" onPress={() => { setViewMenu(false); setTerm(path) }} /> : null}
            <Row title="Sematkan sebagai pintasan" onPress={() => { setViewMenu(false); void pin(path) }} />
            <Row title="Salin path folder" onPress={() => { setViewMenu(false); copy(path, 'Path folder disalin') }} />
            <Row last title="Muat ulang" onPress={() => { setViewMenu(false); setTick(t => t + 1) }} />
          </Group>
        ) : null}
        <SectionLabel>Penampilan</SectionLabel>
        <Group>
          <Row first last title={prefs.all ? 'Sembunyikan berkas tersembunyi' : 'Tampilkan semua'} subtitle="node_modules, .git, dan yang ada di .gitignore" onPress={() => { setSide({ all: !prefs.all }); setViewMenu(false) }} />
        </Group>
        <Group>
          {(['name', 'mtime', 'size'] as Sort[]).map((k, i) => (
            <Row key={k} first={i === 0} last={i === 2} title={`Urutkan: ${SORT_LABEL[k]}`} selected={prefs.sort === k} onPress={() => { setSide({ sort: k }); setViewMenu(false) }} />
          ))}
        </Group>
        <Group>
          {(['list', 'grid'] as ViewMode[]).map((v, i) => (
            <Row key={v} first={i === 0} last={i === 1} title={`Tampilan ${v === 'list' ? 'daftar' : 'kotak'}`} selected={prefs.view === v} onPress={() => { setSide({ view: v }); setViewMenu(false) }} />
          ))}
        </Group>
      </Sheet>

      <Sheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.path.split('/').pop() ?? ''}>
        {menu ? (
          <Group>
            {menu.dir ? (
              <>
                <Row first title="Buka" subtitle={shortPath(menu.path)} onPress={() => { setMenu(null); openFolder(menu.path) }} />
                <Row title="Buka sebagai kode" onPress={() => { setMenu(null); openCode(menu.path) }} />
                <Row title="Buka sesi di sini" onPress={() => { setMenu(null); sessionHere(menu.path) }} />
                {c.terminalEnabled ? <Row title="Buka terminal di sini" onPress={() => { setMenu(null); setTerm(menu.path) }} /> : null}
                <Row title="Sematkan sebagai pintasan" onPress={() => { setMenu(null); void pin(menu.path) }} />
              </>
            ) : (
              <Row first title="Buka" subtitle={shortPath(menu.path)} onPress={() => { setMenu(null); setPreview(menu.path) }} />
            )}
            <Row last title="Salin path" onPress={() => { setMenu(null); copy(menu.path) }} />
          </Group>
        ) : null}
      </Sheet>

      {preview ? <FileSheet path={preview} onClose={() => setPreview(null)} /> : null}
      {term ? <TerminalSheet cwd={term} onClose={() => setTerm(null)} /> : null}
    </View>
  )
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: C.bg, paddingHorizontal: 8, paddingBottom: 8, borderBottomColor: C.border, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { padding: 7 },
  off: { opacity: 0.35 },
  crumbs: { flexGrow: 1, alignItems: 'center', gap: 6, paddingHorizontal: 6 },
  crumbRest: { flex: 1, minWidth: 12, alignSelf: 'stretch' },
  crumb: { color: C.dim, fontSize: 14, maxWidth: 180 },
  crumbCur: { color: C.text, fontSize: 14, fontWeight: '700', maxWidth: 220 },
  sep: { color: C.faint, fontSize: 14 },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.panel2, borderRadius: 10, paddingHorizontal: 10, marginHorizontal: 4 },
  searchInput: { flex: 1, color: C.text, fontSize: 15, paddingVertical: 7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11, borderBottomColor: C.border, borderBottomWidth: StyleSheet.hairlineWidth },
  pressed: { backgroundColor: C.panel2 },
  dim: { opacity: 0.5 },
  name: { color: C.text, fontSize: 15 },
  sub: { color: C.faint, fontSize: 12, marginTop: 2 },
  card: { alignItems: 'center', gap: 6, paddingVertical: 14, paddingHorizontal: 6, borderRadius: 14, backgroundColor: C.panel },
  cardName: { color: C.text, fontSize: 13, textAlign: 'center' },
  note: { color: C.dim, fontSize: 13, paddingHorizontal: 16, paddingVertical: 10 },
  noteRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16 },
})
