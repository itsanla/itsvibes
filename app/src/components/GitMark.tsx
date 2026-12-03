import { StyleSheet, Text, View } from 'react-native'
import { C } from '../lib/theme'

// tanda status git di baris berkas, tampilan ala VS Code: U = belum dilacak, ! = konflik, titik = ada perubahan di dalamnya
const GIT_COLOR: Record<string, string> = { M: C.warn, A: C.ok, D: C.err, R: C.blue, U: C.err, '?': C.ok }

export default function GitMark({ code }: { code?: string }) {
  if (!code) return null
  if (code === '*') return <View style={s.dot} />
  return <Text style={[s.mark, { color: GIT_COLOR[code] ?? C.dim }]}>{code === '?' ? 'U' : code === 'U' ? '!' : code}</Text>
}

const s = StyleSheet.create({
  mark: { fontSize: 12, fontWeight: '700', minWidth: 12, textAlign: 'center' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.warn, marginHorizontal: 3 },
})
