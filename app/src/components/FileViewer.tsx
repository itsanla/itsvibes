import { Fragment, type ReactNode, createContext, useContext, useEffect, useState } from 'react'
import { ActivityIndicator, Dimensions, Image, Linking, Modal, Pressable, type StyleProp, StyleSheet, Text, type TextStyle, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import { client, useClient } from '../lib/client'
import type { Line } from '../lib/codeLines'
import { downloadFile } from '../lib/download'
import { canPreview, isImage, splitPaths } from '../lib/filepaths'
import { C } from '../lib/theme'
import { tokStyle } from './CodeText'
import Icon from './Icon'
import ImageZoom from './ImageZoom'
import EditorSheet from './EditorSheet'
import Sheet from './Sheet'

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

// tombol di bawah path berkas: buka penampil di browser HP, dan unduh ke folder HP (jenis yang dilayani /api/file)
function FileActions({ path, cwd, viewer }: { path: string; cwd?: string; viewer?: string }) {
  const c = useClient()
  const [busy, setBusy] = useState(false)
  const download = () => {
    setBusy(true)
    downloadFile(path, cwd).then(
      name => c.showToast(`${name} tersimpan`),
      e => c.showToast(e instanceof Error ? e.message : String(e)),
    ).finally(() => setBusy(false))
  }
  if (!viewer && !canPreview(path)) return null
  return (
    <View style={s.actions}>
      {viewer ? (
        <Pressable style={s.action} onPress={() => void Linking.openURL(viewer)}>
          <Icon name="external" size={15} color={C.link} />
          <Text style={s.actionText}>Buka di browser</Text>
        </Pressable>
      ) : null}
      {canPreview(path) ? (
        <Pressable style={s.action} onPress={download} disabled={busy}>
          {busy ? <ActivityIndicator size="small" color={C.link} /> : <Icon name="download" size={15} color={C.link} />}
          <Text style={s.actionText}>Unduh</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

// gambar ditampilkan langsung, berkas lain (pdf, Office, kode, teks) lewat penampil /viewer.html
export function FileSheet({ path, cwd, onClose }: { path: string; cwd?: string; onClose: () => void }) {
  return isImage(path) ? <MediaSheet path={path} cwd={cwd} onClose={onClose} /> : <DocSheet path={path} cwd={cwd} onClose={onClose} />
}

// pdf, docx, pptx, xlsx, dan berkas teks: penampil /viewer.html di Bima dibuka di WebView dalam sheet, berkas dibaca ulang setiap dibuka.
// Ketuk halaman pdf/docx/pptx membuka layar penuh (penampil mengirim pesan 'open'); cubit untuk zoom ditangani penampil.
function DocSheet({ path, cwd, onClose }: { path: string; cwd?: string; onClose: () => void }) {
  const c = useClient()
  const [url] = useState(() => c.viewerUrl(path, cwd))
  const [rev, setRev] = useState(0) // naik setelah edit disimpan: penampil dimuat ulang
  const [full, setFull] = useState(false)
  const [edit, setEdit] = useState(false)
  // berkas teks bisa diedit (editor memeriksa sendiri bila berkasnya biner atau terlalu besar)
  const editable = !/\.(pdf|docx|pptx|xlsx|xls)$/i.test(path)
  return (
    <Sheet
      visible
      onClose={onClose}
      title={path.split('/').pop() ?? path}
      scroll={false}
      right={editable ? <Pressable onPress={() => setEdit(true)} hitSlop={12} accessibilityLabel="Edit berkas"><Icon name="pencil" size={22} /></Pressable> : undefined}
    >
      <Text style={s.path} selectable numberOfLines={2}>{path}</Text>
      <FileActions path={path} cwd={cwd} viewer={url} />
      <View style={[s.doc, { height: Dimensions.get('window').height * 0.74 }]}>
        <DocView key={rev} url={url} onMessage={m => m === 'open' && setFull(true)} />
      </View>
      {full ? <DocFull url={c.viewerUrl(path, cwd, true)} onClose={() => setFull(false)} /> : null}
      {edit ? <EditorSheet path={path} onClose={changed => { setEdit(false); if (changed) setRev(r => r + 1) }} /> : null}
    </Sheet>
  )
}

// dokumen layar penuh: cubit untuk zoom, tombol tutup di kiri atas
function DocFull({ url, onClose }: { url: string; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[s.full, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <DocView url={url} onMessage={m => m === 'close' && onClose()} />
        <Pressable onPress={onClose} hitSlop={12} style={[s.close, { top: insets.top + 10 }]} accessibilityLabel="Tutup">
          <Icon name="close" size={26} />
        </Pressable>
      </View>
    </Modal>
  )
}

// Tautan di dalam dokumen dibuka di browser HP, bukan di WebView.
function DocView({ url, onMessage }: { url: string; onMessage: (m: string) => void }) {
  const base = url.split('#')[0]
  return (
    <WebView
      source={{ uri: url }}
      style={{ backgroundColor: C.bg }}
      onMessage={e => onMessage(e.nativeEvent.data)}
      onShouldStartLoadWithRequest={r => {
        if (r.url.split('#')[0] === base || r.url.startsWith('blob:') || r.url.startsWith('data:') || r.url === 'about:blank') return true
        void Linking.openURL(r.url)
        return false
      }}
      onOpenWindow={e => void Linking.openURL(e.nativeEvent.targetUrl)}
    />
  )
}

function MediaSheet({ path, cwd, onClose }: { path: string; cwd?: string; onClose: () => void }) {
  const c = useClient()
  const [zoom, setZoom] = useState(false)
  const [img, setImg] = useState<{ uri: string; name: string } | null>(null)
  const [ratio, setRatio] = useState(1)
  const [err, setErr] = useState('')
  useEffect(() => {
    let dead = false
    c.fetchFileData(path, cwd).then(
      r => !dead && setImg(r),
      e => !dead && setErr(e instanceof Error ? e.message : String(e)),
    )
    return () => {
      dead = true
    }
  }, [c, path, cwd])
  return (
    <Sheet visible onClose={onClose} title={img?.name ?? path.split('/').pop() ?? path}>
      <Text style={s.path} selectable>{path}</Text>
      <FileActions path={path} cwd={cwd} />
      {err ? (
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

// potongan berwarna (perintah, keluaran, JSON) dengan path yang tetap bisa diketuk
export function LinkedLines({ lines, style }: { lines: Line[]; style?: StyleProp<TextStyle> }) {
  const open = useOpenFile()
  return (
    <Text selectable style={style}>
      {lines.map((l, i) => (
        <Fragment key={i}>
          {i ? '\n' : ''}
          {l.map((t, j) => {
            const parts = splitPaths(t.text)
            const body = parts.length === 1 && typeof parts[0] === 'string'
              ? t.text
              : parts.map((p, k) => (typeof p === 'string' ? p : <Text key={k} style={s.link} onPress={() => open(p.path)}>{p.path}</Text>))
            return t.cls || typeof body !== 'string' ? <Text key={j} style={tokStyle(t.cls)}>{body}</Text> : body
          })}
        </Fragment>
      ))}
    </Text>
  )
}

// gambar yang baru ditampilkan disimpan sebentar: daftar percakapan melepas dan memasang ulang barisnya saat digulir
const images = new Map<string, Promise<string>>()
function loadImage(path: string): Promise<string> {
  let p = images.get(path)
  if (!p) {
    p = client.fetchFileData(path).then(r => r.uri)
    p.catch(() => images.delete(path))
    images.set(path, p)
    if (images.size > 6) images.delete(images.keys().next().value!)
  }
  return p
}

// gambar di dalam percakapan. Ukurannya selalu angka pasti, karena bisa berada di dalam Text (Android menolak view tanpa ukuran di sana).
export function InlineImage({ path }: { path: string }) {
  const open = useOpenFile()
  const [uri, setUri] = useState('')
  const [err, setErr] = useState(false)
  const [ratio, setRatio] = useState(1)
  useEffect(() => {
    let dead = false
    loadImage(path).then(u => !dead && setUri(u), () => !dead && setErr(true))
    return () => {
      dead = true
    }
  }, [path])
  if (err) return <Text style={s.link} onPress={() => open(path)}>{path}</Text>
  const width = Math.min(320, Dimensions.get('window').width - 48)
  return (
    <Pressable onPress={() => open(path)} accessibilityLabel="Lihat gambar" style={[s.inline, { width, height: Math.round(width / ratio) }]}>
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: '100%', height: '100%' }}
          resizeMode="contain"
          onLoad={e => {
            const size = e.nativeEvent.source
            if (size?.width && size.height) setRatio(size.width / size.height)
          }}
        />
      ) : <ActivityIndicator color={C.accent} />}
    </Pressable>
  )
}

const s = StyleSheet.create({
  inline: { borderRadius: 12, overflow: 'hidden', backgroundColor: C.code, justifyContent: 'center', marginVertical: 6 },
  path: { color: C.dim, fontSize: 13, marginBottom: 12 },
  img: { width: '100%', borderRadius: 14, backgroundColor: C.code },
  doc: { borderRadius: 14, overflow: 'hidden', backgroundColor: C.bg },
  full: { flex: 1, backgroundColor: '#1a1a1a' },
  close: { position: 'absolute', left: 14, width: 44, height: 44, borderRadius: 22, backgroundColor: '#000a', alignItems: 'center', justifyContent: 'center' },
  err: { color: C.err, fontSize: 15, lineHeight: 21, marginVertical: 12 },
  link: { color: C.link, textDecorationLine: 'underline' },
  actions: { flexDirection: 'row', gap: 18, marginTop: -4, marginBottom: 12 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionText: { color: C.link, fontSize: 14, fontWeight: '600' },
})
