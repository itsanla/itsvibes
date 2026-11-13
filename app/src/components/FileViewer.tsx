import { type ReactNode, createContext, useContext, useEffect, useState } from 'react'
import { ActivityIndicator, Dimensions, Image, Linking, Pressable, type StyleProp, StyleSheet, Text, type TextStyle, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { useClient } from '../lib/client'
import { isOffice, isPdf, splitPaths } from '../lib/filepaths'
import { C } from '../lib/theme'
import ImageZoom from './ImageZoom'
import Sheet, { Group, Row } from './Sheet'

// Satu pratinjau berkas per layar sesi: komponen mana pun memanggil open(path) lewat konteks.
const OpenFile = createContext<(path: string) => void>(() => {})
export const useOpenFile = () => useContext(OpenFile)

export function FileViewerProvider({ cwd, children }: { cwd?: string; children: ReactNode }) {
  const [path, setPath] = useState<string | null>(null)
  return (
    <OpenFile.Provider value={setPath}>
      {children}
      {path ? <FileSheet path={path} cwd={cwd} onClose={() => setPath(null)} /> : null}
    </OpenFile.Provider>
  )
}

function FileSheet({ path, cwd, onClose }: { path: string; cwd?: string; onClose: () => void }) {
  return isOffice(path) ? <DocSheet path={path} cwd={cwd} onClose={onClose} /> : <MediaSheet path={path} cwd={cwd} onClose={onClose} />
}

// docx, pptx, xlsx: penampil /viewer.html di Bima dibuka di WebView dalam sheet, berkas dibaca ulang setiap dibuka.
// Tautan di dalam dokumen dibuka di browser HP, bukan di sheet.
function DocSheet({ path, cwd, onClose }: { path: string; cwd?: string; onClose: () => void }) {
  const c = useClient()
  const [url] = useState(() => c.viewerUrl(path, cwd))
  const base = url.split('#')[0]
  return (
    <Sheet visible onClose={onClose} title={path.split('/').pop() ?? path} scroll={false}>
      <Text style={s.path} selectable numberOfLines={2}>{path}</Text>
      <View style={[s.doc, { height: Dimensions.get('window').height * 0.74 }]}>
        <WebView
          source={{ uri: url }}
          style={{ backgroundColor: C.bg }}
          setBuiltInZoomControls
          setDisplayZoomControls={false}
          onShouldStartLoadWithRequest={r => {
            if (r.url.split('#')[0] === base || r.url.startsWith('blob:') || r.url.startsWith('data:') || r.url === 'about:blank') return true
            void Linking.openURL(r.url)
            return false
          }}
          onOpenWindow={e => void Linking.openURL(e.nativeEvent.targetUrl)}
        />
      </View>
    </Sheet>
  )
}

function MediaSheet({ path, cwd, onClose }: { path: string; cwd?: string; onClose: () => void }) {
  const c = useClient()
  const pdf = isPdf(path)
  const [zoom, setZoom] = useState(false)
  const [img, setImg] = useState<{ uri: string; name: string } | null>(null)
  const [ratio, setRatio] = useState(1)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (pdf) return
    let dead = false
    c.fetchFileData(path, cwd).then(
      r => !dead && setImg(r),
      e => !dead && setErr(e instanceof Error ? e.message : String(e)),
    )
    return () => {
      dead = true
    }
  }, [c, path, cwd, pdf])
  return (
    <Sheet visible onClose={onClose} title={img?.name ?? path.split('/').pop() ?? path}>
      <Text style={s.path} selectable>{path}</Text>
      {pdf ? (
        <Group>
          <Row first last title="Buka PDF di browser" subtitle="PDF dibuka oleh aplikasi pembaca di HP" onPress={() => void Linking.openURL(c.fileUrl(path, cwd))} />
        </Group>
      ) : err ? (
        <Text style={s.err}>{err}</Text>
      ) : !img ? (
        <ActivityIndicator style={{ margin: 24 }} color={C.accent} />
      ) : (
        <Pressable onPress={() => setZoom(true)}>
          <Image
            source={{ uri: img.uri }}
            style={[s.img, { aspectRatio: ratio }]}
            resizeMode="contain"
            onLoad={e => {
              const { width, height } = e.nativeEvent.source
              if (width && height) setRatio(width / height)
            }}
          />
        </Pressable>
      )}
      <ImageZoom uri={zoom && img ? img.uri : null} onClose={() => setZoom(false)} />
    </Sheet>
  )
}

// teks polos dengan path gambar/PDF/dokumen yang bisa diketuk (keluaran tool, perintah)
export function LinkedText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const open = useOpenFile()
  return (
    <Text selectable style={style}>
      {splitPaths(text).map((p, i) =>
        typeof p === 'string' ? p : <Text key={i} style={s.link} onPress={() => open(p.path)}>{p.path}</Text>,
      )}
    </Text>
  )
}

const s = StyleSheet.create({
  path: { color: C.dim, fontSize: 13, marginBottom: 12 },
  img: { width: '100%', borderRadius: 14, backgroundColor: C.code },
  doc: { borderRadius: 14, overflow: 'hidden', backgroundColor: C.bg },
  err: { color: C.err, fontSize: 15, lineHeight: 21, marginVertical: 12 },
  link: { color: C.link, textDecorationLine: 'underline' },
})
