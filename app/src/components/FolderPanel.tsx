import * as Clipboard from 'expo-clipboard'
import { useGlobalSearchParams, usePathname } from 'expo-router'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import type { FolderShortcut } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { shortPath } from '../lib/format'
import { openCode, openFolder, sessionHere } from '../lib/side'
import { C } from '../lib/theme'
import Icon from './Icon'
import Sheet, { Group, Row as SheetRow } from './Sheet'
import TerminalSheet from './TerminalSheet'

// Mode Folder di sidebar HP, pasangan FolderPanel versi web: hanya daftar pintasan folder (tersimpan di Bima, sama dengan web).
// Ketuk pintasan membuka isinya di layar Drive (app/folder.tsx).

export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function FolderPanel() {
  const c = useClient()
  const [list, setList] = useState<FolderShortcut[] | null>(null)
  const [err, setErr] = useState('')
  const [missing, setMissing] = useState(false) // server lama tanpa /api/folders (belum di-restart)
  const [tick, setTick] = useState(0)
  const [loading, setLoading] = useState(false)
  const [menu, setMenu] = useState<{ s: FolderShortcut; i: number } | null>(null)
  const [adding, setAdding] = useState(false)
  const [addPath, setAddPath] = useState('')
  const [addLabel, setAddLabel] = useState('')
  const [addErr, setAddErr] = useState('')
  const [dirs, setDirs] = useState<string[]>([])
  const [renaming, setRenaming] = useState<FolderShortcut | null>(null)
  const [draft, setDraft] = useState('')
  const [term, setTerm] = useState<string | null>(null) // folder awal terminal yang terbuka

  // pintasan yang sedang dibuka di Drive: yang paling dalam di antara yang memuat folder itu
  const onFolder = usePathname() === '/folder'
  const here = useGlobalSearchParams<{ path?: string }>().path
  const active = !onFolder || !here ? undefined : (list ?? []).filter(x => here === x.path || here.startsWith(x.path.endsWith('/') ? x.path : `${x.path}/`)).sort((a, b) => b.path.length - a.path.length)[0]?.id

  useEffect(() => {
    let dead = false
    c.folders().then(
      l => {
        if (dead) return
        setList(l)
        setErr('')
        setLoading(false)
      },
      e => {
        if (dead) return
        setLoading(false)
        if ((e as { status?: number }).status === 404) setMissing(true)
        else setErr(errText(e))
      },
    )
    return () => {
      dead = true
    }
  }, [c, tick])

  const fail = (e: unknown) => c.showToast(errText(e))
  const refresh = () => {
    setLoading(true)
    setTick(t => t + 1)
  }
  const submitAdd = () => {
    if (!addPath.trim()) return
    setAddErr('')
    c.addFolder(addPath.trim(), addLabel.trim() || undefined).then(
      l => {
        setList(l)
        setAdding(false)
        setAddPath('')
        setAddLabel('')
      },
      e => setAddErr(errText(e)),
    )
  }
  const move = (id: string, by: number) => {
    const ids = (list ?? []).map(x => x.id)
    const i = ids.indexOf(id)
    const j = i + by
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    setList(ids.flatMap(x => list?.find(y => y.id === x) ?? []))
    c.orderFolders(ids).then(setList, fail)
  }

  if (missing) {
    return (
      <Text style={[s.noteText, { padding: 16, lineHeight: 20 }]}>
        Server Bima belum mengenal mode Folder. Jalankan systemctl --user restart itsvibes di Bima, lalu tarik ke bawah untuk memuat ulang.
      </Text>
    )
  }
  return (
    <View style={{ flex: 1 }}>
      <View style={s.bar}>
        <Pressable style={s.addBtn} onPress={() => {
          setAddErr('')
          setAdding(true)
          c.cwds().then(setDirs, () => undefined)
        }}>
          <Icon name="plus" size={16} color={C.text} strokeWidth={2.2} />
          <Text style={s.addText}>Tambah folder</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable hitSlop={10} onPress={refresh} accessibilityLabel="Muat ulang pintasan">
          <Icon name="refresh" size={20} color={C.dim} />
        </Pressable>
      </View>
      <ScrollView
        style={{ flex: 1 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={C.accent} colors={[C.accent]} />}
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        {err ? <Text style={[s.noteText, { color: C.err, padding: 14 }]}>{err}</Text> : null}
        {!list && !err ? <ActivityIndicator style={{ margin: 20 }} color={C.accent} /> : null}
        {list && !list.length ? <Text style={[s.noteText, { padding: 14 }]}>Belum ada pintasan. Tambahkan folder proyek lewat tombol Tambah folder.</Text> : null}
        {list?.map((x, i) => (
          <Pressable
            key={x.id}
            style={({ pressed }) => [s.row, active === x.id && s.rowActive, pressed && { backgroundColor: C.panel2 }]}
            onPress={() => (x.code ? openCode(x.path) : openFolder(x.path))}
            onLongPress={() => setMenu({ s: x, i })}
          >
            <Icon name={x.code ? 'code' : 'folder'} size={18} color={C.accent} />
            <View style={{ flex: 1 }}>
              <Text style={s.label} numberOfLines={1}>{x.label}</Text>
              <Text style={s.sub} numberOfLines={1}>{shortPath(x.path)}</Text>
            </View>
            <Pressable hitSlop={10} onPress={() => setMenu({ s: x, i })} accessibilityLabel="Lainnya">
              <Icon name="dots" size={18} color={C.dim} />
            </Pressable>
          </Pressable>
        ))}
      </ScrollView>

      <Sheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.s.label ?? ''}>
        {menu ? (
          <>
            <Group>
              <SheetRow first title="Buka sesi di sini" subtitle={shortPath(menu.s.path)} onPress={() => { setMenu(null); sessionHere(menu.s.path) }} />
              {c.terminalEnabled ? <SheetRow title="Buka terminal di sini" onPress={() => { setTerm(menu.s.path); setMenu(null) }} /> : null}
              <SheetRow title="Ubah nama" onPress={() => { setDraft(menu.s.label); setRenaming(menu.s); setMenu(null) }} />
              <SheetRow
                title={menu.s.code ? 'Ubah ke format folder' : 'Ubah ke format kode'}
                subtitle={menu.s.code ? 'Dibuka sebagai isi folder biasa' : 'Dibuka dengan pohon berkas dan editor'}
                onPress={() => { const x = menu.s; setMenu(null); c.formatFolder(x.id, !x.code).then(setList, fail) }}
              />
              {menu.i > 0 ? <SheetRow title="Pindah ke atas" onPress={() => { move(menu.s.id, -1); setMenu(null) }} /> : null}
              {menu.i < (list?.length ?? 0) - 1 ? <SheetRow title="Pindah ke bawah" onPress={() => { move(menu.s.id, 1); setMenu(null) }} /> : null}
              <SheetRow last title="Salin path" onPress={() => { void Clipboard.setStringAsync(menu.s.path); c.showToast('Path disalin'); setMenu(null) }} />
            </Group>
            <Group>
              <SheetRow
                first
                last
                title={<Text style={{ color: C.err, fontSize: 17 }}>Hapus pintasan</Text>}
                subtitle="Hanya dari daftar ini, folder di Bima tidak tersentuh"
                onPress={() => {
                  const id = menu.s.id
                  setMenu(null)
                  c.removeFolder(id).then(l => { setList(l); c.showToast('Pintasan dihapus') }, fail)
                }}
              />
            </Group>
          </>
        ) : null}
      </Sheet>

      <Sheet visible={adding} onClose={() => setAdding(false)} title="Tambah folder">
        <TextInput style={s.input} placeholder="/Data_A/project/... atau ~/..." placeholderTextColor={C.faint} value={addPath} onChangeText={setAddPath} autoCapitalize="none" autoCorrect={false} />
        <TextInput style={s.input} placeholder="Nama (opsional), misalnya POC Hypernet" placeholderTextColor={C.faint} value={addLabel} onChangeText={setAddLabel} maxLength={60} />
        {addErr ? <Text style={[s.noteText, { color: C.err, marginBottom: 10 }]}>{addErr}</Text> : null}
        <Pressable style={[s.primary, !addPath.trim() && { opacity: 0.5 }]} disabled={!addPath.trim()} onPress={submitAdd}>
          <Text style={s.primaryText}>Tambah</Text>
        </Pressable>
        {dirs.length ? <Text style={s.section}>Folder kerja sesi</Text> : null}
        {dirs.length ? (
          <Group>
            {dirs.slice(0, 30).map((d, i, a) => <SheetRow key={d} first={i === 0} last={i === a.length - 1} title={shortPath(d)} onPress={() => setAddPath(d)} />)}
          </Group>
        ) : null}
      </Sheet>

      <Sheet visible={!!renaming} onClose={() => setRenaming(null)} title="Ubah nama pintasan">
        <TextInput style={s.input} value={draft} onChangeText={setDraft} maxLength={60} autoFocus selectTextOnFocus />
        <Pressable
          style={[s.primary, !draft.trim() && { opacity: 0.5 }]}
          disabled={!draft.trim()}
          onPress={() => {
            const target = renaming
            setRenaming(null)
            if (target && draft.trim() !== target.label) c.renameFolder(target.id, draft.trim()).then(setList, fail)
          }}
        >
          <Text style={s.primaryText}>Simpan</Text>
        </Pressable>
      </Sheet>

      {term ? <TerminalSheet cwd={term} onClose={() => setTerm(null)} /> : null}
    </View>
  )
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 12, paddingBottom: 8 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.panel2, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  addText: { color: C.text, fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 14, paddingVertical: 11, borderTopColor: C.border, borderTopWidth: StyleSheet.hairlineWidth, borderLeftWidth: 3, borderLeftColor: 'transparent' },
  rowActive: { backgroundColor: C.panel2, borderLeftColor: C.accent },
  label: { color: C.text, fontSize: 15, fontWeight: '600' },
  sub: { color: C.dim, fontSize: 12, marginTop: 2 },
  noteText: { color: C.dim, fontSize: 13 },
  input: { color: C.text, backgroundColor: C.card, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, marginBottom: 10 },
  primary: { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginBottom: 16 },
  primaryText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  section: { color: C.dim, fontSize: 14, marginBottom: 8, marginLeft: 6 },
})
