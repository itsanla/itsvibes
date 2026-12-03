import { useEffect, useState } from 'react'
import { Dimensions, Keyboard, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import { C } from '../lib/theme'
import Icon from './Icon'

// Halaman server (/terminal.html, /editor.html) di WebView dalam modal: setengah layar (terminal) atau penuh (editor).
// Modal Android bisa menyusut sendiri saat keyboard muncul atau tidak; yang diukur adalah tinggi sebenarnya, supaya
// modal hanya diangkat bila jendelanya tidak menyusut (kalau tidak, keyboard menutupi baris yang sedang diketik).
export default function WebModal({ url, title, subtitle, half, onMessage, onClose }: {
  url: string
  title: string
  subtitle?: string
  half?: boolean
  onMessage?: (m: string) => void
  onClose: () => void
}) {
  const insets = useSafeAreaInsets()
  const [kb, setKb] = useState(0)
  const [rootH, setRootH] = useState(Dimensions.get('window').height)
  const [fullH, setFullH] = useState(rootH) // tinggi jendela tanpa keyboard
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', e => setKb(e.endCoordinates.height))
    const b = Keyboard.addListener('keyboardDidHide', () => setKb(0))
    return () => {
      a.remove()
      b.remove()
    }
  }, [])
  const shrunk = kb > 0 && rootH < fullH - kb / 2
  const lift = kb > 0 && !shrunk ? kb : 0
  const avail = rootH - lift - insets.top - 8
  const height = half ? Math.min(Math.round(fullH * 0.5), avail) : avail
  const base = url.split('#')[0]
  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[s.root, { paddingBottom: lift }]} onLayout={e => {
        const h = e.nativeEvent.layout.height
        setRootH(h)
        if (!kb) setFullH(h)
      }}>
        {half ? <Pressable style={StyleSheet.absoluteFill} onPress={onClose} /> : null}
        <View style={[s.box, { height, paddingBottom: kb ? 0 : insets.bottom }, !half && { paddingTop: 0 }]}>
          <View style={s.head}>
            <Text style={s.title} numberOfLines={1}>{title}</Text>
            {subtitle ? <Text style={s.sub} numberOfLines={1}>{subtitle}</Text> : null}
            <View style={{ flex: 1 }} />
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Tutup"><Icon name="close" size={22} /></Pressable>
          </View>
          <WebView
            source={{ uri: url }}
            style={s.web}
            overScrollMode="never"
            onMessage={e => onMessage?.(e.nativeEvent.data)}
            onShouldStartLoadWithRequest={r => {
              if (r.url.split('#')[0] === base || r.url === 'about:blank') return true
              void Linking.openURL(r.url)
              return false
            }}
            onOpenWindow={e => void Linking.openURL(e.nativeEvent.targetUrl)}
          />
        </View>
      </View>
    </Modal>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0006' },
  box: { backgroundColor: '#1a1a1a', borderTopLeftRadius: 14, borderTopRightRadius: 14, overflow: 'hidden', borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 44, backgroundColor: C.panel, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  title: { color: C.text, fontWeight: '700', fontSize: 15, flexShrink: 0 },
  sub: { color: C.dim, fontSize: 12, flexShrink: 1 },
  web: { flex: 1, backgroundColor: '#1a1a1a' },
})
