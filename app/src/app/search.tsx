import { router } from 'expo-router'
import { useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { SearchResult, SearchSession } from '../../../shared/protocol'
import Icon from '../components/Icon'
import { useClient } from '../lib/client'
import { KIND_LABEL, byDay, clock, splitMatch } from '../lib/search'
import { C } from '../lib/theme'

// Pencarian lanjutan (HP): kata di isi semua sesi. Hasil per sesi lalu per tanggal; ketuk satu pesan untuk membuka sesinya
// tepat di pesan itu.
export default function SearchScreen() {
  const c = useClient()
  const insets = useSafeAreaInsets()
  const [q, setQ] = useState('')
  const [res, setRes] = useState<SearchResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const run = () => {
    const term = q.trim()
    if (term.length < 2) return setErr('Kata kunci minimal 2 huruf')
    setErr('')
    setBusy(true)
    c.search(term).then(setRes, e => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false))
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={s.bar}>
        <TextInput
          style={s.input}
          placeholder="Cari di isi semua sesi"
          placeholderTextColor={C.faint}
          value={q}
          onChangeText={setQ}
          onSubmitEditing={run}
          returnKeyType="search"
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Pressable style={s.go} onPress={run} disabled={busy}>
          {busy ? <ActivityIndicator size="small" color={C.bg} /> : <Text style={s.goText}>Cari</Text>}
        </Pressable>
      </View>
      <FlatList
        data={res?.sessions ?? []}
        keyExtractor={x => x.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
        ListHeaderComponent={
          <Text style={[s.note, err ? { color: C.err } : null]}>
            {err || (res
              ? `${res.total ? `"${res.q}" muncul ${res.total} kali di ${res.sessions.length} sesi` : `"${res.q}" tidak ditemukan`} · ${(res.ms / 1000).toFixed(1)} dtk${res.truncated ? ' · hasil dipotong' : ''}`
              : 'Mencari di pesan kamu, jawaban Claude, serta input dan hasil tool di semua sesi.')}
          </Text>
        }
        renderItem={({ item }) => <SessionHits s={item} q={res?.q ?? ''} />}
      />
    </View>
  )
}

function SessionHits({ s: x, q }: { s: SearchSession; q: string }) {
  const c = useClient()
  const days = useMemo(() => byDay(x.hits), [x.hits])
  const [open, setOpen] = useState<string | null>(null)
  return (
    <View style={s.card}>
      <View style={s.head}>
        <Text style={s.title} numberOfLines={1}>{x.title}</Text>
        <Text style={s.count}>{x.count} kali</Text>
      </View>
      {days.map(d => (
        <View key={d.day}>
          <Pressable style={s.day} onPress={() => setOpen(open === d.day ? null : d.day)}>
            <Icon name={open === d.day ? 'chevronDown' : 'chevronRight'} size={15} color={C.dim} />
            <Text style={s.dayText}>{d.day}</Text>
            <Text style={s.dayCount}>{d.count} kali</Text>
          </Pressable>
          {open === d.day
            ? d.hits.map(h => (
                <Pressable
                  key={h.target + h.offset}
                  style={({ pressed }) => [s.hit, pressed && { backgroundColor: C.panel2 }]}
                  onPress={() => {
                    c.jumpTo(x.id, h.offset, h.target, q)
                    router.replace(`/session/${x.id}`)
                  }}
                >
                  <Text style={s.hitMeta}>{clock(h.ts)} · {KIND_LABEL[h.kind]}{h.count > 1 ? ` · ${h.count}×` : ''}</Text>
                  <Text style={s.hitText} numberOfLines={4}>
                    {splitMatch(h.snippet, q).map((p, i) => (i % 2 ? <Text key={i} style={s.mark}>{p}</Text> : p))}
                  </Text>
                </Pressable>
              ))
            : null}
        </View>
      ))}
    </View>
  )
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 },
  input: { flex: 1, backgroundColor: C.panel2, color: C.text, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16 },
  go: { backgroundColor: C.accent, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 11, minWidth: 64, alignItems: 'center' },
  goText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  note: { color: C.dim, fontSize: 13, paddingHorizontal: 16, paddingBottom: 6 },
  card: { marginHorizontal: 12, marginTop: 10, borderRadius: 14, backgroundColor: C.panel, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  title: { flex: 1, color: C.text, fontSize: 15, fontWeight: '700' },
  count: { color: C.accent, fontWeight: '700', fontSize: 13 },
  day: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  dayText: { flex: 1, color: C.text, fontSize: 14 },
  dayCount: { color: C.dim, fontSize: 13 },
  hit: { paddingLeft: 37, paddingRight: 14, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  hitMeta: { color: C.faint, fontSize: 11.5, marginBottom: 2 },
  hitText: { color: C.dim, fontSize: 13.5, lineHeight: 19 },
  mark: { color: C.text, backgroundColor: '#e8a05840', fontWeight: '700' },
})
