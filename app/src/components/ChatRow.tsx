import * as Clipboard from 'expo-clipboard'
import { memo, useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native'
import type { ChatItem } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { fullTime } from '../lib/format'
import { C } from '../lib/theme'
import ImageZoom from './ImageZoom'
import Markdown from './Markdown'
import Sheet, { Group, Row } from './Sheet'

// Pesan Claude, pesan pengguna, blok berpikir, dan catatan sistem. Langkah tool (kind 'tool' /
// 'tool_result') dirender terpisah lewat ToolGroup, jadi tidak muncul di sini.
// gambar yang diunggah ke satu pesan, diambil lagi dari riwayat sesi di Bima; ketuk untuk memperbesar, ketuk lagi untuk layar penuh
function UserImages({ sessionId, uuid, count }: { sessionId: string; uuid: string; count: number }) {
  const c = useClient()
  const [uris, setUris] = useState<string[] | null>(null)
  const [big, setBig] = useState<string | null>(null)
  const [zoom, setZoom] = useState(false)
  const [ratio, setRatio] = useState(1)
  useEffect(() => {
    let dead = false
    c.userImages(sessionId, uuid).then(u => !dead && setUris(u), () => !dead && setUris([]))
    return () => {
      dead = true
    }
  }, [c, sessionId, uuid])
  if (uris && !uris.length) return <Text style={s.note}>{count} gambar</Text>
  return (
    <>
      <View style={s.thumbs}>
        {(uris ?? Array.from({ length: count }, () => '')).map((u, i) => u ? (
          <Pressable key={i} onPress={() => { setRatio(1); setBig(u) }} style={s.thumb}>
            <Image source={{ uri: u }} style={s.thumbImg} />
          </Pressable>
        ) : (
          <View key={i} style={[s.thumb, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator size="small" color={C.accent} /></View>
        ))}
      </View>
      <Sheet visible={big !== null} onClose={() => { setZoom(false); setBig(null) }} title="Gambar">
        {big ? (
          <Pressable onPress={() => setZoom(true)}>
            <Image
              source={{ uri: big }}
              style={[s.big, { aspectRatio: ratio }]}
              resizeMode="contain"
              onLoad={e => {
                const { width, height } = e.nativeEvent.source
                if (width && height) setRatio(width / height)
              }}
            />
          </Pressable>
        ) : null}
        <ImageZoom uri={zoom ? big : null} onClose={() => setZoom(false)} />
      </Sheet>
    </>
  )
}

// Teks tidak memakai `selectable` bawaan: di dalam FlatList terbalik (inverted) pemilihan teks Android menggeser layar.
// Tekan lama membuka lembar berisi teksnya (di luar daftar terbalik), dengan tombol salin semua dan pilihan sebagian.
function CopySheet({ text, onClose }: { text: string | null; onClose: () => void }) {
  const c = useClient()
  return (
    <Sheet visible={text !== null} onClose={onClose} title="Salin teks">
      <Group>
        <Row
          first last title="Salin semua"
          onPress={() => { void Clipboard.setStringAsync(text ?? ''); c.showToast('Teks disalin'); onClose() }}
        />
      </Group>
      <Text selectable style={s.pick}>{text}</Text>
    </Sheet>
  )
}

// ketuk pesan menampilkan atau menyembunyikan waktunya; tekan lama membuka lembar salin
function ChatRow({ item, sessionId, showTimes, mark, onMarkLayout }: { item: ChatItem; sessionId: string; showTimes?: boolean; mark?: string; onMarkLayout?: (height: number) => void }) {
  const [open, setOpen] = useState(false)
  const [copy, setCopy] = useState<string | null>(null)
  const [own, setOwn] = useState(false)
  const toggleTime = useCallback(() => setOwn(v => !v), [])
  const text = 'text' in item ? item.text : ''
  const copyText = useCallback((t?: string) => setCopy(t ?? text), [text])
  const time = (own || showTimes) && 'ts' in item ? <Text style={[s.time, item.k === 'user' && { textAlign: 'right' }]}>{fullTime(item.ts)}</Text> : null
  switch (item.k) {
    case 'user':
      return (
        <Pressable style={[s.row, s.right]} onPress={() => setOwn(v => !v)} onLongPress={() => item.text && setCopy(item.text)} delayLongPress={350}>
          <View style={s.userBubble}>
            <Text style={s.text}>{item.text}</Text>
            {item.images ? <UserImages sessionId={sessionId} uuid={item.id} count={item.images} /> : null}
          </View>
          {time}
          <CopySheet text={copy} onClose={() => setCopy(null)} />
        </Pressable>
      )
    case 'assistant':
      return (
        <Pressable style={s.row} onLayout={onMarkLayout && (e => onMarkLayout(e.nativeEvent.layout.height))} onPress={toggleTime} onLongPress={() => copyText()} delayLongPress={350}>
          <View style={s.assistant}>
            <Markdown text={item.text} mark={mark} onPress={toggleTime} onLongPress={copyText} />
          </View>
          {time}
          <CopySheet text={copy} onClose={() => setCopy(null)} />
        </Pressable>
      )
    case 'thinking':
      return (
        <Pressable onPress={() => setOpen(!open)} style={s.row}>
          <Text style={s.thinking} numberOfLines={open ? undefined : 1}>
            {open ? item.text : `Berpikir: ${item.text.replace(/\s+/g, ' ')}`}
          </Text>
        </Pressable>
      )
    case 'system':
      return (
        <View style={[s.row, { alignItems: 'center' }]}>
          <Text style={s.system}>{item.text}</Text>
        </View>
      )
    case 'tool':
    case 'tool_result':
      return null
  }
}

export default memo(ChatRow)

const s = StyleSheet.create({
  row: { paddingHorizontal: 14, paddingVertical: 4 },
  right: { alignItems: 'flex-end' },
  userBubble: { backgroundColor: C.user, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, maxWidth: '88%' },
  assistant: { paddingHorizontal: 2 },
  text: { color: C.text, fontSize: 15, lineHeight: 21 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  thumb: { width: 84, height: 84, borderRadius: 12, overflow: 'hidden', backgroundColor: C.code },
  thumbImg: { width: '100%', height: '100%' },
  big: { width: '100%', borderRadius: 14, backgroundColor: C.code },
  pick: { color: C.text, fontSize: 15, lineHeight: 22, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24 },
  time: { color: C.faint, fontSize: 11.5, marginTop: 4 },
  note: { color: C.dim, fontSize: 12, marginTop: 4 },
  thinking: { color: C.faint, fontStyle: 'italic', fontSize: 13 },
  system: { color: C.faint, fontSize: 12, textAlign: 'center' },
})
