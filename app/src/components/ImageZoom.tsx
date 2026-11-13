import { Modal, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import Icon from './Icon'

// Gambar layar penuh: cubit (pinch) untuk memperbesar atau memperkecil, geser dengan satu jari.
// Lewat WebView karena ScrollView Android tidak punya zoom; pinch ditangani Chromium sehingga mulus.
const page = (uri: string) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=8,user-scalable=yes">
<style>html,body{margin:0;height:100%;background:#000}body{display:flex;align-items:center;justify-content:center}img{max-width:100%;max-height:100%}</style>
</head><body><img src="${uri.replace(/"/g, '%22')}"></body></html>`

export default function ImageZoom({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  if (!uri) return null
  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={s.root}>
        <WebView
          source={{ html: page(uri) }}
          originWhitelist={['*']}
          style={s.root}
          setBuiltInZoomControls
          setDisplayZoomControls={false}
          overScrollMode="never"
        />
        <Pressable onPress={onClose} hitSlop={12} style={[s.close, { top: insets.top + 10 }]} accessibilityLabel="Tutup">
          <Icon name="close" size={26} />
        </Pressable>
      </View>
    </Modal>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  close: { position: 'absolute', left: 14, width: 44, height: 44, borderRadius: 22, backgroundColor: '#000a', alignItems: 'center', justifyContent: 'center' },
})
