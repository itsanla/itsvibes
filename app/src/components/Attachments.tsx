import { useFocusEffect } from 'expo-router'
import * as Media from 'expo-media-library/legacy'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { client } from '../lib/client'
import { draftAttachments, loadDraftAttachments, saveDraftAttachments } from '../lib/drafts'
import { type Attachment, MAX_IMAGES, attachFile, attachPhotos, pickDocs, pickImages } from '../lib/images'
import { C } from '../lib/theme'
import Icon from './Icon'
import Sheet, { Group, Row } from './Sheet'

export function useAttachments(draftKey?: string) {
  const [items, setItems] = useState<Attachment[]>(() => (draftKey ? draftAttachments(draftKey) : []))
  const [busy, setBusy] = useState(false)
  const [picker, setPicker] = useState(false)
  const [restored, setRestored] = useState(!draftKey)
  useEffect(() => {
    if (!draftKey) return
    let live = true
    // bila belum ada di memori (aplikasi baru dibuka), ambil dari disk
    const known = draftAttachments(draftKey).length > 0
    void (known ? Promise.resolve([]) : loadDraftAttachments(draftKey)).then(saved => {
      if (!live) return
      if (saved.length) setItems(cur => [...saved, ...cur].slice(0, MAX_IMAGES))
      setRestored(true)
    })
    return () => { live = false }
  }, [draftKey])
  useEffect(() => {
    if (draftKey && restored) saveDraftAttachments(draftKey, items)
  }, [draftKey, restored, items])

  const pick = (source: 'library' | 'camera' | 'file') => {
    setPicker(false)
    setBusy(true)
    ;(source === 'file' ? pickDocs(MAX_IMAGES - items.length) : pickImages(source, MAX_IMAGES - items.length))
      .then(added => setItems(cur => [...cur, ...added].slice(0, MAX_IMAGES)))
      .catch(e => client.showToast(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
  }

  const addPhotos = (list: Photo[]) => {
    setPicker(false)
    setBusy(true)
    attachPhotos(list.slice(0, MAX_IMAGES - items.length))
      .then(added => setItems(cur => [...cur, ...added].slice(0, MAX_IMAGES)))
      .catch(e => client.showToast(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
  }

  const ask = () => {
    if (items.length >= MAX_IMAGES) return client.showToast(`Maksimal ${MAX_IMAGES} foto per pesan`)
    // browser: langsung buka pemilih berkas, kamera tidak relevan di laptop
    if (Platform.OS === 'web') pick('library')
    else setPicker(true)
  }

  // Web: Ctrl+V dengan gambar di clipboard (misalnya tangkapan layar) menambah lampiran, hanya di layar yang aktif
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'web') return
      const onPaste = (e: ClipboardEvent) => {
        const files = Array.from(e.clipboardData?.files ?? []).filter(f => f.type.startsWith('image/'))
        if (!files.length) return
        e.preventDefault()
        Promise.all(files.map(attachFile))
          .then(added => setItems(cur => [...cur, ...added].slice(0, MAX_IMAGES)))
          .catch(err => client.showToast(err instanceof Error ? err.message : String(err)))
      }
      document.addEventListener('paste', onPaste)
      return () => document.removeEventListener('paste', onPaste)
    }, []),
  )

  return {
    items, busy, ask, picker, pick, addPhotos,
    remaining: MAX_IMAGES - items.length,
    closePicker: () => setPicker(false),
    clear: () => setItems([]),
    remove: (uri: string) => setItems(cur => cur.filter(i => i.uri !== uri)),
  }
}

export function AttachButton({ onPress, busy }: { onPress: () => void; busy: boolean }) {
  return (
    <Pressable style={s.btn} onPress={onPress} disabled={busy} hitSlop={6}>
      {busy ? <ActivityIndicator color={C.dim} size="small" /> : <Icon name="plus" size={20} color={C.text} />}
    </Pressable>
  )
}

export function AttachPreview({ items, onRemove }: { items: Attachment[]; onRemove: (uri: string) => void }) {
  if (!items.length) return null
  return (
    <ScrollView horizontal style={s.row} contentContainerStyle={{ gap: 8, paddingHorizontal: 6 }} keyboardShouldPersistTaps="handled">
      {items.map(i => (
        <View key={i.uri}>
          {i.doc ? (
            <View style={[s.thumb, s.doc]}>
              <Icon name="file" size={20} color={C.dim} />
              <Text style={s.docName} numberOfLines={2}>{i.doc.name}</Text>
            </View>
          ) : (
            <Image source={{ uri: i.uri }} style={s.thumb} />
          )}
          <Pressable style={s.remove} onPress={() => onRemove(i.uri)} hitSlop={8}>
            <Icon name="close" size={12} color={C.bg} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  )
}

type Photo = { uri: string; width: number; height: number }
const RECENT = 15 // ditambah ubin kamera = 4 baris x 4

// Foto terbaru dari galeri HP, dimuat saat sheet dibuka. Izin diminta sekali; kalau ditolak, sheet tetap berisi Kamera/Galeri/Berkas.
function useRecentPhotos(visible: boolean) {
  const [photos, setPhotos] = useState<Photo[] | null>(null)
  const [denied, setDenied] = useState(false)
  useEffect(() => {
    if (!visible || Platform.OS === 'web') return
    let live = true
    void (async () => {
      let perm = await Media.getPermissionsAsync(false, ['photo'])
      if (!perm.granted && perm.canAskAgain) perm = await Media.requestPermissionsAsync(false, ['photo'])
      if (!live) return
      if (!perm.granted) return setDenied(true)
      const page = await Media.getAssetsAsync({ first: RECENT, mediaType: Media.MediaType.photo, sortBy: [[Media.SortBy.creationTime, false]] })
      if (!live) return
      setDenied(false)
      setPhotos(page.assets.map(a => ({ uri: a.uri, width: a.width, height: a.height })))
    })().catch(() => live && setDenied(true))
    return () => { live = false }
  }, [visible])
  return { photos, denied }
}

// Sheet Lampirkan seperti aplikasi chat: ubin kamera dan foto terbaru langsung tampil (ketuk untuk memilih beberapa),
// di bawahnya Galeri untuk foto lama dan Berkas untuk dokumen
export function AttachSheet({ visible, onClose, onPick, onPhotos, remaining }: {
  visible: boolean
  onClose: () => void
  onPick: (source: 'camera' | 'library' | 'file') => void
  onPhotos: (list: Photo[]) => void
  remaining: number
}) {
  const { photos, denied } = useRecentPhotos(visible)
  const [sel, setSel] = useState<Photo[]>([])
  const { width } = useWindowDimensions()
  const tile = Math.floor((Math.min(width, 640) - 32 - 3 * 6) / 4)
  const done = (fn: () => void) => {
    setSel([])
    fn()
  }
  const toggle = (p: Photo) => setSel(cur => {
    if (cur.some(x => x.uri === p.uri)) return cur.filter(x => x.uri !== p.uri)
    if (cur.length >= remaining) {
      client.showToast(`Maksimal ${MAX_IMAGES} foto per pesan`)
      return cur
    }
    return [...cur, p]
  })
  return (
    <Sheet visible={visible} onClose={() => done(onClose)} title="Lampirkan">
      <View style={s.grid}>
        <Pressable style={[s.tile, s.cam, { width: tile, height: tile }]} onPress={() => done(() => onPick('camera'))}>
          <Icon name="camera" size={28} color={C.text} />
          <Text style={s.camText}>Kamera</Text>
        </Pressable>
        {(photos ?? []).map(p => {
          const n = sel.findIndex(x => x.uri === p.uri)
          return (
            <Pressable key={p.uri} onPress={() => toggle(p)} style={{ width: tile, height: tile }}>
              <Image source={{ uri: p.uri }} style={[s.tile, { width: tile, height: tile }, n >= 0 && s.picked]} />
              {n >= 0 ? <View style={s.badge}><Text style={s.badgeText}>{n + 1}</Text></View> : null}
            </Pressable>
          )
        })}
        {!photos && !denied && Platform.OS !== 'web' ? <ActivityIndicator color={C.dim} style={{ width: tile, height: tile }} /> : null}
      </View>
      {denied ? <Text style={s.note}>Izin galeri belum diberikan, foto terbaru tidak bisa ditampilkan. Pakai Galeri di bawah.</Text> : null}
      {sel.length ? (
        <Pressable style={s.send} onPress={() => { const list = sel; done(() => onPhotos(list)) }}>
          <Text style={s.sendText}>Lampirkan {sel.length} foto</Text>
        </Pressable>
      ) : null}
      <Group>
        <Row first title="Galeri" subtitle="Foto lainnya" onPress={() => done(() => onPick('library'))} right={<Icon name="image" size={22} color={C.dim} />} />
        <Row last title="Berkas (PDF, Excel, Word, PPT)" onPress={() => done(() => onPick('file'))} right={<Icon name="file" size={22} color={C.dim} />} />
      </Group>
    </Sheet>
  )
}

const s = StyleSheet.create({
  btn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  row: { flexGrow: 0, paddingTop: 4, paddingBottom: 6 },
  thumb: { width: 64, height: 64, borderRadius: 8, backgroundColor: C.panel2 },
  doc: { alignItems: 'center', justifyContent: 'center', padding: 4, gap: 2 },
  docName: { color: C.dim, fontSize: 9, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  tile: { borderRadius: 10, backgroundColor: C.panel2 },
  cam: { alignItems: 'center', justifyContent: 'center', gap: 4 },
  camText: { color: C.dim, fontSize: 12 },
  picked: { borderWidth: 3, borderColor: C.accent },
  badge: { position: 'absolute', top: 6, right: 6, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: C.bg, fontSize: 12, fontWeight: '800' },
  note: { color: C.dim, fontSize: 13, marginBottom: 12, marginHorizontal: 4 },
  send: { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginBottom: 12 },
  sendText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  remove: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: C.err, alignItems: 'center', justifyContent: 'center' },
})
