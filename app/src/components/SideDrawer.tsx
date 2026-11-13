import { router, usePathname } from 'expo-router'
import { useEffect, useState } from 'react'
import { Animated, BackHandler, Dimensions, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useClient } from '../lib/client'
import { drawer, useDrawerOpen } from '../lib/drawer'
import { C } from '../lib/theme'
import Icon from './Icon'
import NotifToggle from './NotifToggle'
import SessionList from './SessionList'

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
          <NotifToggle />
          <Pressable onPress={() => go('/settings')} hitSlop={12}>
            <Icon name="settings" size={22} />
          </Pressable>
        </View>
        <Pressable style={s.newBtn} onPress={() => go('/new')}>
          <Icon name="plus" size={18} color={C.bg} />
          <Text style={s.newText}>Sesi baru</Text>
        </Pressable>
        <SessionList activeId={active} />
      </Animated.View>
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
  newText: { color: C.bg, fontWeight: '800', fontSize: 15 },
})
