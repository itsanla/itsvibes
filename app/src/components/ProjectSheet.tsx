import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { FolderShortcut, TreeListing } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { linkProject } from '../lib/projects'
import { C } from '../lib/theme'
import { errText } from './FolderPanel'
import Icon from './Icon'
import Sheet, { Group, Row } from './Sheet'

// "Hubungkan path project" (pasangan ProjectDialog + DirPicker versi web): pilih folder project dengan ketuk, tanpa mengetik.
// Pintasan di atas, lalu telusuri folder. Tombol Project di sesi membukanya sebagai mode Kode; folder kerja sesi tidak berubah.

const join = (dir: string, name: string) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`)

export default function ProjectSheet({ id, current, visible, onClose }: { id: string; current?: string; visible: boolean; onClose: () => void }) {
  const c = useClient()
  const start = current ?? c.sessions.find(x => x.id === id)?.cwd ?? ''
  const [dir, setDir] = useState<string>()
  const [list, setList] = useState<TreeListing>()
  const [shortcuts, setShortcuts] = useState<FolderShortcut[]>([])
  const [want, setWant] = useState(start || '~')
  const [loading, setLoading] = useState(true)
  const [home, setHome] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const shown = useRef(false) // sudah ada folder yang berhasil dibuka sejak sheet dibuka

  // dibuka lagi: mulai dari project yang terhubung (atau folder kerja sesi)
  useEffect(() => {
    if (!visible) return
    shown.current = false
    setWant(start || '~') // eslint-disable-line react-hooks/set-state-in-effect
    setErr('')
    setBusy(false)
    c.folders().then(setShortcuts, () => undefined)
    c.tree('~', false).then(d => setHome(d.path), () => undefined)
  }, [c, visible, start])

  useEffect(() => {
    if (!visible) return
    let live = true
    setLoading(true) // eslint-disable-line react-hooks/set-state-in-effect
    c.tree(want, false).then(
      d => {
        if (!live) return
        shown.current = true
        setList(d)
        setDir(d.path)
        setErr('')
        setLoading(false)
      },
      e => {
        if (!live) return
        setErr(errText(e))
        setLoading(false)
        // folder awal tidak bisa dibuka (mis. sudah dihapus): mulai dari home
        if (!shown.current && want !== '~') setWant('~')
      },
    )
    return () => {
      live = false
    }
  }, [c, want, visible])

  const save = (value: string | null) => {
    setBusy(true)
    setErr('')
    linkProject(c, id, value).then(
      () => {
        c.showToast(value ? 'Project dihubungkan' : 'Hubungan project diputus')
        onClose()
      },
      e => {
        setErr(errText(e))
        setBusy(false)
      },
    )
  }

  const parts = (dir ?? '').split('/').filter(Boolean)
  const dirs = (list?.entries ?? []).filter(e => e.dir).sort((a, b) => a.name.localeCompare(b.name))
  const chip = (label: string, path: string) => (
    <Pressable key={path + label} style={[s.chip, dir === path && s.chipOn]} onPress={() => setWant(path)}>
      <Text style={[s.chipText, dir === path && { color: C.text }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  )
  return (
    <Sheet visible={visible} onClose={onClose} title="Hubungkan path project">
      <Text style={s.hint}>Pilih folder project dengan ketuk. Tombol Project di sesi ini membukanya sebagai pohon berkas dan isi kode. Folder kerja sesi tidak berubah.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
        {chip('Home', '~')}
        {start ? chip('Folder sesi', start) : null}
        {shortcuts.filter(x => x.path !== home).map(x => chip(x.label, x.path))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.crumbs}>
        <Pressable hitSlop={6} onPress={() => setWant('/')}><Text style={s.crumb}>/</Text></Pressable>
        {parts.map((p, i) => {
          const to = '/' + parts.slice(0, i + 1).join('/')
          return (
            <View key={to} style={s.crumbRow}>
              {i > 0 ? <Text style={s.sep}>/</Text> : null}
              <Pressable hitSlop={6} disabled={to === dir} onPress={() => setWant(to)}>
                <Text style={to === dir ? s.crumbCur : s.crumb}>{p}</Text>
              </Pressable>
            </View>
          )
        })}
      </ScrollView>
      <Pressable style={[s.primary, (!dir || busy) && { opacity: 0.5 }]} disabled={!dir || busy} onPress={() => dir && save(dir)}>
        <Text style={s.primaryText} numberOfLines={1}>Hubungkan folder ini</Text>
      </Pressable>
      {err ? <Text style={s.err}>{err}</Text> : null}
      {current ? (
        <Group>
          <Row first last title={<Text style={{ color: C.err, fontSize: 17 }}>Putuskan</Text>} subtitle={current} onPress={() => !busy && save(null)} />
        </Group>
      ) : null}
      {loading && !list ? <ActivityIndicator style={{ margin: 16 }} color={C.accent} /> : null}
      <View style={[s.list, loading && { opacity: 0.5 }]}>
        {dirs.map(e => (
          <Pressable key={e.name} style={({ pressed }) => [s.row, pressed && { backgroundColor: C.panel2 }]} onPress={() => dir && setWant(join(dir, e.name))}>
            <Icon name="folder" size={18} color={C.accent} />
            <Text style={s.name} numberOfLines={1}>{e.name}</Text>
            <Icon name="chevronRight" size={16} color={C.faint} />
          </Pressable>
        ))}
        {list && !dirs.length ? <Text style={s.empty}>Tidak ada subfolder</Text> : null}
      </View>
    </Sheet>
  )
}

const s = StyleSheet.create({
  hint: { color: C.dim, fontSize: 14, lineHeight: 19, marginBottom: 12, marginHorizontal: 4 },
  chips: { gap: 8, paddingBottom: 10 },
  chip: { backgroundColor: C.card, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7, maxWidth: 200 },
  chipOn: { backgroundColor: C.panel2, borderColor: C.accent, borderWidth: 1 },
  chipText: { color: C.dim, fontSize: 13, fontWeight: '600' },
  crumbs: { alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 4 },
  crumbRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  crumb: { color: C.link, fontSize: 14 },
  crumbCur: { color: C.text, fontSize: 14, fontWeight: '700' },
  sep: { color: C.faint, fontSize: 14 },
  primary: { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginTop: 8, marginBottom: 12 },
  primaryText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  err: { color: C.err, fontSize: 14, marginBottom: 12, marginHorizontal: 4 },
  list: { borderRadius: 18, overflow: 'hidden', backgroundColor: C.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 13, borderBottomColor: C.border, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { flex: 1, color: C.text, fontSize: 15 },
  empty: { color: C.dim, fontSize: 14, padding: 16 },
})
