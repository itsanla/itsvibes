import * as Clipboard from 'expo-clipboard'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, BackHandler, FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LineText } from '../components/CodeText'
import EditorSheet from '../components/EditorSheet'
import { FileSheet } from '../components/FileViewer'
import { errText } from '../components/FolderPanel'
import Icon from '../components/Icon'
import Sheet, { Group, Row } from '../components/Sheet'
import TerminalSheet from '../components/TerminalSheet'
import { useClient } from '../lib/client'
import { type Line, toLines } from '../lib/codeLines'
import { drawer } from '../lib/drawer'
import { canPreview, isImage } from '../lib/filepaths'
import { codeUrl, rememberCodeFile } from '../lib/projects'
import { openFolder, setSide } from '../lib/side'
import { C, mono } from '../lib/theme'

// Mode Kode di HP, pasangan CodeView versi web: berkas terbuka sebagai tab, isinya berbaris dan berwarna seperti editor (hanya membaca).
// Project dan berkas ada di ?path= dan ?file=; pohon berkasnya ada di tab Kode di sidebar (CodePanel). Edit lewat editor layar penuh.

// tab yang terbuka per project, tetap ada saat pindah ke Drive atau sesi lalu kembali
const tabsByRoot = new Map<string, string[]>()
const base = (p: string) => p.split('/').pop() ?? p
const LINE_H = 20
// baris sangat panjang (berkas minified) dipotong untuk tampilan: satu Text selebar ratusan ribu piksel memberatkan Android
const LINE_MAX = 3000

function clip(line: Line): Line {
  let n = 0
  const out: Line = []
  for (const t of line) {
    if (n + t.text.length <= LINE_MAX) {
      out.push(t)
      n += t.text.length
      continue
    }
    out.push({ ...t, text: t.text.slice(0, LINE_MAX - n) }, { text: ' … (baris dipotong, buka Edit untuk isi lengkap)' })
    break
  }
  return out
}

function FileCode({ path, tick }: { path: string; tick: number }) {
  const c = useClient()
  const { width } = useWindowDimensions()
  const [res, setRes] = useState<{ path: string; tick: number; text?: string; truncated?: boolean; err?: string; binary?: boolean }>()
  const [preview, setPreview] = useState(false)
  const [height, setHeight] = useState(0)
  useEffect(() => {
    let dead = false
    c.readText(path).then(
      r => !dead && setRes({ path, tick, text: r.text, truncated: r.truncated }),
      e => !dead && setRes({ path, tick, err: errText(e), binary: (e as { status?: number }).status === 415 }),
    )
    return () => {
      dead = true
    }
  }, [c, path, tick])
  const cur = res && res.path === path ? res : undefined
  const text = cur?.text
  const lines = useMemo<Line[]>(() => (text !== undefined ? toLines(text, path) : []), [text, path])
  if (!cur) return <View style={s.noteRow}><ActivityIndicator size="small" color={C.dim} /><Text style={s.note}>Memuat…</Text></View>
  if (cur.err) {
    return (
      <View style={{ padding: 16, gap: 12 }}>
        <Text style={[s.note, { color: C.err, padding: 0 }]}>{cur.err}</Text>
        {cur.binary && (isImage(path) || canPreview(path)) ? (
          <Pressable style={s.btn} onPress={() => setPreview(true)}><Text style={s.btnText}>Buka pratinjau</Text></Pressable>
        ) : null}
        {preview ? <FileSheet path={path} onClose={() => setPreview(false)} /> : null}
      </View>
    )
  }
  const gutter = String(lines.length).length * 8 + 22
  return (
    <View style={{ flex: 1 }} onLayout={e => setHeight(e.nativeEvent.layout.height)}>
      {cur.truncated ? <Text style={s.note}>Berkas besar, hanya 2 MB pertama yang ditampilkan</Text> : null}
      {/* baris tidak dibungkus: digeser ke samping; tinggi daftar diukur supaya bisa digulir di dalam geseran samping */}
      {height ? (
        <ScrollView horizontal style={{ flex: 1 }} contentContainerStyle={{ minWidth: width }}>
          <FlatList
            style={{ height: height - (cur.truncated ? 38 : 0), minWidth: width }}
            data={lines}
            keyExtractor={(_, i) => String(i)}
            getItemLayout={(_, i) => ({ length: LINE_H, offset: LINE_H * i, index: i })}
            initialNumToRender={60}
            windowSize={11}
            contentContainerStyle={{ paddingTop: 8, paddingBottom: 40 }}
            renderItem={({ item, index }) => (
              <View style={s.line}>
                <Text style={[s.ln, { width: gutter }]}>{index + 1}</Text>
                <Text style={s.tx}><LineText line={clip(item)} /></Text>
              </View>
            )}
          />
        </ScrollView>
      ) : null}
    </View>
  )
}

export default function CodeScreen() {
  const c = useClient()
  const insets = useSafeAreaInsets()
  const { path: root, file } = useLocalSearchParams<{ path?: string; file?: string }>()
  const [tick, setTick] = useState(0)
  const [, force] = useState(0)
  const [menu, setMenu] = useState(false)
  const [edit, setEdit] = useState(false)
  const [term, setTerm] = useState<string | null>(null)

  // layar ini membuka tab Kode di sidebar, juga saat dibuka dari tombol Project
  useEffect(() => {
    if (root) setSide({ mode: 'kode', codeRoot: root })
  }, [root])
  useEffect(() => {
    if (!root) return
    rememberCodeFile(root, file)
    const tabs = tabsByRoot.get(root) ?? []
    // tampilan sudah memuat berkas ini lewat `shown`; di sini hanya dicatat supaya tetap ada setelah pindah berkas
    if (file && !tabs.includes(file)) tabsByRoot.set(root, [...tabs, file])
  }, [root, file])

  // tombol back Android membuka sidebar, tidak keluar aplikasi
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        drawer.open()
        return true
      })
      return () => sub.remove()
    }, []),
  )

  const header = (title: string) => (
    <View style={[s.header, { paddingTop: insets.top + 6 }]}>
      <Pressable onPress={() => drawer.open()} hitSlop={10} style={s.hbtn} accessibilityLabel="Buka sidebar"><Icon name="menu" size={24} /></Pressable>
      <Text style={s.title} numberOfLines={1}>{title}</Text>
    </View>
  )
  if (!root) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        {header('Kode')}
        <Text style={s.note}>Belum ada project yang dibuka. Hubungkan path project dari menu titik tiga di sebuah sesi.</Text>
      </View>
    )
  }

  const tabs = tabsByRoot.get(root) ?? []
  const shown = file && !tabs.includes(file) ? [...tabs, file] : tabs
  const rootClean = root.replace(/\/+$/, '')
  const rel = file ? (file.startsWith(`${rootClean}/`) ? file.slice(rootClean.length + 1) : file) : ''
  const editable = !!file && !isImage(file) && !canPreview(file)
  const close = (f: string) => {
    const next = tabs.filter(t => t !== f)
    tabsByRoot.set(root, next)
    if (f === file) {
      const i = tabs.indexOf(f)
      router.replace(codeUrl(root, next[i] ?? next[i - 1]))
    } else force(x => x + 1)
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[s.header, { paddingTop: insets.top + 6 }]}>
        <Pressable onPress={() => drawer.open()} hitSlop={10} style={s.hbtn} accessibilityLabel="Buka sidebar"><Icon name="menu" size={24} /></Pressable>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={s.crumbs}>
          <Text style={rel ? s.crumb : s.crumbCur} numberOfLines={1}>{base(rootClean) || '/'}</Text>
          {rel ? rel.split('/').map((p, i, a) => (
            <Text key={i} style={s.crumbRow}>
              <Text style={s.sep}>/ </Text>
              <Text style={i === a.length - 1 ? s.crumbCur : s.crumb}>{p}</Text>
            </Text>
          )) : null}
        </ScrollView>
        {editable ? <Pressable onPress={() => setEdit(true)} hitSlop={6} style={s.hbtn} accessibilityLabel="Edit berkas"><Icon name="pencil" size={20} /></Pressable> : null}
        <Pressable onPress={() => setMenu(true)} hitSlop={6} style={s.hbtn} accessibilityLabel="Lainnya"><Icon name="dots" size={21} /></Pressable>
      </View>

      {shown.length ? (
        <View style={s.tabsWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {shown.map(t => (
              <Pressable key={t} style={[s.tab, t === file && s.tabOn]} onPress={() => t !== file && router.replace(codeUrl(root, t))}>
                <Text style={[s.tabText, t === file && { color: C.text }]} numberOfLines={1}>{base(t)}</Text>
                <Pressable hitSlop={10} onPress={() => close(t)} accessibilityLabel="Tutup tab"><Icon name="close" size={13} color={C.dim} /></Pressable>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {file ? <FileCode key={file} path={file} tick={tick} /> : <Text style={s.note}>Pilih berkas di tab Kode pada sidebar untuk melihat isinya.</Text>}

      <Sheet visible={menu} onClose={() => setMenu(false)} title={file ? base(file) : base(rootClean)}>
        <Group>
          {editable ? <Row first title="Edit berkas ini" onPress={() => { setMenu(false); setEdit(true) }} /> : null}
          {file ? <Row first={!editable} title="Salin path berkas" subtitle={rel} onPress={() => { setMenu(false); void Clipboard.setStringAsync(file); c.showToast('Path berkas disalin') }} /> : null}
          {c.terminalEnabled ? <Row first={!file} title="Buka terminal di project" onPress={() => { setMenu(false); setTerm(rootClean) }} /> : null}
          <Row first={!file && !c.terminalEnabled} title="Buka di Drive" subtitle="Lihat project ini sebagai folder" onPress={() => { setMenu(false); setSide({ mode: 'folder' }); openFolder(rootClean) }} />
          <Row last title="Muat ulang isi berkas" onPress={() => { setMenu(false); setTick(t => t + 1) }} />
        </Group>
      </Sheet>

      {edit && file ? <EditorSheet path={file} onClose={changed => { setEdit(false); if (changed) setTick(t => t + 1) }} /> : null}
      {term ? <TerminalSheet cwd={term} onClose={() => setTerm(null)} /> : null}
    </View>
  )
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: C.bg, paddingHorizontal: 8, paddingBottom: 8 },
  hbtn: { padding: 7 },
  title: { flex: 1, color: C.text, fontSize: 16, fontWeight: '700', marginLeft: 4 },
  crumbs: { alignItems: 'center', gap: 4, paddingHorizontal: 6 },
  crumbRow: { fontSize: 14 },
  crumb: { color: C.dim, fontSize: 14 },
  crumbCur: { color: C.text, fontSize: 14, fontWeight: '700' },
  sep: { color: C.faint, fontSize: 14 },
  tabsWrap: { borderBottomColor: C.border, borderBottomWidth: StyleSheet.hairlineWidth, backgroundColor: C.panel },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 220, paddingLeft: 14, paddingRight: 10, height: 38, borderRightColor: C.border, borderRightWidth: StyleSheet.hairlineWidth },
  tabOn: { backgroundColor: C.bg, borderBottomColor: C.accent, borderBottomWidth: 2 },
  tabText: { color: C.dim, fontSize: 13, flexShrink: 1 },
  line: { flexDirection: 'row', height: LINE_H, alignItems: 'center' },
  ln: { color: C.faint, fontFamily: mono, fontSize: 12, textAlign: 'right', paddingRight: 12 },
  tx: { color: C.text, fontFamily: mono, fontSize: 12.5, paddingRight: 24 },
  note: { color: C.dim, fontSize: 13, padding: 16 },
  noteRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, gap: 0 },
  btn: { alignSelf: 'flex-start', borderColor: C.link, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  btnText: { color: C.link, fontWeight: '700', fontSize: 14 },
})
