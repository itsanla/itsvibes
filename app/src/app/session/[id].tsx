import * as Clipboard from 'expo-clipboard'
import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { ChatItem } from '../../../../shared/protocol'
import { AgentSheet } from '../../components/AgentBadge'
import { AttachSheet, useAttachments } from '../../components/Attachments'
import { useDraftText } from '../../lib/drafts'
import { drawer, lastSession } from '../../lib/drawer'
import ChatRow from '../../components/ChatRow'
import { FileViewerProvider } from '../../components/FileViewer'
import SessionBadges, { CompactBar, WorkingRow } from '../../components/SessionBadges'
import Composer from '../../components/Composer'
import Icon, { ContextRing } from '../../components/Icon'
import Markdown from '../../components/Markdown'
import ModelSheet, { modelLabel } from '../../components/ModelSheet'
import ProjectSheet from '../../components/ProjectSheet'
import RequestCard from '../../components/RequestCard'
import Sheet, { Group, Row, SectionLabel } from '../../components/Sheet'
import ToolGroup from '../../components/ToolGroup'
import UsageSheet from '../../components/UsageSheet'
import { useClient } from '../../lib/client'
import { COLUMN, useWide } from '../../lib/layout'
import { MODES, STATUS, liveLine } from '../../lib/format'
import { modelsFor } from '../../lib/models'
import { useProjects } from '../../lib/projects'
import { recordPrompt } from '../../lib/promptHistory'
import { openCode } from '../../lib/side'
import { browserActive } from '../../lib/tools'
import { useSendGuard } from '../../lib/useSendGuard'
import { C } from '../../lib/theme'

type Tool = Extract<ChatItem, { k: 'tool' }>
type ToolResult = Extract<ChatItem, { k: 'tool_result' }>
type Node = { kind: 'tools'; tools: Tool[] } | { kind: 'item'; item: ChatItem }
const EMPTY: ChatItem[] = []

// Baris 'tool' berurutan dikelompokkan jadi satu ringkasan ("3 perintah dijalankan") yang membuka
// linimasa di bottom sheet saat diketuk, seperti aplikasi Claude. 'tool_result' tidak dirender
// langsung, hasilnya ditempel ke langkah tool-nya lewat peta `results`.
function groupItems(items: ChatItem[]): Node[] {
  const nodes: Node[] = []
  for (const it of items) {
    if (it.k === 'tool_result') continue
    if (it.k === 'tool') {
      const last = nodes[nodes.length - 1]
      if (last?.kind === 'tools') last.tools.push(it)
      else nodes.push({ kind: 'tools', tools: [it] })
    } else {
      nodes.push({ kind: 'item', item: it })
    }
  }
  return nodes
}

export default function SessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const c = useClient()
  const insets = useSafeAreaInsets()
  const wide = useWide()
  const [text, setText] = useDraftText(id)
  const [menu, setMenu] = useState(false)
  const [modelOpen, setModelOpen] = useState(false)
  const [usageOpen, setUsageOpen] = useState(false)
  const [linking, setLinking] = useState(false)
  const [agentsOpen, setAgentsOpen] = useState(false)
  const project = useProjects()[id]
  const [switchTo, setSwitchTo] = useState<string | null>(null) // model yang menunggu konfirmasi ganti saat Claude bekerja
  const att = useAttachments(id)
  // percakapan ini jadi layar awal berikutnya kali aplikasi dibuka (daftar sesi ada di sidebar ☰)
  useEffect(() => {
    if (id) lastSession.set(id)
  }, [id])
  // tombol back Android tidak pernah keluar aplikasi: di percakapan membuka sidebar (sidebar sendiri menutup dengan back)
  useFocusEffect(
    useCallback(() => {
      if (wide) return
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        drawer.open()
        return true
      })
      return () => sub.remove()
    }, [wide]),
  )
  const list = useRef<FlatList<Node>>(null)
  const listHeight = useRef(0)
  const jumping = useRef<{ index: number; depth: number; height: number } | null>(null) // hilang begitu pengguna menggulir sendiri
  const [mark, setMark] = useState<{ session: string; item: string; q: string } | null>(null)
  // sudah menggulir menjauh dari pesan terbaru: posisi baca ditahan walau teks streaming di bawah terus bertambah
  const [away, setAway] = useState(false)

  useEffect(() => {
    if (!id) return
    c.openChat(id)
    return () => c.closeChat(id)
  }, [c, id])

  const chat = c.chats.get(id)
  const run = c.runs.get(id)
  const summary = c.sessions.find(x => x.id === id)
  const status = run?.status ?? summary?.status ?? 'closed'
  const items = chat?.items ?? EMPTY
  const usage = c.usage.get(id)

  const { nodes, results } = useMemo(() => {
    const results = new Map<string, ToolResult>()
    for (const i of items) if (i.k === 'tool_result') results.set(i.toolUseId, i)
    return { nodes: groupItems(items).reverse(), results }
  }, [items])

  // Daftar ini terbalik: viewPosition 1 berarti tepi atas pesan sejajar tepi atas layar. Pesan yang lebih tinggi dari layar
  // digeser lagi sampai perkiraan letak katanya (sebanding dengan posisinya di dalam teks) ada di tengah layar.
  const scrollToJump = useCallback(() => {
    const j = jumping.current
    if (!j) return
    const tall = j.height > listHeight.current * 0.8
    list.current?.scrollToIndex(
      tall ? { index: j.index, viewPosition: 1, viewOffset: j.depth * j.height - listHeight.current / 2, animated: false } : { index: j.index, viewPosition: 0.5, animated: false },
    )
  }, [])
  const onMarkLayout = useCallback((height: number) => {
    if (!jumping.current) return
    jumping.current.height = height
    setTimeout(scrollToJump, 60)
  }, [scrollToJump])

  // lompatan dari pencarian lanjutan: gulir ke pesan yang dituju setelah riwayat dari pesan itu termuat
  useEffect(() => {
    const jump = id ? c.takeJump(id) : null
    if (!jump) return
    const target = jump.target
    const uuid = target.split('-').slice(0, 5).join('-')
    const has = (n: Node, t: string) => (n.kind === 'tools' ? n.tools.some(x => x.id === t) : n.item.id === t)
    let index = nodes.findIndex(n => has(n, target))
    if (index < 0) index = nodes.findIndex(n => (n.kind === 'tools' ? n.tools.some(x => x.id.startsWith(uuid)) : n.item.id.startsWith(uuid)))
    if (index < 0) return
    const node = nodes[index]
    const text = node.kind !== 'tools' && node.item.k === 'assistant' ? node.item.text : ''
    jumping.current = { index, depth: Math.max(0, text.toLowerCase().indexOf(jump.q.toLowerCase())) / (text.length || 1), height: 0 }
    if (node.kind !== 'tools') setTimeout(() => setMark({ session: id!, item: node.item.id, q: jump.q }))
    // baris di luar jendela FlatList baru terukur setelah digulir ke dekatnya, jadi posisinya dibetulkan beberapa kali
    for (const ms of [60, 300, 700, 1200]) setTimeout(scrollToJump, ms)
  }, [c, id, nodes, scrollToJump])

  // menunggu tanpa giliran berjalan = izin dari sub-agent latar: tidak ada yang bisa dihentikan, pesan boleh langsung dikirim
  const busy = status === 'running' || status === 'starting' || (status === 'waiting' && !!run?.turnSince)
  const st = STATUS[status]

  // daftar sub-agent dari disk, supaya sesi yang tidak berjalan (atau baru direstart) tetap menampilkan riwayat sub-agent
  useEffect(() => {
    if (id) c.requestAgents(id)
  }, [c, id, status])

  const guard = useSendGuard()
  const canSend = (!!text.trim() || att.items.length > 0) && !guard.sending
  const send = () => {
    if (!canSend || !id) return
    const t = text.trim()
    void guard.run(`${t}|${att.items.map(a => a.uri).join()}`, async ref => {
      await c.send(t, { sessionId: id, images: att.items, ref })
      recordPrompt(t)
      setText('')
      att.clear()
    })
  }
  const openMenu = () => setMenu(true)
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState('')
  const startRename = () => {
    setMenu(false)
    setDraft(summary?.title ?? '')
    setRenaming(true)
  }
  const saveRename = () => {
    const t = draft.trim()
    setRenaming(false)
    if (t && t !== summary?.title) c.rename(id, t)
  }
  const openModel = () => {
    c.requestModels()
    setModelOpen(true)
  }
  const openUsage = () => {
    c.requestUsage(id)
    setUsageOpen(true)
  }

  return (
    <FileViewerProvider cwd={summary?.cwd}>
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[s.header, { paddingTop: insets.top + 6 }]}>
        {wide ? null : (
          <Pressable onPress={() => drawer.open()} hitSlop={12} style={s.back}>
            <Icon name="menu" size={24} />
          </Pressable>
        )}
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={1}>{summary?.title ?? 'Sesi'}</Text>
          <Text style={[s.sub, { color: st.color }]} numberOfLines={1}>
            {st.label || 'Tidak berjalan'}{c.conn !== 'online' ? ' · offline' : ''}
          </Text>
        </View>
        {project ? (
          <Pressable onPress={() => openCode(project)} hitSlop={10} style={s.headerBtn} accessibilityLabel={`Buka project sebagai kode: ${project}`}>
            <Icon name="folder" size={21} color={C.accent} />
          </Pressable>
        ) : null}
        <Pressable onPress={openUsage} hitSlop={10} style={[s.headerBtn, s.live]}>
          <Text style={s.liveText} numberOfLines={1}>{liveLine(c.planOf(id), c.tokens.get(id))}</Text>
          <ContextRing percent={usage?.context?.percentage ?? null} />
        </Pressable>
        <Pressable onPress={openMenu} hitSlop={10} style={s.headerBtn}>
          <Icon name="dots" size={22} />
        </Pressable>
      </View>

      {status === 'terminal' ? (
        <View style={s.banner}>
          <Text style={s.bannerText}>Sesi ini sedang terbuka di terminal Bima. Tutup di sana dulu untuk melanjutkan dari HP.</Text>
        </View>
      ) : null}

      <View style={{ flex: 1 }}>
      <FlatList
        ref={list}
        inverted
        data={nodes}
        extraData={mark}
        onLayout={e => { listHeight.current = e.nativeEvent.layout.height }}
        onScrollBeginDrag={() => { jumping.current = null }}
        onScroll={e => {
          const far = e.nativeEvent.contentOffset.y > 80
          if (far !== away) setAway(far)
        }}
        scrollEventThrottle={100}
        maintainVisibleContentPosition={away ? { minIndexForVisible: 0 } : undefined}
        onScrollToIndexFailed={e => {
          // baris belum diukur: geser ke perkiraan posisinya dulu, lalu coba lagi
          list.current?.scrollToOffset({ offset: e.averageItemLength * e.index, animated: false })
          setTimeout(scrollToJump, 120)
        }}
        keyExtractor={n => (n.kind === 'tools' ? n.tools[0].id : n.item.id)}
        renderItem={({ item: node }) =>
          node.kind === 'tools' ? <ToolGroup tools={node.tools} results={results} running={busy} /> : (() => {
            const marked = mark?.session === id && mark.item === node.item.id
            return <ChatRow item={node.item} sessionId={id} showTimes={c.showTimes(id)} mark={marked ? mark.q : undefined} onMarkLayout={marked ? onMarkLayout : undefined} />
          })()
        }
        onEndReached={() => id && c.loadHistory(id, true)}
        onEndReachedThreshold={0.4}
        contentContainerStyle={wide ? COLUMN : undefined}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            {chat?.streaming ? (
              <View style={s.streaming}><Markdown text={chat.streaming} /></View>
            ) : null}
            {(run?.pending ?? []).map(p => (
              <RequestCard key={p.id} req={p} onAnswer={a => c.answer(a)} />
            ))}
            {busy ? <WorkingRow since={run?.turnSince} waiting={!!run?.pending.length} /> : null}
          </View>
        }
        ListFooterComponent={
          chat?.loading ? <ActivityIndicator style={{ margin: 16 }} color={C.accent} /> : chat?.before === null && chat.loaded ? <Text style={s.start}>Awal sesi</Text> : undefined
        }
      />
      {away ? (
        <Pressable
          style={s.latest}
          accessibilityLabel="Ke pesan terbaru"
          onPress={() => {
            jumping.current = null
            list.current?.scrollToOffset({ offset: 0, animated: true })
          }}
        >
          <Icon name="chevronDown" size={22} />
        </Pressable>
      ) : null}
      </View>

      <View style={[{ paddingBottom: insets.bottom + 8, paddingTop: 6 }, wide && COLUMN]}>
        {run?.compactingSince ? <CompactBar since={run.compactingSince} /> : null}
        <SessionBadges sessionId={id} browser={status !== 'closed' && browserActive(items)} shells={run?.shells ?? []} agents={c.sessionAgents(id)} />
        <Composer
          value={text}
          onChangeText={setText}
          onSend={send}
          sending={guard.sending}
          error={guard.error}
          onDismissError={guard.clearError}
          onStop={() => c.interrupt(id)}
          busy={busy}
          canSend={canSend}
          placeholder={status === 'closed' ? 'Kirim pesan untuk melanjutkan sesi ini' : 'Pesan untuk Claude'}
          modelText={modelLabel(run?.model, modelsFor(c.models, run?.source ?? c.settings?.source))}
          effort={run?.effort}
          onOpenModel={openModel}
          attachItems={att.items}
          onRemoveAttach={att.remove}
          onAttach={att.ask}
          attachBusy={att.busy}
        />
      </View>

      <AttachSheet visible={att.picker} onClose={att.closePicker} onPick={att.pick} onPhotos={att.addPhotos} remaining={att.remaining} />

      <ModelSheet
        visible={modelOpen}
        onClose={() => setModelOpen(false)}
        source={run?.source ?? c.settings?.source}
        models={modelsFor(c.models, run?.source ?? c.settings?.source)}
        model={run?.model}
        effort={run?.effort}
        onModel={v => (busy && v !== (run?.model ?? 'default') ? setSwitchTo(v) : c.setModel(id, v))}
        onEffort={v => c.setEffort(id, v)}
      />

      <UsageSheet
        visible={usageOpen}
        onClose={() => setUsageOpen(false)}
        usage={usage}
        loading={c.usageLoading}
        running={busy}
        sessionId={id}
        onRefresh={() => c.requestUsage(id, c.sourceOf(id))}
      />

      <Sheet visible={switchTo !== null} onClose={() => setSwitchTo(null)} title="Ganti model saat Claude bekerja?">
        <Text style={s.hint}>Berpindah model saat eksekusi sedang berjalan tidak disarankan: jawaban yang sedang dibuat bisa terputus dan konteks ditulis ulang ke cache.</Text>
        <Group>
          <Row first title="Tetap ganti" onPress={() => { if (switchTo) c.setModel(id, switchTo); setSwitchTo(null) }} />
          <Row last title="Batal" onPress={() => setSwitchTo(null)} />
        </Group>
      </Sheet>

      <Sheet visible={menu} onClose={() => setMenu(false)} title="Sesi">
        <SectionLabel>Mode izin</SectionLabel>
        {run && run.status !== 'closed' ? (
          <Group>
            {MODES.map((m, i) => (
              <Row
                key={m.mode} title={m.label} subtitle={m.hint} selected={run.mode === m.mode}
                first={i === 0} last={i === MODES.length - 1}
                onPress={() => { c.setMode(id, m.mode); setMenu(false) }}
              />
            ))}
          </Group>
        ) : (
          <Text style={s.hint}>Mode bisa diubah setelah sesi berjalan. Sesi yang dilanjutkan mulai dengan mode terakhir.</Text>
        )}
        <Group>
          <Row first title="Ubah nama sesi" onPress={startRename} />
          {project ? <Row title="Buka project (mode Kode)" subtitle={project} onPress={() => { setMenu(false); openCode(project) }} /> : null}
          <Row title={project ? 'Ubah path project' : 'Hubungkan path project'} onPress={() => { setMenu(false); setLinking(true) }} />
          {c.sessionAgents(id).length ? <Row title={`Sub-agent sesi ini (${c.sessionAgents(id).length})`} onPress={() => { setMenu(false); setAgentsOpen(true) }} /> : null}
          {run && run.status !== 'closed' ? (
            <Row title={<Text style={s.danger}>Hentikan proses sesi ini</Text>} onPress={() => { c.stop(id); setMenu(false) }} />
          ) : null}
          <Row
            title="Salin ID sesi"
            onPress={() => { void Clipboard.setStringAsync(id); c.showToast('ID sesi disalin'); setMenu(false) }}
          />
          <Row
            title="Salin perintah claude --resume"
            onPress={() => { void Clipboard.setStringAsync(`claude --resume ${id}`); c.showToast('Perintah resume disalin'); setMenu(false) }}
          />
          <Row title={c.showTimes(id) ? 'Sembunyikan waktu pesan' : 'Tampilkan waktu pesan'} onPress={() => { c.toggleTimes(id); setMenu(false) }} />
          <Row last title="Muat ulang riwayat" onPress={() => { void c.loadHistory(id); setMenu(false) }} />
        </Group>
      </Sheet>

      <ProjectSheet id={id} current={project} visible={linking} onClose={() => setLinking(false)} />
      <AgentSheet sessionId={id} agents={c.sessionAgents(id)} visible={agentsOpen} onClose={() => setAgentsOpen(false)} />

      <Sheet visible={renaming} onClose={() => setRenaming(false)} title="Ubah nama sesi">
        <TextInput
          style={s.renameInput}
          value={draft}
          onChangeText={setDraft}
          autoFocus
          selectTextOnFocus
          maxLength={120}
          returnKeyType="done"
          onSubmitEditing={saveRename}
          placeholder="Nama sesi"
          placeholderTextColor={C.faint}
        />
        <Group>
          <Row first title="Simpan" onPress={saveRename} />
          <Row last title="Batal" onPress={() => setRenaming(false)} />
        </Group>
      </Sheet>
    </KeyboardAvoidingView>
    </FileViewerProvider>
  )
}

const s = StyleSheet.create({
  latest: { position: 'absolute', right: 16, bottom: 10, width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: C.panel2, borderWidth: 1, borderColor: C.border, elevation: 4 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.bg, paddingHorizontal: 14, paddingBottom: 10 },
  back: { padding: 6 },
  title: { color: C.text, fontSize: 16, fontWeight: '700' },
  renameInput: { color: C.text, fontSize: 16, backgroundColor: C.panel2, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, marginHorizontal: 6, marginBottom: 14 },
  sub: { fontSize: 12, marginTop: 2 },
  headerBtn: { padding: 6 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveText: { color: C.dim, fontSize: 12, fontVariant: ['tabular-nums'] },
  banner: { backgroundColor: '#1d2a3f', padding: 10 },
  bannerText: { color: C.link, fontSize: 13 },
  streaming: { paddingHorizontal: 16, paddingVertical: 4, opacity: 0.9 },
  start: { color: C.faint, textAlign: 'center', fontSize: 12, margin: 14 },
  hint: { color: C.dim, fontSize: 14, marginBottom: 14, lineHeight: 19 },
  danger: { color: C.err, fontSize: 17 },
})
