import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import type { AgentInfo, ChatItem } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { C } from '../lib/theme'
import ChatRow from './ChatRow'
import Icon from './Icon'
import Sheet from './Sheet'
import ToolGroup from './ToolGroup'

type Tool = Extract<ChatItem, { k: 'tool' }>
type ToolResult = Extract<ChatItem, { k: 'tool_result' }>
type Node = { kind: 'tools'; tools: Tool[] } | { kind: 'item'; item: ChatItem }

const label = (a: AgentInfo) => (a.status === 'running' ? 'berjalan' : a.status === 'error' ? 'gagal' : a.status === 'stopped' ? 'dihentikan' : 'selesai')

// Lencana sub-agent: ketuk untuk daftar sub-agent sesi ini, ketuk salah satu untuk melihat percakapan eksekusinya.
export default function AgentBadge({ sessionId, agents }: { sessionId: string; agents: AgentInfo[] }) {
  const [open, setOpen] = useState(false)
  const running = agents.filter(a => a.status === 'running').length
  // HP: badge hanya muncul selama ada sub-agent yang berjalan; tetap ada kalau lembarnya sedang dibuka.
  // Sub-agent yang sudah selesai dibuka dari menu sesi (AgentSheet).
  if (!running && !open) return null
  return (
    <>
      <Pressable style={s.badge} onPress={() => setOpen(true)}>
        {running ? <View style={s.dot} /> : null}
        <Icon name="terminal" size={15} color={C.dim} />
        <Text style={s.text}>Sub-agent · {running ? `${running} berjalan` : agents.length}</Text>
      </Pressable>
      <AgentSheet sessionId={sessionId} agents={agents} visible={open} onClose={() => setOpen(false)} />
    </>
  )
}

// daftar sub-agent sesi ini (berjalan dan selesai), lalu percakapan eksekusi satu sub-agent di halaman kedua
export function AgentSheet({ sessionId, agents, visible, onClose }: { sessionId: string; agents: AgentInfo[]; visible: boolean; onClose: () => void }) {
  const c = useClient()
  const [openId, setOpenId] = useState<string | null>(null)
  const sorted = [...agents].sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running') || b.startedAt - a.startedAt)
  const current = agents.find(a => a.id === openId)
  return (
    <Sheet
      visible={visible}
      onClose={() => { setOpenId(null); onClose() }}
      onBack={current ? () => setOpenId(null) : undefined}
      title={current ? current.description : 'Sub-agent'}
    >
      {current ? (
        <AgentChat sessionId={sessionId} agent={current} />
      ) : sorted.length ? (
        sorted.map(a => (
          <Pressable key={a.id} style={s.item} onPress={() => setOpenId(a.id)}>
            <View style={{ flex: 1 }}>
              <Text style={s.itemTitle} numberOfLines={2}>{a.description}</Text>
              <Text style={s.itemSub}>{a.name} · {label(a)}</Text>
            </View>
            <View style={[s.dot, a.status === 'done' && { backgroundColor: C.faint }, (a.status === 'error' || a.status === 'stopped') && { backgroundColor: C.err }]} />
            {a.status === 'running' && a.stoppable ? (
              <Pressable style={s.stop} hitSlop={6} onPress={() => c.stopAgent(sessionId, a.id)}><Text style={s.stopText}>Hentikan</Text></Pressable>
            ) : null}
          </Pressable>
        ))
      ) : (
        <Text style={s.itemSub}>Sesi ini belum menjalankan sub-agent.</Text>
      )}
    </Sheet>
  )
}

function AgentChat({ sessionId, agent }: { sessionId: string; agent: AgentInfo }) {
  const c = useClient()
  const items = c.agentItems(sessionId, agent.id)
  const running = agent.status === 'running'
  useEffect(() => {
    c.requestAgent(sessionId, agent.id)
  }, [c, sessionId, agent.id])
  const { nodes, results } = useMemo(() => {
    const results = new Map<string, ToolResult>()
    const nodes: Node[] = []
    for (const it of items ?? []) {
      if (it.k === 'tool_result') { results.set(it.toolUseId, it); continue }
      const last = nodes[nodes.length - 1]
      if (it.k === 'tool') {
        if (last?.kind === 'tools') last.tools.push(it)
        else nodes.push({ kind: 'tools', tools: [it] })
      } else nodes.push({ kind: 'item', item: it })
    }
    return { nodes, results }
  }, [items])
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.itemSub}>{agent.name} · {label(agent)}</Text>
      {!items ? <ActivityIndicator color={C.accent} style={{ margin: 16 }} /> : null}
      {nodes.map((n, i) => n.kind === 'tools'
        ? <ToolGroup key={n.tools[0].id} tools={n.tools} results={results} running={running} />
        : <ChatRow key={n.item.id + i} item={n.item} sessionId={sessionId} />)}
      {running && items ? <View style={s.working}><ActivityIndicator color={C.accent} size="small" /><Text style={s.itemSub}>Sub-agent bekerja…</Text></View> : null}
    </View>
  )
}

const s = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.card, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.ok },
  text: { color: C.text, fontSize: 13 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderRadius: 18, padding: 14, marginBottom: 10 },
  stop: { borderWidth: 1, borderColor: C.err, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  stopText: { color: C.err, fontSize: 13, fontWeight: '600' },
  itemTitle: { color: C.text, fontSize: 15, fontWeight: '600' },
  itemSub: { color: C.dim, fontSize: 13, marginTop: 2 },
  working: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8 },
})
