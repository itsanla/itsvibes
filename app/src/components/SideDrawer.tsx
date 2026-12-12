import { router, usePathname } from 'expo-router'
import { useEffect, useState } from 'react'
import { Animated, BackHandler, Dimensions, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useClient } from '../lib/client'
import { drawer, useDrawerOpen } from '../lib/drawer'
import { C } from '../lib/theme'
import { type SideMode, setSide, useSide } from '../lib/side'
import BrowserSheet from './BrowserSheet'
import CodePanel from './CodePanel'
import CredPanel from './CredPanel'
import FolderPanel from './FolderPanel'
import Icon from './Icon'
import NotifToggle from './NotifToggle'
import SessionList from './SessionList'
import TerminalPanel from './TerminalPanel'

// lima tab utama: ikon di atas label pendek dengan lebar sama, supaya muat di drawer HP yang sempit
const TABS: { mode: SideMode; label: string; icon: string }[] = [
  { mode: 'sesi', label: 'Sesi', icon: 'chat' },
  { mode: 'folder', label: 'Folder', icon: 'folder' },
  { mode: 'kode', label: 'Kode', icon: 'code' },
  { mode: 'cred', label: 'Cred', icon: 'key' },
  { mode: 'terminal', label: 'Terminal', icon: 'terminal' },
]

// Sidebar kiri di HP (pola aplikasi Gemini): masuk dari kiri di atas percakapan, latar meredup. Ditutup dengan ketuk latar,
// memilih sesi, atau tombol back Android (kembali ke percakapan yang sedang dibuka, bukan keluar aplikasi).
export default function SideDrawer() {
  const visible = useDrawerOpen()
  const c = useClient()
  const insets = useSafeAreaInsets()
  const active = /^\/session\/([^/]+)/.exec(usePathname())?.[1]
  const width = Math.min(360, Math.round(Dimensions.get('window').width * 0.86))
  const [x] = useState(() => new Animated.Value(-width))
  const [mounted, setMounted] = useState(false)
  const [browser, setBrowser] = useState(false)
  const side = useSide()
  const mode = side.mode
  const folderMode = mode !== 'sesi'

  useEffect(() => {
    if (visible) {
      // dipasang dulu sebelum animasi masuk dimulai
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMounted(true)
      Animated.spring(x, { toValue: 0, useNativeDriver: true, damping: 24, stiffness: 240, mass: 0.9 }).start()
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        drawer.close()
        return true
      })
      return () => sub.remove()
    }
    Animated.timing(x, { toValue: -width, duration: 180, useNativeDriver: true }).start(() => setMounted(false))
    // x: Animated.Value tetap; width: dihitung sekali per render, cukup dari ukuran layar saat dibuka
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  if (!mounted && !visible) return null
  const fade = x.interpolate({ inputRange: [-width, 0], outputRange: [0, 1] })
  // sesi yang prosesnya hidup, ditandai di tab Sesi selama mode Folder/Kode supaya tidak terlewat
  const live = c.sessions.filter(x => x.pending > 0 || ['running', 'starting', 'waiting', 'idle'].includes(x.status))
  const asking = live.some(x => x.pending > 0 || x.status === 'waiting')
  const working = live.some(x => x.status === 'running' || x.status === 'starting')
  const dot = c.conn === 'online' ? C.ok : c.conn === 'connecting' ? C.warn : C.err
  const go = (path: '/new' | '/settings') => {
    drawer.close()
    if (path === '/settings') router.push(path)
    else router.replace(path)
  }
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, { opacity: fade }]}>
        <Pressable style={{ flex: 1 }} onPress={() => drawer.close()} />
      </Animated.View>
      <Animated.View style={[s.panel, { width, paddingTop: insets.top + 8, paddingBottom: insets.bottom, transform: [{ translateX: x }] }]}>
        <View style={s.head}>
          <View style={[s.dot, { backgroundColor: dot }]} />
          <Text style={s.title}>itsvibes</Text>
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => setBrowser(true)} hitSlop={12} accessibilityLabel="Browser">
            <Icon name="globe" size={22} />
          </Pressable>
          <NotifToggle />
          <Pressable onPress={() => go('/settings')} hitSlop={12}>
            <Icon name="settings" size={22} />
          </Pressable>
        </View>
        <View style={s.tabs}>
          {TABS.map(t => {
            const on = mode === t.mode
            return (
              <Pressable key={t.mode} style={[s.tab, on && s.tabOn]} onPress={() => setSide({ mode: t.mode })} accessibilityLabel={t.label}>
                <Icon name={t.icon} size={19} color={on ? C.accent : C.dim} />
                <Text style={[s.tabText, on && s.tabTextOn]} numberOfLines={1}>{t.label}</Text>
                {t.mode === 'sesi' && folderMode && live.length ? (
                  <View style={[s.badge, { backgroundColor: asking ? C.warn : working ? C.accent : C.panel2 }]}>
                    <Text style={[s.badgeText, !asking && !working && { color: C.text }]}>{live.length}</Text>
                  </View>
                ) : null}
              </Pressable>
            )
          })}
        </View>
        {mode === 'folder' ? <FolderPanel />
          : mode === 'kode' ? (side.codeRoot ? <CodePanel /> : <Text style={s.note}>Belum ada project yang dibuka. Buka project dari tombol Project di sesi, atau dari menu folder di tab Folder.</Text>)
          : mode === 'cred' ? <CredPanel />
          : mode === 'terminal' ? <TerminalPanel />
          : (
            <>
              <Pressable style={s.newBtn} onPress={() => go('/new')}>
                <Icon name="plus" size={18} color={C.bg} />
                <Text style={s.newText}>Sesi baru</Text>
              </Pressable>
              <SessionList activeId={active} />
            </>
          )}
      </Animated.View>
      {browser ? <BrowserSheet onClose={() => setBrowser(false)} /> : null}
    </View>
  )
}

const s = StyleSheet.create({
  scrim: { backgroundColor: 'rgba(0,0,0,0.55)' },
  panel: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: C.panel, borderTopRightRadius: 18, borderBottomRightRadius: 18, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  title: { color: C.text, fontSize: 19, fontWeight: '700' },
  newBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginHorizontal: 12, marginBottom: 10, backgroundColor: C.accent, borderRadius: 12, paddingVertical: 11 },
  tabs: { flexDirection: 'row', gap: 4, marginHorizontal: 12, marginBottom: 10, padding: 3, borderRadius: 11, backgroundColor: C.bg },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingTop: 7, paddingBottom: 5, borderRadius: 9 },
  tabOn: { backgroundColor: C.panel2 },
  tabText: { color: C.dim, fontSize: 10.5, fontWeight: '600' },
  tabTextOn: { color: C.text },
  badge: { position: 'absolute', top: 2, right: 4, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  note: { color: C.dim, fontSize: 13, lineHeight: 19, paddingHorizontal: 16, paddingVertical: 8 },
  badgeText: { color: '#0f1115', fontSize: 10, fontWeight: '800' },
  newText: { color: C.bg, fontWeight: '800', fontSize: 15 },
})
