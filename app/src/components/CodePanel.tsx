import * as Clipboard from 'expo-clipboard'
import { router, useGlobalSearchParams } from 'expo-router'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { TreeListing } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { drawer } from '../lib/drawer'
import { shortPath } from '../lib/format'
import { codeUrl } from '../lib/projects'
import { leaveCode, openFolder, sessionHere, setSide, useSide } from '../lib/side'
import { C } from '../lib/theme'
import { errText } from './FolderPanel'
import GitMark from './GitMark'
import Icon from './Icon'
import Sheet, { Group, Row } from './Sheet'
import TerminalSheet from './TerminalSheet'

// Mode Kode di sidebar HP, pasangan CodePanel versi web: pohon berkas project. Isi berkas tampil di layar Kode (app/code.tsx).
// Satu folder dimuat saat dibuka; berkas yang dipilih ada di ?file=. Tahan satu baris untuk menunya.

type Node = TreeListing | string // string = pesan galat

const join = (dir: string, name: string) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`)

export default function CodePanel() {
  const c = useClient()
  const root = useSide().codeRoot
  const file = useGlobalSearchParams<{ file?: string }>().file
  const [all, setAll] = useState(false)
  const [tick, setTick] = useState(0)
  const [nodes, setNodes] = useState<Record<string, Node>>({})
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [menu, setMenu] = useState<{ path: string; dir: boolean } | null>(null)
  const [term, setTerm] = useState<string | null>(null)
  const asked = useRef(new Set<string>()) // folder yang sudah diminta pada muatan ini, supaya tidak diminta dua kali
  const seen = useRef(tick)

  const load = useCallback((dir: string, fresh = false) => {
    if (asked.current.has(dir)) return
    asked.current.add(dir)
    c.tree(dir, all, fresh).then(
      d => setNodes(n => ({ ...n, [dir]: d })),
      e => setNodes(n => ({ ...n, [dir]: errText(e) })),
    )
  }, [c, all])

  // ganti project, atau tombol muat ulang / tampilkan semua: pohon dimuat dari awal, folder yang terbuka ikut dimuat lagi
  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  })
  useEffect(() => {
    if (!root) return
    const fresh = seen.current !== tick
    seen.current = tick
    asked.current = new Set()
    setNodes({}) // eslint-disable-line react-hooks/set-state-in-effect
    load(root, fresh)
    for (const d of openRef.current) load(d, fresh)
  }, [root, all, tick, load])
  useEffect(() => {
    setOpen(new Set()) // eslint-disable-line react-hooks/set-state-in-effect
  }, [root])

  // berkas yang dibuka membuka folder induknya di pohon
  useEffect(() => {
    if (!root || !file || !file.startsWith(`${root.replace(/\/+$/, '')}/`)) return
    const base = root.replace(/\/+$/, '')
    const dirs: string[] = []
    let at = base
    for (const p of file.slice(base.length + 1).split('/').slice(0, -1)) {
      at = `${at}/${p}`
      dirs.push(at)
    }
    if (!dirs.length) return
    setOpen(o => new Set([...o, ...dirs])) // eslint-disable-line react-hooks/set-state-in-effect
    for (const d of dirs) load(d)
  }, [root, file, load])

  const toggle = (dir: string) => {
    const next = new Set(open)
    if (next.has(dir)) next.delete(dir)
    else {
      next.add(dir)
      load(dir)
    }
    setOpen(next)
  }
  const openFile = (p: string) => {
    drawer.close()
    router.replace(codeUrl(root!, p))
  }

  const rows = (dir: string, depth: number): ReactNode => {
    const n = nodes[dir]
    const pad = { paddingLeft: 12 + depth * 16 }
    if (n === undefined) return <View style={[s.note, pad]}><ActivityIndicator size="small" color={C.dim} /><Text style={s.noteText}>Memuat…</Text></View>
    if (typeof n === 'string') return <View style={[s.note, pad]}><Text style={[s.noteText, { color: C.err }]}>{n}</Text></View>
    const list = [...n.entries].sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name.localeCompare(b.name, 'id', { numeric: true, sensitivity: 'base' })))
    return (
      <>
        {list.map(e => {
          const p = join(dir, e.name)
          const isOpen = open.has(p)
          return (
            <View key={e.name}>
              <Pressable
                style={({ pressed }) => [s.row, { paddingLeft: 8 + depth * 16 }, !e.dir && file === p && s.rowActive, pressed && { backgroundColor: C.panel2 }, e.hidden && { opacity: 0.5 }]}
                onPress={() => (e.dir ? toggle(p) : openFile(p))}
                onLongPress={() => setMenu({ path: p, dir: e.dir })}
              >
                <View style={s.chev}>{e.dir ? <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={15} color={C.dim} /> : null}</View>
                <Icon name={e.dir ? 'folder' : 'file'} size={16} color={e.dir ? C.accent : C.dim} />
                <Text style={s.name} numberOfLines={1}>{e.name}{e.link ? ' ↗' : ''}</Text>
                <GitMark code={e.git} />
              </Pressable>
              {e.dir && isOpen ? rows(p, depth + 1) : null}
            </View>
          )
        })}
        {!list.length ? <View style={[s.note, pad]}><Text style={s.noteText}>Folder kosong</Text></View> : null}
        {depth === 0 && n.truncated ? <View style={[s.note, pad]}><Text style={s.noteText}>{n.truncated} item lagi tidak ditampilkan</Text></View> : null}
      </>
    )
  }

  if (!root) {
    return <Text style={[s.noteText, { padding: 16, lineHeight: 20 }]}>Belum ada project. Buka pintasan berformat kode di tab Folder, atau hubungkan path project dari menu titik tiga di sebuah sesi.</Text>
  }
  return (
    <View style={{ flex: 1 }}>
      <Pressable style={s.back} onPress={() => leaveCode(root)}>
        <View style={{ transform: [{ rotate: '180deg' }] }}><Icon name="chevronRight" size={16} color={C.text} /></View>
        <Text style={s.backText}>Kembali ke folder</Text>
      </Pressable>
      <View style={s.bar}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.rootName} numberOfLines={1}>{root.replace(/\/+$/, '').split('/').pop() || '/'}</Text>
          <Text style={s.rootPath} numberOfLines={1}>{shortPath(root)}</Text>
        </View>
        <Pressable hitSlop={10} onPress={() => setAll(!all)} accessibilityLabel={all ? 'Sembunyikan berkas tersembunyi dan node_modules' : 'Tampilkan berkas tersembunyi dan node_modules'}>
          <Icon name="eye" size={20} color={all ? C.accent : C.dim} />
        </Pressable>
        <Pressable hitSlop={10} onPress={() => setTick(t => t + 1)} accessibilityLabel="Muat ulang pohon berkas">
          <Icon name="refresh" size={20} color={C.dim} />
        </Pressable>
      </View>
      <ScrollView
        style={{ flex: 1 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => setTick(t => t + 1)} tintColor={C.accent} colors={[C.accent]} />}
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        {rows(root, 0)}
      </ScrollView>
      <Sheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.path.split('/').pop() ?? ''}>
        {menu ? (
          <Group>
            <Row
              first title={menu.dir ? (open.has(menu.path) ? 'Tutup folder' : 'Buka folder') : 'Buka'} subtitle={shortPath(menu.path)}
              onPress={() => { setMenu(null); if (menu.dir) toggle(menu.path); else openFile(menu.path) }}
            />
            {menu.dir ? (
              <>
                <Row title="Lihat di Folder" onPress={() => { setMenu(null); setSide({ mode: 'folder' }); openFolder(menu.path) }} />
                <Row title="Buka sesi di sini" onPress={() => { setMenu(null); sessionHere(menu.path) }} />
                {c.terminalEnabled ? <Row title="Buka terminal di sini" onPress={() => { setMenu(null); setTerm(menu.path) }} /> : null}
              </>
            ) : null}
            <Row last title="Salin path" onPress={() => { setMenu(null); void Clipboard.setStringAsync(menu.path); c.showToast('Path disalin') }} />
          </Group>
        ) : null}
      </Sheet>
      {term ? <TerminalSheet cwd={term} onClose={() => setTerm(null)} /> : null}
    </View>
  )
}

const s = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: C.panel2, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginLeft: 12, marginBottom: 10 },
  backText: { color: C.text, fontSize: 14, fontWeight: '600' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 14, paddingBottom: 8 },
  rootName: { color: C.text, fontSize: 15, fontWeight: '700' },
  rootPath: { color: C.faint, fontSize: 12, marginTop: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 14, paddingVertical: 9, borderLeftWidth: 3, borderLeftColor: 'transparent' },
  rowActive: { backgroundColor: C.panel2, borderLeftColor: C.accent },
  chev: { width: 16, alignItems: 'center' },
  name: { flex: 1, color: C.text, fontSize: 14 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingRight: 14 },
  noteText: { color: C.dim, fontSize: 13 },
})
