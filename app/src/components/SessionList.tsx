import { router } from 'expo-router'
import { useMemo, useState } from 'react'
import { FlatList, Pressable, RefreshControl, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { SessionSummary } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { drawer } from '../lib/drawer'
import { STATUS, sessionSub } from '../lib/format'
import { C } from '../lib/theme'
import Icon from './Icon'
import Sheet, { Group, Row as SheetRow } from './Sheet'

// sesi yang sedang bekerja atau terbuka di terminal tidak bisa dipilih untuk dihapus
const locked = (s: SessionSummary) => s.pending > 0 || s.status === 'running' || s.status === 'starting' || s.status === 'waiting' || s.status === 'terminal'
function bucket(ms: number): string {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const day = 86_400_000
  if (ms >= today.getTime()) return 'Hari ini'
  if (ms >= today.getTime() - day) return 'Kemarin'
  if (ms >= today.getTime() - 7 * day) return '7 hari terakhir'
  if (ms >= today.getTime() - 30 * day) return 'Lebih dari seminggu lalu'
  return 'Lebih dari sebulan lalu'
}
// judul grup seperti di sidebar web: "Perlu jawaban", "Berjalan", lalu per tanggal
const groupOf = (s: SessionSummary) => (s.pending > 0 || s.status === 'waiting' ? 'Perlu jawaban' : s.status === 'running' || s.status === 'starting' ? 'Berjalan' : bucket(s.lastAt ?? s.mtime))
type Entry = { head: string } | SessionSummary
const rank = (s: SessionSummary) => (s.pending > 0 || s.status === 'waiting' ? 0 : s.status === 'running' || s.status === 'starting' ? 1 : 2)

// Daftar semua sesi dengan pencarian. Dipakai sebagai layar utama di HP dan sebagai sidebar di browser lebar.
export default function SessionList({ activeId, fab }: { activeId?: string; fab?: boolean }) {
  const c = useClient()
  const insets = useSafeAreaInsets()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<string> | null>(null) // null = bukan mode pilih
  const [confirm, setConfirm] = useState(false)
  const [renaming, setRenaming] = useState<SessionSummary | null>(null)
  const [draft, setDraft] = useState('')
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return c.sessions
      .filter(s => !needle || s.title.toLowerCase().includes(needle) || s.cwd.toLowerCase().includes(needle))
      .sort((a, b) => rank(a) - rank(b) || (b.lastAt ?? b.mtime) - (a.lastAt ?? a.mtime))
  }, [c.sessions, q])

  const rows = useMemo(() => {
    const out: Entry[] = []
    let last = ''
    for (const x of list) {
      const g = groupOf(x)
      if (g !== last) out.push({ head: g })
      last = g
      out.push(x)
    }
    return out
  }, [list])

  const toggle = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }
  const one = picked?.size === 1 ? c.sessions.find(x => picked.has(x.id)) : undefined
  const saveRename = () => {
    const t = draft.trim()
    if (renaming && t && t !== renaming.title) c.rename(renaming.id, t)
    setRenaming(null)
    setPicked(null)
  }
  const free = list.filter(x => !locked(x))
  const allPicked = !!picked && free.length > 0 && picked.size === free.length

  return (
    <View style={{ flex: 1 }}>
      {c.conn === 'unauthorized' ? (
        <Pressable style={s.banner} onPress={() => router.push('/pair')}>
          <Text style={s.bannerText}>Token perangkat ini tidak berlaku lagi. Ketuk untuk pairing ulang.</Text>
        </Pressable>
      ) : null}
      <TextInput style={s.search} placeholder="Cari sesi atau folder" placeholderTextColor={C.faint} value={q} onChangeText={setQ} />
      <Pressable style={s.adv} hitSlop={6} onPress={() => { drawer.close(); router.push('/search') }}>
        <Icon name="search" size={14} color={C.dim} />
        <Text style={s.advText}>Pencarian lanjutan di isi sesi</Text>
      </Pressable>
      {picked ? (
        <View style={s.bulk}>
          <Text style={s.bulkCount}>{picked.size} dipilih</Text>
          {one ? <Pressable hitSlop={8} onPress={() => { setDraft(one.title); setRenaming(one) }}><Text style={s.bulkBtn}>Ubah nama</Text></Pressable> : null}
          <Pressable hitSlop={8} onPress={() => setPicked(allPicked ? new Set() : new Set(free.map(x => x.id)))}><Text style={s.bulkBtn}>{allPicked ? 'Batal semua' : 'Semua'}</Text></Pressable>
          <Pressable hitSlop={8} disabled={!picked.size} onPress={() => setConfirm(true)}><Text style={[s.bulkBtn, { color: C.err, opacity: picked.size ? 1 : 0.4 }]}>Hapus</Text></Pressable>
          <Pressable hitSlop={8} onPress={() => setPicked(null)}><Text style={s.bulkBtn}>Selesai</Text></Pressable>
        </View>
      ) : null}
      <FlatList
        data={rows}
        keyExtractor={x => ('head' in x ? `h:${x.head}` : x.id)}
        refreshControl={<RefreshControl refreshing={c.sessionsLoading} onRefresh={() => c.refreshSessions()} tintColor={C.accent} colors={[C.accent]} />}
        contentContainerStyle={{ paddingBottom: insets.bottom + (fab ? 96 : 16) }}
        renderItem={({ item }) => 'head' in item ? <Text style={s.group}>{item.head}</Text> : (
          <Row
            s={item}
            active={item.id === activeId}
            picked={picked ? picked.has(item.id) : undefined}
            onToggle={() => toggle(item.id)}
            onLong={() => !locked(item) && setPicked(new Set([item.id]))}
          />
        )}
        ListEmptyComponent={c.sessionsLoading ? undefined : <Text style={s.empty}>Belum ada sesi.</Text>}
        ListFooterComponent={
          <View style={s.footer}>
            <Text style={s.footerText}>Tampilkan sesi otomatis (Hermes, claude -p)</Text>
            <Switch value={c.showAutomated} onValueChange={v => c.setShowAutomated(v)} />
          </View>
        }
      />
      <Sheet visible={confirm} onClose={() => setConfirm(false)} title={`Hapus ${picked?.size ?? 0} sesi?`}>
        <Text style={s.confirm}>Berkas JSONL sesi ini dihapus permanen dari ~/.claude di Bima dan tidak bisa dikembalikan.</Text>
        <Group>
          <SheetRow
            first
            title={<Text style={s.danger}>Hapus permanen</Text>}
            onPress={() => {
              c.deleteSessions([...(picked ?? [])])
              setConfirm(false)
              setPicked(null)
            }}
          />
          <SheetRow last title="Batal" onPress={() => setConfirm(false)} />
        </Group>
      </Sheet>
      <Sheet visible={!!renaming} onClose={() => setRenaming(null)} title="Ubah nama sesi">
        <TextInput style={s.rename} value={draft} onChangeText={setDraft} autoFocus selectTextOnFocus maxLength={120} returnKeyType="done" onSubmitEditing={saveRename} placeholder="Nama sesi" placeholderTextColor={C.faint} />
        <Group>
          <SheetRow first title="Simpan" onPress={saveRename} />
          <SheetRow last title="Batal" onPress={() => setRenaming(null)} />
        </Group>
      </Sheet>
      {fab && !picked ? (
        <Pressable style={[s.fab, { bottom: insets.bottom + 24 }]} onPress={() => router.push('/new')}>
          <Text style={s.fabText}>+</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

function Row({ s: x, active, picked, onToggle, onLong }: {
  s: SessionSummary; active: boolean; picked?: boolean; onToggle: () => void; onLong: () => void
}) {
  const st = STATUS[x.status]
  return (
    <Pressable
      style={({ pressed }) => [s.row, active && s.rowActive, pressed && { backgroundColor: C.panel }, picked !== undefined && locked(x) && { opacity: 0.45 }]}
      disabled={picked !== undefined && locked(x)}
      onLongPress={onLong}
      onPress={() => {
        if (picked !== undefined) return onToggle()
        drawer.close()
        router.replace(`/session/${x.id}`)
      }}
    >
      {picked !== undefined ? (
        <View style={[s.check, picked && s.checkOn]}>{picked ? <Icon name="check" size={15} color={C.bg} strokeWidth={3} /> : null}</View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{x.title}</Text>
        <Text style={s.rowSub} numberOfLines={1}>
          {sessionSub(x)}
        </Text>
      </View>
      {x.pending > 0 ? (
        <View style={s.badge}><Text style={s.badgeText}>{x.pending}</Text></View>
      ) : st.label ? (
        <Text style={[s.status, { color: st.color }]}>{st.label}</Text>
      ) : null}
    </Pressable>
  )
}

const s = StyleSheet.create({
  bulk: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 10, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: C.panel2 },
  bulkCount: { color: C.dim, fontSize: 14, flex: 1 },
  bulkBtn: { color: C.text, fontSize: 14, fontWeight: '600' },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: C.faint, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: C.accent, borderColor: C.accent },
  rename: { color: C.text, fontSize: 16, backgroundColor: C.panel2, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, marginHorizontal: 6, marginBottom: 14 },
  confirm: { color: C.dim, fontSize: 14, lineHeight: 20, marginBottom: 14, marginHorizontal: 6 },
  danger: { color: C.err, fontSize: 17 },
  group: { color: C.faint, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 },
  adv: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginHorizontal: 16, marginTop: -2, marginBottom: 8, paddingVertical: 4 },
  advText: { color: C.dim, fontSize: 13 },
  banner: { backgroundColor: '#3a1f1f', padding: 12 },
  bannerText: { color: C.err },
  search: { color: C.text, backgroundColor: C.panel, margin: 10, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderBottomColor: C.border, borderBottomWidth: StyleSheet.hairlineWidth, gap: 10, borderLeftWidth: 3, borderLeftColor: 'transparent' },
  rowActive: { backgroundColor: C.panel2, borderLeftColor: C.accent },
  rowTitle: { color: C.text, fontSize: 15, fontWeight: '600' },
  rowSub: { color: C.dim, fontSize: 12, marginTop: 3 },
  status: { fontSize: 12, fontWeight: '600' },
  badge: { backgroundColor: C.warn, borderRadius: 11, minWidth: 22, height: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  badgeText: { color: '#0f1115', fontWeight: '800', fontSize: 12 },
  empty: { color: C.dim, textAlign: 'center', marginTop: 40 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14 },
  footerText: { color: C.dim, fontSize: 13, flex: 1 },
  fab: { position: 'absolute', right: 20, width: 58, height: 58, borderRadius: 29, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', elevation: 6 },
  fabText: { color: '#0f1115', fontSize: 30, fontWeight: '700', marginTop: -2 },
})
