import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import Icon from '../components/Icon'
import { useClient } from '../lib/client'
import { drawer } from '../lib/drawer'
import { shortPath } from '../lib/format'
import { setSide } from '../lib/side'
import { C } from '../lib/theme'

// Layar satu sesi terminal di HP (pasangan web/TermView): shell di Bima lewat /terminal.html layar penuh dengan baris tombol
// (Esc, Tab, Ctrl, panah). Sesi dari ?id=; tanpa id dialihkan ke sesi pertama. Server membuka shell di folder terakhirnya.
export default function TerminalScreen() {
  const c = useClient()
  const insets = useSafeAreaInsets()
  const { id } = useLocalSearchParams<{ id?: string }>()
  const t = c.terms?.find(x => x.id === id)
  useEffect(() => {
    setSide({ mode: 'terminal' })
    void c.loadTerms()
  }, [c, id])
  useEffect(() => {
    if (!id && c.terms?.length) router.replace(`/terminal?id=${encodeURIComponent(c.terms[0].id)}`)
  }, [id, c.terms])

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: '#1a1a1a', paddingBottom: insets.bottom }}>
      <View style={[s.header, { paddingTop: insets.top + 6 }]}>
        <Pressable style={s.hbtn} onPress={() => drawer.open()} hitSlop={8} accessibilityLabel="Menu">
          <Icon name="menu" size={24} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={1}>{t?.name ?? 'Terminal'}</Text>
          {t ? <Text style={s.sub} numberOfLines={1}>{shortPath(t.cwd)}</Text> : null}
        </View>
        <Pressable style={s.hbtn} onPress={() => void c.loadTerms()} hitSlop={8} accessibilityLabel="Muat ulang folder">
          <Icon name="refresh" size={20} color={C.dim} />
        </Pressable>
      </View>
      {c.termsErr ? <Text style={s.note}>{c.termsErr}</Text>
        : !c.terminalEnabled && c.terms ? (
          <View style={s.empty}>
            <Text style={s.note}>Terminal dimatikan di server.</Text>
            <Pressable style={s.btn} onPress={() => router.push('/settings')}><Text style={s.btnText}>Buka Pengaturan</Text></Pressable>
          </View>
        )
        : id && t ? <TermFrame key={id} id={id} cwd={t.cwd} />
        : c.terms && id ? <Text style={s.note}>Sesi terminal ini sudah dihapus.</Text>
        : null}
    </KeyboardAvoidingView>
  )
}

// url dibuat sekali per sesi: daftar yang dimuat ulang (cwd berubah) tidak memuat ulang WebView
function TermFrame({ id, cwd }: { id: string; cwd: string }) {
  const c = useClient()
  const [url] = useState(() => c.terminalUrl(id, cwd, true))
  const base = url.split('#')[0]
  return (
    <WebView
      source={{ uri: url }}
      style={s.web}
      overScrollMode="never"
      onShouldStartLoadWithRequest={r => {
        if (r.url.split('#')[0] === base || r.url === 'about:blank') return true
        void Linking.openURL(r.url)
        return false
      }}
    />
  )
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.bg, paddingHorizontal: 8, paddingBottom: 8, borderBottomColor: C.border, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { padding: 7 },
  title: { color: C.text, fontSize: 16, fontWeight: '700' },
  sub: { color: C.faint, fontSize: 12, marginTop: 1 },
  web: { flex: 1, backgroundColor: '#1a1a1a' },
  note: { color: C.dim, fontSize: 14, padding: 16 },
  empty: { alignItems: 'flex-start' },
  btn: { marginHorizontal: 16, backgroundColor: C.accent, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
  btnText: { color: C.bg, fontWeight: '800' },
})
