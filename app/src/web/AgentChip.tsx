import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentInfo, ChatItem } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { groupItems } from '../lib/group'
import { Message } from './Message'
import ToolBlock from './ToolBlock'
import { Drawer, I, Popover } from './ui'

// Chip sub-agent di samping chip model: daftar sub-agent sesi ini, dan laci berisi percakapan eksekusi satu sub-agent.

const EMPTY: ChatItem[] = []
const label = (a: AgentInfo) => (a.status === 'running' ? 'berjalan' : a.status === 'error' ? 'gagal' : a.status === 'stopped' ? 'dihentikan' : 'selesai')

export default function AgentChip({ sessionId, agents }: { sessionId: string; agents: AgentInfo[] }) {
  const c = useClient()
  const [openId, setOpenId] = useState<string | null>(null)
  if (!agents.length) return null
  const running = agents.filter(a => a.status === 'running').length
  const sorted = [...agents].sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running') || b.startedAt - a.startedAt)
  const current = agents.find(a => a.id === openId)
  return (
    <>
      <Popover
        dir="up"
        trigger={(_, toggle) => (
          <button className="iv-chip" onClick={toggle} title="Sub-agent sesi ini">
            {running ? <i className="iv-dot run" /> : null}
            <span>Sub-agent · {running ? `${running} berjalan` : agents.length}</span>
            <I n="chevronDown" s={14} />
          </button>
        )}
      >
        {close => (
          <>
            <div className="iv-pop-title">{running ? 'Sub-agent yang sedang berjalan' : 'Sub-agent'}</div>
            {sorted.map(a => (
              <div key={a.id} className="iv-agent-row">
                <button className="iv-pop-item" onClick={() => { setOpenId(a.id); close() }}>
                  <span>
                    <span className="n">{a.description}</span>
                    <small>{a.name} · {label(a)}</small>
                  </span>
                  <span className="ck">
                    {a.status === 'running' ? <i className="iv-dot run" /> : a.status === 'done' ? <I n="check" s={16} w={2.2} /> : <i className="iv-dot err" />}
                  </span>
                </button>
                {a.status === 'running' && a.stoppable ? <button className="iv-btn-mini" onClick={() => c.stopAgent(sessionId, a.id)} title="Hentikan sub-agent ini saja">Hentikan</button> : null}
              </div>
            ))}
          </>
        )}
      </Popover>
      {current ? <AgentDrawer sessionId={sessionId} agent={current} onClose={() => setOpenId(null)} /> : null}
    </>
  )
}

function AgentDrawer({ sessionId, agent, onClose }: { sessionId: string; agent: AgentInfo; onClose: () => void }) {
  const c = useClient()
  const items = c.agentItems(sessionId, agent.id)
  const { nodes, results } = useMemo(() => groupItems(items ?? EMPTY), [items])
  const body = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const running = agent.status === 'running'

  useEffect(() => {
    c.requestAgent(sessionId, agent.id)
  }, [c, sessionId, agent.id])

  // yang bergulir adalah badan laci (induk), bukan div ini
  useEffect(() => {
    const el = body.current?.parentElement
    if (!el) return
    const onScroll = () => {
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    }
    el.addEventListener('scroll', onScroll)
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const el = body.current?.parentElement
    if (el && stick.current) el.scrollTo(0, el.scrollHeight)
  })

  return (
    <Drawer title={agent.description} sub={`${agent.name} · ${label(agent)}`} onClose={onClose} wide>
      <div ref={body} className="iv-agent-body">
        {!items ? <div className="iv-top-note"><span className="iv-spin" style={{ display: 'inline-block' }} /> Memuat…</div> : null}
        {nodes.map((n, i) => n.kind === 'tools'
          ? <ToolBlock key={n.tools[0].id} tools={n.tools} results={results} running={running} />
          : <Message key={n.item.id + i} item={n.item} sessionId={sessionId} />)}
        {running && items ? <div className="iv-working"><span className="iv-dots"><span /><span /><span /></span> Sub-agent bekerja…</div> : null}
      </div>
    </Drawer>
  )
}
