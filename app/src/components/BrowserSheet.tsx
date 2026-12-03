import { useEffect, useState } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { useClient } from '../lib/client'
import { C } from '../lib/theme'
import Icon from './Icon'
import WebModal from './WebModal'

// Layar browser bersama (Chromium di Bima yang dipakai Claude) di dalam aplikasi: halaman web /browser di WebView layar penuh,
// token ikut lewat fragmen. Geser untuk menggulir, ketuk untuk klik, tombol keyboard untuk mengetik.
export default function BrowserSheet({ sessionId, onClose }: { sessionId?: string; onClose: () => void }) {
  const c = useClient()
  const [url] = useState(() => c.browserUrl(sessionId))
  return <WebModal url={url} title="Browser" subtitle="Chromium di Bima" onClose={onClose} />
}

// Kartu di langkah tool browser: jepretan layar diperbarui selama Claude memakainya; ketuk untuk membuka layar browser
export function BrowserCard({ sessionId, busy, last }: { sessionId?: string; busy: boolean; last: string }) {
  const c = useClient()
  const [src, setSrc] = useState('')
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!busy) return
    let stop = false
    const tick = async () => {
      try {
        const r = await fetch(`${c.url}/api/browser/snapshot`, { headers: { authorization: `Bearer ${c.token}` } })
        if (!r.ok || stop) return
        const blob = await r.blob()
        const uri = await new Promise<string>((resolve, reject) => {
          const fr = new FileReader()
          fr.onload = () => resolve(String(fr.result))
          fr.onerror = () => reject(new Error('jepretan rusak'))
          fr.readAsDataURL(blob)
        })
        if (!stop) setSrc(uri)
      } catch {
        // pratinjau dilewati sekali
      }
    }
    void tick()
    const iv = setInterval(() => void tick(), 1200)
    return () => {
      stop = true
      clearInterval(iv)
    }
  }, [busy, c.url, c.token])
  return (
    <>
      <Pressable style={[s.card, busy && s.live]} onPress={() => setOpen(true)}>
        {busy && src ? <Image source={{ uri: src }} style={s.img} resizeMode="cover" fadeDuration={0} /> : null}
        <View style={s.bar}>
          <Icon name="globe" size={16} color={C.dim} />
          <Text style={s.title}>{busy ? 'Browser sedang dipakai' : 'Browser'}</Text>
          <Text style={s.last} numberOfLines={1}>{last}</Text>
          {busy ? <View style={s.dot} /> : null}
          <Icon name="external" size={15} color={C.dim} />
        </View>
      </Pressable>
      {open ? <BrowserSheet sessionId={sessionId} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

const s = StyleSheet.create({
  card: { marginHorizontal: 14, marginVertical: 4, borderRadius: 14, overflow: 'hidden', backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  live: { borderColor: C.accent },
  img: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#fff' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  title: { color: C.text, fontSize: 14, fontWeight: '700' },
  last: { flex: 1, color: C.dim, fontSize: 13 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.ok },
})
