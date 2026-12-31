import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { query } from '@anthropic-ai/claude-agent-sdk'
import type { Options, PermissionResult, PermissionUpdate, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { BROWSER_ENABLED, BROWSER_PORT, CLAUDE_BIN, CONFIG_DIR, DEFAULT_CWD, IDLE_MS, MIN_COMPACT_TOKENS, STATE_DIR } from './config.ts'
import { deleteSessionFiles, diskAgentItems, diskAgents, findFile, lastContextTokens, liveElsewhere, markCreated, meta, toItems, toolSummary } from './sessions.ts'
import { CRED_PROMPT, touchesCredFile } from './creds.ts'
import { merapiPlan } from './merapi.ts'
import { type CatalogModel, catalogModels, pickerRows } from './modellist.ts'
import { FRESH_MS, ModelRegistry, typedModel } from './modelregistry.ts'
import { defaultOf, isModelError, modelsOf, readAt, rejectModel, rememberLast } from './modelstore.ts'
import { gptPlan } from './openai.ts'
import { xaiPlan } from './xai.ts'
import { apiAccount, claudeSources, fallbackSource, hiddenSources, isGateway, prepareAccount, sourceEnv, sourceList, sourceReady, sourceType } from './sources.ts'
import { COMPACT_WINDOWS, type AgentInfo, type ShellTask } from '../../shared/protocol.ts'
import type {
  AiSettings, Answer, ChatItem, ContextInfo, EffortLevel, ImageAttachment, ModelOption, PendingRequest, PermissionMode, PlanInfo,
  PlanWindow, Question, ServerMessage, SessionStatus, SourceId,
} from '../../shared/protocol.ts'

// Satu Run = satu proses Claude Code (binary resmi di Bima, lewat Agent SDK) yang membawa satu sesi.
// Pesan dari HP masuk lewat Inbox; semua keluaran diubah jadi ChatItem dan disiarkan ke HP.

const BUFFER = 3000
// permintaan Aan: sesi dari itsvibes default tanpa izin (setara --dangerously-skip-permissions); bisa diganti per sesi dari HP
const DEFAULT_MODE: PermissionMode = 'bypassPermissions'

class Inbox implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = []
  private waiters: ((r: IteratorResult<SDKUserMessage>) => void)[] = []
  private closed = false
  push(m: SDKUserMessage) {
    if (this.closed) return
    const w = this.waiters.shift()
    if (w) w({ value: m, done: false })
    else this.items.push(m)
  }
  close() {
    this.closed = true
    for (const w of this.waiters.splice(0)) w({ value: undefined, done: true })
  }
  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        if (this.items.length) return Promise.resolve({ value: this.items.shift()!, done: false })
        if (this.closed) return Promise.resolve({ value: undefined, done: true })
        return new Promise(r => this.waiters.push(r))
      },
    }
  }
}

interface Pending {
  req: PendingRequest
  input: Record<string, unknown>
  suggestions?: PermissionUpdate[]
  resolve: (r: PermissionResult) => void
}

export interface HubEvents {
  // siarkan ke koneksi yang berlangganan sesi ini (sessionId '' = belum diketahui)
  toSubscribers(sessionId: string, msg: ServerMessage): void
  toAll(msg: ServerMessage): void
  notify(sessionId: string, kind: 'done' | 'request' | 'error', title: string, body: string): void
  appCount(): number
  viewed(): string[] // sesi yang sedang dibuka di aplikasi
  started(ref: string, sessionId: string): void
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s)

// Login ditentukan oleh sumber AI yang dipilih. API key dan variabel dari sesi Claude Code induk (kalau server
// dijalankan dari dalam Claude Code) dibuang supaya tidak mengambil alih login itu.
function childEnv(source: SourceId, model?: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue
    if (k === 'ANTHROPIC_API_KEY' || k === 'ANTHROPIC_AUTH_TOKEN' || k === 'ANTHROPIC_BASE_URL' || k === 'CLAUDECODE' || k === 'CLAUDE_CONFIG_DIR' || k.startsWith('CLAUDE_CODE_')) continue
    env[k] = v
  }
  return { ...env, ...sourceEnv(source, model || undefined) }
}

// Playwright MCP yang memakai Chromium bersama (browser.ts), jadi Aan bisa menonton apa yang dikerjakan Claude
const PLAYWRIGHT_MCP = path.join(import.meta.dirname, '../node_modules/@playwright/mcp/cli.js')
function browserMcp(): Options['mcpServers'] {
  if (!BROWSER_ENABLED || !fs.existsSync(PLAYWRIGHT_MCP)) return undefined
  return { browser: { type: 'stdio', command: process.execPath, args: [PLAYWRIGHT_MCP, '--cdp-endpoint', `http://127.0.0.1:${BROWSER_PORT}`] } }
}

export class Run {
  sessionId = ''
  readonly cwd: string
  status: SessionStatus = 'starting'
  mode: PermissionMode
  seq = 0
  buffer: ServerMessage[] = []
  pending = new Map<string, Pending>()
  lastActivity = Date.now()
  private inbox = new Inbox()
  private q: Query
  private lastText = ''
  private title = ''
  private hub: Hub
  model = '' // pilihan model (alias seperti "opus") atau model yang dilaporkan Claude Code saat mulai
  effort: EffortLevel | undefined
  readonly source: SourceId
  tokens = 0 // token konteks saat ini: input panggilan terakhir ditambah output yang sudah mengalir
  closing = false
  stopWhenIdle = false // ukuran autocompact diganti saat sesi ini bekerja: tutup begitu gilirannya selesai
  private tokenBase = 0
  private tokensSentAt = 0
  private dirty = false // ada percakapan baru sejak compact terakhir
  private compacting = false
  private shells: ShellTask[] = []
  private agents = new Map<string, { info: AgentInfo; items: ChatItem[] }>()
  // tugas Claude Code di balik tiap sub-agent (kunci: id pemanggilan Task); background = tidak menahan giliran utama
  private agentTasks = new Map<string, { taskId: string; background: boolean; nested: boolean }>()
  private compactingSince = 0
  private turnSince = 0 // awal giliran utama yang sedang dikerjakan, 0 kalau tidak ada
  private lastItem: ChatItem | null = null // item percakapan terakhir selain catatan sistem
  private closeAfterCompact = false
  private closed: (() => void)[] = []

  constructor(
    hub: Hub,
    opts: {
      sessionId?: string; cwd: string; mode: PermissionMode; ref?: string; title?: string; model?: string; effort?: EffortLevel
      source: SourceId; compactWindow: number; tokens?: number
    },
  ) {
    this.hub = hub
    this.cwd = opts.cwd
    this.mode = opts.mode
    this.title = opts.title ?? ''
    this.source = opts.source
    this.tokens = opts.tokens ?? 0
    const { model, lost } = hub.pickModel(this.source, opts.model)
    this.model = model
    if (sourceType(this.source) === 'claude') this.effort = opts.effort
    if (opts.sessionId) this.sessionId = opts.sessionId
    this.q = query({
      prompt: this.inbox,
      options: {
        cwd: this.cwd,
        resume: opts.sessionId,
        model: this.model || undefined,
        effort: this.effort,
        pathToClaudeCodeExecutable: CLAUDE_BIN,
        env: childEnv(this.source, this.model),
        settings: { autoCompactWindow: opts.compactWindow, ...hub.modelPicker(this.source) },
        mcpServers: browserMcp(),
        includePartialMessages: true,
        perTaskStopAffordance: true, // tanpa ini interrupt ikut mematikan sub-agent; agen dihentikan satu per satu lewat stopAgent
        permissionMode: this.mode,
        allowDangerouslySkipPermissions: true, // supaya mode bypass bisa dipilih dari HP
        systemPrompt: { type: 'preset', preset: 'claude_code', append: CRED_PROMPT },
        // berkas kredensial tidak boleh dibaca agen walau mode bypass (hook tetap berjalan); agen memakainya lewat `itsvibes cred run`
        hooks: {
          PreToolUse: [{
            hooks: [async input => {
              if (input.hook_event_name !== 'PreToolUse' || !touchesCredFile(input.tool_name, (input.tool_input ?? {}) as Record<string, unknown>)) return {}
              return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const, permissionDecisionReason: 'Berkas kredensial tidak boleh dibaca. Pakai: itsvibes cred list, lalu itsvibes cred run -- <perintah>' } }
            }],
          }],
        },
        canUseTool: (toolName, input, o) => this.ask(toolName, input, o),
        stderr: d => process.stderr.write(`[claude ${this.sessionId.slice(0, 8) || 'baru'}] ${d}`),
      },
    })
    void this.loop(opts.ref)
    if (lost) this.system(`Model ${lost} tidak tersedia di sumber ${hub.sourceLabel(this.source)}. Sesi ini memakai ${this.model || 'model bawaan Claude Code'}.`)
  }

  private system(text: string) {
    this.item({ k: 'system', id: crypto.randomUUID(), ts: new Date().toISOString(), text })
  }

  private emit(msg: ServerMessage) {
    this.buffer.push(msg)
    if (this.buffer.length > BUFFER) this.buffer.splice(0, this.buffer.length - BUFFER)
    this.hub.events.toSubscribers(this.sessionId, msg)
  }

  // sub-agent yang sudah tersimpan di JSONL sesi (sebelum restart, atau sesi lama); dimuat sekali lalu dipakai ulang
  private disk: { info: AgentInfo; files: string[] }[] | null = null
  private diskList(refresh = false) {
    if (!this.sessionId) return []
    if (this.disk === null || refresh) {
      const f = findFile(this.sessionId)
      this.disk = f ? diskAgents(f) : []
    }
    return this.disk
  }

  // isi dari JSONL bila ada (lengkap, termasuk prompt dari parent dan riwayat sebelum restart), kalau tidak dari catatan live
  agentItems(id: string): ChatItem[] | undefined {
    const d = this.diskList(true).find(a => a.info.id === id)
    if (d) {
      const items = diskAgentItems(d.files)
      if (items.length) return items
    }
    return this.agents.get(id)?.items
  }

  allAgents(): AgentInfo[] {
    const live = [...this.agents.values()].map(a => a.info)
    const ids = new Set(live.map(a => a.id))
    return [...live, ...this.diskList().map(d => d.info).filter(i => !ids.has(i.id))]
  }

  private agentItem(id: string, item: ChatItem) {
    let a = this.agents.get(id)
    if (!a) {
      // sub-agent yang dilanjutkan lewat SendMessage tidak punya pemanggilan Task: daftarkan saat pesan pertamanya datang
      const d = this.diskList().find(x => x.info.id === id) ?? this.diskList(true).find(x => x.info.id === id)
      a = { info: { ...(d?.info ?? { id, name: 'agent', description: 'Sub-agent' }), status: 'running', startedAt: Date.now(), endedAt: undefined }, items: [] }
      this.agents.set(id, a)
      if (this.sessionId) this.hub.events.toAll(this.statusMessage())
    }
    if (a.info.status !== 'running' && !this.agentTasks.has(id)) {
      // agen yang dilanjutkan (SendMessage) memakai id Task aslinya: aktif lagi
      a.info.status = 'running'
      a.info.endedAt = undefined
      if (this.sessionId) this.hub.events.toAll(this.statusMessage())
    }
    a.items.push(item)
    if (a.items.length > 400) a.items.splice(0, a.items.length - 400)
    this.hub.events.toSubscribers(this.sessionId, { t: 'agentItem', sessionId: this.sessionId, agentId: id, item })
  }

  // status sub-agent mengikuti kejadian tugas dari Claude Code, bukan giliran utama: agen latar hidup melewati giliran itu
  private agentStarted(id: string, taskId: string, m: { description: string; subagent_type?: string; is_backgrounded?: boolean; spawn_depth?: number }) {
    this.agentTasks.set(id, { taskId, background: !!m.is_backgrounded, nested: (m.spawn_depth ?? 1) > 1 })
    const a = this.agents.get(id)
    if (a) Object.assign(a.info, { status: 'running', endedAt: undefined, stoppable: true })
    else this.agents.set(id, { info: { id, name: m.subagent_type || 'agent', description: m.description, status: 'running', startedAt: Date.now(), stoppable: true }, items: [] })
    if (this.sessionId) this.hub.events.toAll(this.statusMessage())
  }

  private agentEnded(id: string, status: AgentInfo['status']) {
    const a = this.agents.get(id)
    if (a?.info.status !== 'running') return
    a.info.status = status
    a.info.endedAt = Date.now()
    if (this.sessionId) this.hub.events.toAll(this.statusMessage())
  }

  private agentOfTask(taskId: string) {
    for (const [id, t] of this.agentTasks) if (t.taskId === taskId) return id
  }

  private item(item: ChatItem) {
    if (item.k === 'tool' && (item.name === 'Task' || item.name === 'Agent') && !this.agents.has(item.id)) {
      let input: { subagent_type?: string; description?: string; prompt?: string } = {}
      try { input = JSON.parse(item.input) } catch { /* input dipotong: pakai ringkasan */ }
      const name = input.subagent_type || 'general-purpose'
      const info: AgentInfo = { id: item.id, name, description: input.description || item.summary, status: 'running', startedAt: Date.now() }
      this.agents.set(item.id, { info, items: [] })
      if (input.prompt) this.agentItem(item.id, { k: 'user', id: `${item.id}-prompt`, ts: item.ts, text: input.prompt })
      if (this.sessionId) this.hub.events.toAll(this.statusMessage())
    } else if (item.k === 'tool_result') {
      const a = this.agents.get(item.toolUseId)
      // agen latar: hasil Task hanya tanda "sudah diluncurkan", selesainya lewat task_notification
      if (a && !this.agentTasks.get(item.toolUseId)?.background && !a.items.some(i => i.id === `${item.id}-final`)) {
        // jawaban akhir sub-agent tidak datang sebagai pesan sidechain, hanya sebagai hasil Task
        const last = a.items[a.items.length - 1]
        if (!(last?.k === 'assistant' && last.text === item.text)) this.agentItem(item.toolUseId, { k: 'assistant', id: `${item.id}-final`, ts: item.ts, text: item.text })
        this.agentEnded(item.toolUseId, item.isError ? 'error' : 'done')
      }
    }
    if (item.k !== 'system') this.lastItem = item
    this.emit({ t: 'event', sessionId: this.sessionId, seq: ++this.seq, item })
  }

  statusMessage(): ServerMessage {
    const moved = this.hub.moved(this) // pilihan baru langsung terlihat walau giliran ini masih memakai sumber lama
    return {
      t: 'status', sessionId: this.sessionId, status: this.status, mode: this.mode,
      pending: [...this.pending.values()].map(p => p.req), seq: this.seq, model: moved ? this.hub.shownModel(this.sessionId) : this.model || (sourceType(this.source) === 'claude' ? 'default' : undefined),
      effort: moved ? this.hub.pref(this.sessionId).effort : this.effort, source: moved ? this.hub.sourceOf(this.sessionId) : this.source, shells: this.shells, agents: this.allAgents().length ? this.allAgents() : undefined, compactingSince: this.compactingSince || undefined,
      turnSince: this.turnSince || undefined,
    }
  }

  private setStatus(s: SessionStatus) {
    this.status = s
    if (s === 'idle' || s === 'closed') this.turnSince = 0
    else if (s === 'running') this.turnSince ||= Date.now()
    if (this.sessionId) this.hub.events.toAll(this.statusMessage())
  }

  // status dari keadaan sebenarnya: izin yang diminta sub-agent bisa datang dan dijawab saat giliran utama sudah selesai,
  // jadi menjawabnya tidak boleh menyalakan status "bekerja" (tidak ada giliran yang akan mengakhirinya)
  private settle() {
    this.setStatus(this.pending.size ? 'waiting' : this.turnSince ? 'running' : 'idle')
  }

  private get label() {
    return this.title || this.lastPrompt || this.sessionId.slice(0, 8)
  }
  private lastPrompt = ''

  // judul untuk daftar sesi sebelum berkas JSONL-nya ada
  get displayTitle() {
    return this.label
  }
  rename(title: string) {
    this.title = title
  }

  send(text: string, images: ImageAttachment[] = [], uuid: string = crypto.randomUUID()) { // uuid dipakai Claude Code sebagai uuid baris JSONL, jadi gambar bisa dicari lagi
    this.lastActivity = Date.now()
    this.dirty = true
    this.closeAfterCompact = false // pesan baru membatalkan penutupan sesi setelah compact
    if (!this.title) this.lastPrompt ||= clip(text.replace(/\s+/g, ' '), 60) || 'Foto'
    const content = images.length
      ? [
          ...images.map(i => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.mediaType, data: i.data } })),
          ...(text ? [{ type: 'text' as const, text }] : []),
        ]
      : text
    this.inbox.push({
      type: 'user',
      uuid,
      message: { role: 'user', content },
      parent_tool_use_id: null,
      origin: { kind: 'human' },
    } as SDKUserMessage)
    this.userItem(uuid, text, images)
    this.turnSince ||= Date.now()
    this.settle()
  }

  userItem(uuid: string, text: string, images: ImageAttachment[]) {
    this.item({
      k: 'user', id: uuid, ts: new Date().toISOString(), text,
      ...(images.length ? { images: images.length } : {}),
    })
  }

  private async loop(ref?: string) {
    try {
      for await (const m of this.q) {
        this.lastActivity = Date.now()
        this.handle(m, ref)
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      this.emit({ t: 'error', sessionId: this.sessionId, message: msg })
      this.hub.events.notify(this.sessionId, 'error', `Error · ${this.label}`, clip(msg, 200))
    } finally {
      for (const p of this.pending.values()) p.resolve({ behavior: 'deny', message: 'Sesi dihentikan' })
      this.pending.clear()
      this.shells = []
      for (const id of this.agents.keys()) this.agentEnded(id, 'stopped') // agen ikut mati bersama prosesnya
      this.compactingSince = 0
      this.setStatus('closed')
      this.hub.remove(this)
      for (const fn of this.closed.splice(0)) fn()
    }
  }

  // proses ini harus diganti proses baru begitu gilirannya selesai
  get mustReopen() {
    return this.stopWhenIdle || this.hub.moved(this)
  }

  // pesan yang datang saat proses sedang ditutup dikirim ulang lewat proses baru
  afterClose(fn: () => void) {
    this.closed.push(fn)
  }

  private setTokens(total: number) {
    this.tokens = total
    const now = Date.now()
    if (now - this.tokensSentAt < 1000) return
    this.tokensSentAt = now
    this.hub.events.toSubscribers(this.sessionId, { t: 'tokens', sessionId: this.sessionId, total })
  }

  private handle(m: SDKMessage, ref?: string) {
    if (m.type === 'system' && m.subtype === 'init') {
      if (!this.sessionId) {
        this.sessionId = m.session_id
        markCreated(m.session_id)
        this.hub.register(this)
        // item yang tercatat sebelum id diketahui (pesan pertama) diberi id sesi lalu disiarkan ulang lewat replay
        for (const b of this.buffer) if ('sessionId' in b) (b as { sessionId: string }).sessionId = m.session_id
        if (ref) this.hub.events.started(ref, m.session_id)
      }
      const mode = (m as { permissionMode?: PermissionMode }).permissionMode
      if (mode) this.mode = mode
      this.model ||= m.model
      this.turnSince ||= Date.now()
      this.settle()
      return
    }
    if (m.type === 'stream_event') {
      const ev = m.event as {
        type: string; delta?: { type: string; text?: string }; usage?: { output_tokens?: number }
        message?: { usage?: { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } }
      }
      if (m.parent_tool_use_id === null && ev.type === 'message_start' && ev.message?.usage) {
        const u = ev.message.usage
        this.tokenBase = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
        this.setTokens(this.tokenBase)
      }
      if (m.parent_tool_use_id === null && ev.type === 'message_delta' && ev.usage?.output_tokens) this.setTokens(this.tokenBase + ev.usage.output_tokens)
      if (m.parent_tool_use_id === null && ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
        this.emit({ t: 'delta', sessionId: this.sessionId, seq: ++this.seq, text: ev.delta.text })
      }
      return
    }
    if (m.type === 'assistant') {
      if (m.parent_tool_use_id !== null) {
        // pesan sub-agent tidak masuk percakapan utama (sama seperti terminal), hanya ke laci sub-agent
        for (const it of toItems({ type: 'assistant', message: m.message, uuid: m.uuid, timestamp: new Date().toISOString() })) this.agentItem(m.parent_tool_use_id, it)
        return
      }
      for (const it of toItems({ type: 'assistant', message: m.message, uuid: m.uuid, timestamp: new Date().toISOString() })) {
        if (it.k === 'assistant') this.lastText = it.text
        this.item(it)
      }
      return
    }
    if (m.type === 'user') {
      if (m.parent_tool_use_id !== null) {
        for (const it of toItems({ type: 'user', message: m.message, uuid: m.uuid, timestamp: new Date().toISOString() })) {
          if (it.k === 'tool_result') this.agentItem(m.parent_tool_use_id, it)
        }
        return
      }
      for (const it of toItems({ type: 'user', message: m.message, uuid: m.uuid, timestamp: new Date().toISOString() })) {
        if (it.k === 'tool_result') this.item(it)
      }
      return
    }
    if (m.type === 'system' && m.subtype === 'status') {
      const since = m.status === 'compacting' ? this.compactingSince || Date.now() : 0
      if (since !== this.compactingSince) {
        this.compactingSince = since
        if (this.sessionId) this.hub.events.toAll(this.statusMessage())
      }
      return
    }
    if (m.type === 'system' && m.subtype === 'task_started') {
      if (m.task_type === 'local_agent' && m.tool_use_id && !m.ambient) this.agentStarted(m.tool_use_id, m.task_id, m)
      return
    }
    if (m.type === 'system' && m.subtype === 'task_updated') {
      const t = this.agentTasks.get(this.agentOfTask(m.task_id) ?? '')
      if (t && m.patch.is_backgrounded !== undefined) t.background = m.patch.is_backgrounded
      return
    }
    if (m.type === 'system' && m.subtype === 'task_notification') {
      const id = this.agentOfTask(m.task_id)
      if (id) this.agentEnded(id, m.status === 'completed' ? 'done' : m.status === 'failed' ? 'error' : 'stopped')
      return
    }
    if (m.type === 'system' && m.subtype === 'background_tasks_changed') {
      // set penuh, bukan selisih; agen dan tugas ambient tidak dihitung sebagai shell
      this.shells = m.tasks
        .filter(t => !t.ambient && (t.task_type === 'local_bash' || t.task_type === 'monitor_mcp' || t.task_type === 'monitor'))
        .map(t => ({ id: t.task_id, type: t.task_type, description: t.description }))
      // jaga-jaga kalau task_notification terlewat: agen latar yang hilang dari daftar berarti sudah selesai
      for (const [id, t] of this.agentTasks) if (t.background && !m.tasks.some(x => x.task_id === t.taskId)) this.agentEnded(id, 'done')
      if (this.sessionId) this.hub.events.toAll(this.statusMessage())
      return
    }
    if (m.type === 'system' && m.subtype === 'compact_boundary') {
      this.compactingSince = 0
      this.item({ k: 'system', id: m.uuid, ts: new Date().toISOString(), text: 'Percakapan diringkas (compact)' })
      this.dirty = false
      this.tokensSentAt = 0
      if (m.compact_metadata.post_tokens) this.setTokens(m.compact_metadata.post_tokens)
      return
    }
    if (m.type === 'result') {
      this.compactingSince = 0
      // giliran utama selesai: agen yang menahannya ikut selesai, agen latar tetap berjalan
      for (const id of this.agents.keys()) if (!this.agentTasks.get(id)?.background) this.agentEnded(id, 'done')
      // pesan penutup dikirim ulang dengan lama responsnya; aplikasi mengganti item ber-id sama
      if (this.lastItem?.k === 'assistant' && this.turnSince && !this.compacting) this.item({ ...this.lastItem, took: Date.now() - this.turnSince })
      this.lastItem = null
      this.turnSince = 0
      this.settle()
      this.tokensSentAt = 0
      if (this.tokens) this.setTokens(this.tokens)
      void this.hub.refreshPlan(this.source)
      if (this.compacting) {
        // compact otomatis: tidak perlu notifikasi "selesai"
        this.compacting = false
        this.lastText = ''
        if (this.closeAfterCompact || this.mustReopen) this.stop()
        return
      }
      if (this.mustReopen && !this.pending.size) this.stop()
      if (m.subtype === 'success') {
        if (m.is_error) this.checkModel(m.result ?? '')
        this.hub.events.notify(this.sessionId, 'done', `Selesai · ${this.label}`, clip((this.lastText || m.result || 'Selesai').replace(/\s+/g, ' '), 200))
      } else {
        const why = ('errors' in m && Array.isArray(m.errors) ? m.errors.join('; ') : '') || m.subtype
        this.item({ k: 'system', id: m.uuid, ts: new Date().toISOString(), text: `Berhenti: ${why}` })
        this.checkModel(why)
        this.hub.events.notify(this.sessionId, 'error', `Berhenti · ${this.label}`, clip(why, 200))
      }
      this.lastText = ''
    }
  }

  private ask(
    toolName: string,
    input: Record<string, unknown>,
    o: { signal: AbortSignal; suggestions?: PermissionUpdate[]; decisionReason?: string; mcpServer?: { name: string } },
  ): Promise<PermissionResult> {
    const id = crypto.randomBytes(4).toString('hex')
    const kind = toolName === 'AskUserQuestion' ? 'question' : toolName === 'ExitPlanMode' ? 'plan' : 'permission'
    const req: PendingRequest = {
      id,
      sessionId: this.sessionId,
      kind,
      toolName,
      summary: kind === 'question' ? 'Claude bertanya' : kind === 'plan' ? 'Setujui rencana?' : `${toolName}: ${toolSummary(toolName, input)}`,
      input: clip(JSON.stringify(input, null, 1), 3000),
      questions: kind === 'question' ? (input.questions as Question[]) : undefined,
      plan: kind === 'plan' ? String(input.plan ?? '') : undefined,
      canRemember: kind === 'permission' && !!o.suggestions?.length,
      createdAt: Date.now(),
    }
    return new Promise<PermissionResult>(resolve => {
      this.pending.set(id, { req, input, suggestions: o.suggestions, resolve })
      o.signal.addEventListener('abort', () => {
        if (!this.pending.delete(id)) return
        resolve({ behavior: 'deny', message: 'Dibatalkan' })
        this.settle()
      })
      this.setStatus('waiting')
      const body = kind === 'question'
        ? clip((req.questions ?? []).map(q => q.question).join(' / '), 200)
        : kind === 'plan' ? 'Claude menunggu persetujuan rencana' : req.summary
      this.hub.events.notify(this.sessionId, 'request', `${kind === 'question' ? 'Claude bertanya' : 'Butuh izin'} · ${this.label}`, body)
    })
  }

  answer(a: Answer): boolean {
    const p = this.pending.get(a.requestId)
    if (!p) return false
    this.pending.delete(a.requestId)
    this.lastActivity = Date.now()
    const denyMsg = a.message?.trim() || 'Ditolak lewat itsvibes'
    if (a.behavior === 'deny') {
      p.resolve({ behavior: 'deny', message: denyMsg })
    } else if (p.req.kind === 'question') {
      p.resolve({ behavior: 'allow', updatedInput: { questions: p.input.questions, answers: a.answers ?? {} } })
    } else {
      p.resolve({
        behavior: 'allow',
        updatedInput: p.input,
        // "izinkan selalu" berlaku untuk sisa sesi ini saja, tidak ditulis ke berkas settings
        updatedPermissions: a.remember && p.suggestions ? p.suggestions.map(s => ({ ...s, destination: 'session' as const })) : undefined,
      })
    }
    this.settle()
    return true
  }

  // Hentikan hanya giliran utama. Agen yang sedang ditunggu giliran itu dipindah ke latar dulu supaya tidak ikut mati;
  // dibatasi waktu karena tombol Hentikan harus tetap bekerja walau pemindahannya macet.
  async interrupt() {
    const waiting = [...this.agentTasks].filter(([id, t]) => !t.background && !t.nested && this.agents.get(id)?.info.status === 'running')
    await Promise.all(waiting.map(([id]) => withTimeout(this.q.backgroundTasks(id), 2000).catch(() => false)))
    await this.q.interrupt().catch(() => undefined)
  }

  async stopAgent(id: string): Promise<boolean> {
    const t = this.agentTasks.get(id)
    if (!t || this.agents.get(id)?.info.status !== 'running') return false
    await this.q.stopTask(t.taskId)
    return true
  }

  async setMode(mode: PermissionMode) {
    await this.q.setPermissionMode(mode)
    this.mode = mode
    this.setStatus(this.status)
  }

  async setModel(model: string) {
    // pemetaan dipasang ulang tepat sebelum ganti model: model yang baru muncul setelah sesi ini dibuka tetap bisa dipilih
    const picker = this.hub.modelPicker(this.source)
    if (picker.modelPicker) await this.q.applyFlagSettings(picker)
    const real = model === 'default' ? '' : model
    try {
      await this.q.setModel(real || undefined)
    } catch (e) {
      const why = (e as Error).message
      // model tanpa pemetaan diperiksa Claude Code ke provider; yang ditolak disembunyikan dan daftarnya dibaca ulang
      if (real && isModelError(why)) rejectModel(this.source, real)
      throw /catalog|behavesAs/.test(why) ? new Error(`Model ${real} butuh Claude Code yang lebih baru`) : e
    }
    this.model = real
    this.setStatus(this.status)
  }

  // giliran gagal karena modelnya ditolak provider: hub memindahkan semua sesi yang memakainya (lihat modelRejected)
  private checkModel(why: string) {
    if (this.model && isModelError(why)) rejectModel(this.source, this.model)
  }

  private leaving = ''
  leaveModel(bad: string) {
    const next = defaultOf(this.source)
    if (!next || next === bad || this.leaving === bad) return
    this.leaving = bad
    this.hub.setModel(this.sessionId, next).then(
      () => this.system(`Model ${bad} ditolak oleh ${this.hub.sourceLabel(this.source)}. Sesi ini pindah ke ${next === 'default' ? 'model bawaan Claude Code' : next}. Kirim ulang pesan terakhir kalau belum dijawab.`),
      () => undefined,
    ).finally(() => (this.leaving = ''))
  }

  async setEffort(effort: EffortLevel | 'default') {
    if (sourceType(this.source) !== 'claude') return // gateway Merapi, Grok, dan GPT tidak mengenal tingkat upaya Claude
    await this.q.applyFlagSettings({ effortLevel: effort === 'default' ? null : effort })
    this.effort = effort === 'default' ? undefined : effort
    this.setStatus(this.status)
  }

  supportedModels() {
    return this.q.supportedModels()
  }

  async contextUsage(): Promise<ContextInfo> {
    const u = await this.q.getContextUsage()
    return {
      model: u.model, total: u.totalTokens, max: u.maxTokens, percentage: u.percentage,
      categories: u.categories.map(c => ({ id: c.id, name: c.name, tokens: c.tokens, kind: c.kind })),
      mcpTools: Array.isArray(u.mcpTools) ? u.mcpTools.length : 0,
    }
  }

  planUsage(last?: PlanInfo | null) {
    return planFrom(this.q, last)
  }

  stop() {
    this.closing = true
    this.inbox.close()
    setTimeout(() => this.q.close(), 5000).unref()
  }

  // sesi berakhir (menganggur lama atau dihentikan pengguna): ringkas dulu selagi cache masih hangat, lalu tutup
  compactThenStop() {
    if (!this.dirty || this.tokens < MIN_COMPACT_TOKENS) return this.stop()
    this.compacting = true
    this.closeAfterCompact = true
    this.lastActivity = Date.now()
    this.inbox.push({
      type: 'user',
      message: { role: 'user', content: '/compact' },
      parent_tool_use_id: null,
      origin: { kind: 'human' },
    } as SDKUserMessage)
    this.setStatus('running')
  }
}

const PREFS_FILE = path.join(STATE_DIR, 'models.json')
const CATALOG_FILE = path.join(STATE_DIR, 'claude-catalog.json')
const SETTINGS_FILE = path.join(STATE_DIR, 'settings.json')
const ACCOUNTS_FILE = path.join(CONFIG_DIR, 'accounts.json')
const DEFAULT_COMPACT_WINDOW = 200_000
function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

function writeJson(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 1))
  fs.renameSync(file + '.tmp', file)
}

interface Pref { model?: string; effort?: EffortLevel; source?: SourceId }

// models.json lama menyimpan string model saja per sesi
function loadPrefs(): Record<string, Pref> {
  const raw = readJson<Record<string, string | Pref>>(PREFS_FILE, {})
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === 'string' ? { model: v } : v]))
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms).unref())])
}

// API usage di SDK masih eksperimental: semua field dibaca dengan aman supaya perubahan bentuk tidak merusak server
// angka dalam satu jendela hanya bisa naik, jadi selama jendela terakhir belum berakhir angka yang lebih kecil pasti basi
function newest(cur: PlanWindow | null, last?: PlanWindow | null): PlanWindow | null {
  if (!last?.resetsAt || Date.parse(last.resetsAt) <= Date.now()) return cur
  return !cur || (last.utilization ?? 0) > (cur.utilization ?? 0) ? last : cur
}

// Saat titik kuota Anthropic menolak (terlalu sering ditanya), Claude Code menjawab dari header terakhir proses itu sendiri: bisa basi,
// dan jendela yang sudah berakhir hilang. Hanya jawaban utuh yang punya kunci limits; di situ five_hour null = belum dipakai sejak reset.
async function planFrom(q: Query, last?: PlanInfo | null): Promise<PlanInfo | null> {
  const u = await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })
  const r = u?.rate_limits
  const win = (label: string, x?: { utilization: number | null; resets_at: string | null } | null): PlanWindow | null =>
    x ? { label, utilization: x.utilization ?? null, resetsAt: x.resets_at ?? null } : null
  if (!r) return { subscription: u?.subscription_type ?? null, session: null, weekly: [] }
  const weekly = [
    win('Semua model', r.seven_day),
    win('Opus', r.seven_day_opus),
    win('Sonnet', r.seven_day_sonnet),
    ...(r.model_scoped ?? []).map(m => win(m.display_name, m)),
  ].filter((w): w is PlanWindow => !!w)
  const label = 'Sesi saat ini'
  if ('limits' in r) return { subscription: u.subscription_type, session: win(label, r.five_hour) ?? { label, utilization: 0, resetsAt: null }, weekly }
  const old = last?.weekly.filter(w => !weekly.some(x => x.label === w.label)) ?? []
  return {
    subscription: u.subscription_type,
    session: newest(win(label, r.five_hour), last?.session) ?? { label, utilization: null, resetsAt: null },
    weekly: [...weekly.map(w => newest(w, last?.weekly.find(x => x.label === w.label)) ?? w), ...old],
  }
}

// tanpa sesi yang berjalan: buka proses claude sebentar tanpa mengirim pesan (tidak memakai token) untuk membaca kuota
async function probePlan(source: SourceId): Promise<PlanInfo | null> {
  const inbox = new Inbox()
  const q = query({
    prompt: inbox,
    options: { cwd: DEFAULT_CWD, pathToClaudeCodeExecutable: CLAUDE_BIN, env: childEnv(source), persistSession: false },
  })
  try {
    return await planFrom(q)
  } finally {
    inbox.close()
    q.close()
  }
}

// Katalog model bawaan Claude Code, dibaca dari proses sementara tanpa pemetaan model (lihat pickerRows) dan tanpa mengirim pesan
async function probeCatalog(source: SourceId): Promise<CatalogModel[]> {
  const inbox = new Inbox()
  const q = query({
    prompt: inbox,
    options: { cwd: DEFAULT_CWD, pathToClaudeCodeExecutable: CLAUDE_BIN, env: childEnv(source), settingSources: [], persistSession: false },
  })
  try {
    const list = await withTimeout(q.supportedModels(), 30_000)
    return list.map(m => ({ value: m.value, resolved: m.resolvedModel ?? m.value, displayName: m.displayName, description: m.description, efforts: m.supportedEffortLevels }))
  } finally {
    inbox.close()
    q.close()
  }
}

export class Hub {
  runs = new Map<string, Run>()
  private fresh = new Set<Run>() // sesi baru yang belum punya id
  events: HubEvents
  // model dan upaya pilihan per sesi, dipakai lagi saat sesi itu dilanjutkan
  private prefs: Record<string, Pref> = loadPrefs()
  private catalog = readJson<{ bin: string; models: CatalogModel[] }>(CATALOG_FILE, { bin: '', models: [] })
  registry = new ModelRegistry(() => this.catalog.models, () => this.modelsChanged(), (source, model) => this.modelRejected(source, model))
  // kuota per sumber; tiap sesi menampilkan kuota sumbernya sendiri
  private plans = new Map<SourceId, { plan: PlanInfo | null; at: number; ok: boolean }>()
  private planBusy = new Map<SourceId, Promise<void>>()
  // unpinned: sumber sesi lama yang tidak punya catatan sumber, dikunci saat sumber bawaan pertama kali diganti
  private saved: { source: SourceId; compactWindow: number; unpinned?: SourceId } = {
    source: fallbackSource(), compactWindow: DEFAULT_COMPACT_WINDOW, ...readJson(SETTINGS_FILE, {}),
  }
  constructor(events: HubEvents) {
    this.events = events
    for (const id of claudeSources()) if (id !== 'personal') prepareAccount(id)
    // akun baru (itsvibes auth login) langsung muncul di aplikasi yang sedang terbuka, tanpa restart server
    fs.watchFile(ACCOUNTS_FILE, { interval: 2000 }, () => {
      void this.registry.refreshAll(FRESH_MS)
      this.events.toAll({ t: 'settings', settings: this.settings() })
      this.modelsChanged()
    })
    setInterval(() => {
      for (const r of this.runs.values()) {
        if (r.status === 'idle' && !r.pending.size && !r.closing && Date.now() - r.lastActivity > IDLE_MS) r.compactThenStop()
      }
      if (this.events.appCount()) this.refreshPlans()
    }, 60_000).unref()
  }

  settings(): AiSettings {
    return { ...this.saved, sources: sourceList(), hidden: hiddenSources() }
  }

  private saveSettings() {
    writeJson(SETTINGS_FILE, this.saved)
    this.events.toAll({ t: 'settings', settings: this.settings() })
  }

  // Sumber dipilih per sesi. Sesi yang sedang bekerja menyelesaikan gilirannya dengan sumber lama, lalu pesan berikutnya membuka
  // proses baru dengan sumber baru. Dengan sessionId hanya sesi itu yang berpindah; tanpa sessionId yang diubah hanya sumber
  // bawaan untuk sesi baru.
  setSource(source: SourceId, sessionId?: string): ServerMessage | null {
    const info = sourceList().find(s => s.id === source)
    if (!info) throw new Error('Sumber tidak dikenal')
    if (!info.ready) throw new Error(info.hint)
    void this.registry.refresh(source, FRESH_MS)
    if (sessionId) {
      this.pin(sessionId, source)
      const r = this.runs.get(sessionId)
      if (r && r.source !== source) this.closeWhenFree(r)
      void this.refreshPlan(source)
      return r ? r.statusMessage() : this.closedStatus(sessionId)
    }
    if (source !== this.saved.source) {
      this.saved.unpinned ??= this.saved.source
      this.saved.source = source
      this.saveSettings()
      this.sendPlan(source)
      void this.refreshPlan(source)
    }
    return null
  }

  // Kunci sumber dan model sesi, supaya pilihan di sesi lain atau bawaan yang berubah tidak ikut memindahkannya.
  // Model yang tidak ada di sumber itu diganti model bawaannya.
  private pin(sessionId: string, source: SourceId): string | undefined {
    const { model, lost } = this.pickModel(source, this.pref(sessionId).model ?? 'default')
    this.savePref(sessionId, { source, model: model || null })
    return lost
  }

  // sumber sesi ini sudah diganti, tetapi prosesnya masih memakai yang lama
  moved(r: Run): boolean {
    return !!r.sessionId && this.sourceOf(r.sessionId) !== r.source
  }

  setCompactWindow(tokens: number) {
    if (!COMPACT_WINDOWS.includes(tokens)) throw new Error('Ukuran autocompact tidak dikenal')
    if (tokens === this.saved.compactWindow) return
    this.saved.compactWindow = tokens
    this.saveSettings()
    // ukuran hanya terbaca saat proses dibuka (applyFlagSettings tidak mengubahnya), jadi proses ditutup dan dibuka lagi
    // pada pesan berikutnya. Akun dan model tetap sama, jadi cache tetap terpakai.
    for (const r of this.runs.values()) this.closeWhenFree(r)
  }

  private closeWhenFree(r: Run) {
    if (r.status === 'idle' && !r.pending.size) r.stop()
    else if (!this.moved(r)) r.stopWhenIdle = true // yang pindah sumber dicek sendiri di akhir giliran
  }

  // Kuota satu sumber untuk angka x% y% di layar. Proses claude sementara mahal dibuka, jadi tanpa sesi berjalan lebih jarang.
  refreshPlan(source: SourceId = this.saved.source): Promise<void> {
    const busy = this.planBusy.get(source)
    if (busy) return busy
    const last = this.plans.get(source)
    if (!sourceReady(source)) {
      if (!last || last.plan) this.setPlan(source, null, true)
      return Promise.resolve()
    }
    // proses yang terakhir bekerja punya angka paling baru; Claude Code sendiri menyimpan jawaban 60 detik, jadi lebih rapat tidak berguna
    const run = [...this.runs.values()].filter(r => r.source === source && !r.closing).sort((a, b) => b.lastActivity - a.lastActivity)[0]
    const every = !last?.ok || sourceType(source) !== 'claude' || run ? 60_000 : 180_000
    if (last && Date.now() - last.at < every) return Promise.resolve()
    const p = withTimeout(this.planOf(source, run), 30_000)
      // kuota gagal dibaca: angka terakhir sumber itu tetap tampil, dicoba lagi pada putaran berikutnya
      .then(plan => this.setPlan(source, plan, true), () => this.setPlan(source, last?.plan ?? null, false))
      .finally(() => this.planBusy.delete(source))
    this.planBusy.set(source, p)
    return p
  }

  private setPlan(source: SourceId, plan: PlanInfo | null, ok: boolean) {
    this.plans.set(source, { plan, at: Date.now(), ok })
    this.sendPlan(source)
  }

  private sendPlan(source: SourceId) {
    for (const m of this.planMessages(source)) this.events.toAll(m)
  }

  // 'plan' tanpa sumber hanya untuk aplikasi Android versi lama, yang menampilkan kuota sumber bawaan
  planMessages(only?: SourceId): ServerMessage[] {
    const out: ServerMessage[] = []
    for (const [source, x] of this.plans) if (!only || source === only) out.push({ t: 'usage', source, context: null, plan: x.plan })
    if (!only || only === this.saved.source) out.push({ t: 'plan', plan: this.plans.get(this.saved.source)?.plan ?? null })
    return out
  }

  // sumber yang sedang dipakai: bawaan sesi baru, semua sesi yang berjalan, dan sesi yang sedang dibuka
  refreshPlans() {
    for (const id of new Set([this.saved.source, ...[...this.runs.values()].map(r => r.source), ...this.events.viewed().map(id => this.sourceOf(id))])) void this.refreshPlan(id)
  }

  // Merapi punya kuota harian sendiri, Grok dibaca dari proxy chat xAI dengan login akunnya, Claude dibaca dari prosesnya
  private async planOf(source: SourceId, run: Run | undefined): Promise<PlanInfo | null> {
    const type = sourceType(source)
    if (type === 'merapi') return merapiPlan()
    if (type === 'api') return null // gateway lain tidak punya titik kuota yang dikenal
    if (type === 'grok') return xaiPlan(source)
    if (type === 'gpt') return gptPlan(source)
    return run ? run.planUsage(this.plans.get(source)?.plan) : probePlan(source)
  }

  // akun ditambah, diubah, atau dihapus dari Pengaturan: sumber yang sudah tidak ada tidak boleh tetap jadi bawaan
  sourcesChanged() {
    const list = sourceList()
    if (!list.some(s => s.id === this.saved.source)) {
      this.saved.source = fallbackSource()
      writeJson(SETTINGS_FILE, this.saved)
    }
    this.plans.clear()
    for (const r of this.runs.values()) if (this.moved(r)) this.closeWhenFree(r)
    this.registry.prune()
    void this.registry.refreshAll(FRESH_MS)
    this.events.toAll({ t: 'settings', settings: this.settings() })
    this.modelsChanged()
    this.sendPlan(this.saved.source)
    this.refreshPlans()
  }

  register(r: Run) {
    this.fresh.delete(r)
    this.runs.set(r.sessionId, r)
    // sumber disematkan per sesi: mengganti sumber di sesi lain tidak boleh memindahkan sesi ini
    const keep = r.model || r.effort
    this.savePref(r.sessionId, { source: r.source, ...(keep ? { model: r.model || null, effort: r.effort ?? null } : {}) })
  }

  sourceOf(sessionId: string): SourceId {
    const s = this.pref(sessionId).source
    const list = sourceList()
    if (s && list.some(x => x.id === s)) return s
    const old = this.saved.unpinned
    return !s && old && list.some(x => x.id === old && x.ready) ? old : this.saved.source
  }

  pref(id: string): Pref {
    return this.prefs[id] ?? {}
  }

  // null menghapus pilihan (kembali ke pengaturan Claude Code)
  private savePref(id: string, patch: { model?: string | null; effort?: EffortLevel | null; source?: SourceId }) {
    const next: Pref = { ...this.prefs[id] }
    for (const [k, v] of Object.entries(patch) as [keyof Pref, string | null | undefined][]) {
      if (v === undefined) continue
      if (v === null || v === 'default') delete next[k]
      else (next as Record<string, string>)[k] = v
    }
    if (Object.keys(next).length) this.prefs[id] = next
    else delete this.prefs[id]
    writeJson(PREFS_FILE, this.prefs)
  }

  closedStatus(sessionId: string): ServerMessage {
    const p = this.pref(sessionId)
    return { t: 'status', sessionId, status: liveElsewhere().has(sessionId) ? 'terminal' : 'closed', pending: [], model: this.shownModel(sessionId), effort: p.effort, source: this.sourceOf(sessionId) }
  }

  // model pilihan sesi yang tutup, dengan nama sebenarnya (pilihan lama bisa berupa alias seperti "opus")
  shownModel(sessionId: string): string | undefined {
    const source = this.sourceOf(sessionId)
    return this.pickModel(source, this.pref(sessionId).model ?? 'default').model || (sourceType(source) === 'claude' ? 'default' : undefined)
  }

  sourceLabel(id: SourceId): string {
    return sourceList().find(s => s.id === id)?.label ?? id
  }

  // daftar satu sumber. Sumber yang belum pernah terbaca: akun Claude memakai laporan Claude Code, gateway memakai nama yang diketik.
  modelsFor(source: SourceId): ModelOption[] {
    const list = modelsOf(source)
    if (list.length) return list
    const type = sourceType(source)
    if (type === 'claude') return catalogModels(this.catalog.models)
    const typed = type === 'api' ? apiAccount(source)?.model : ''
    return typed ? [typedModel(typed)] : []
  }

  models(): ModelOption[] {
    return sourceList().filter(s => s.ready).flatMap(s => {
      const def = defaultOf(s.id) || 'default'
      return this.modelsFor(s.id).map((m): ModelOption => ({ ...m, source: s.id, ...(m.value === def ? { preferred: true } : {}) }))
    })
  }

  modelsMessage(): ServerMessage {
    return {
      t: 'models', models: this.models(),
      status: Object.fromEntries(sourceList().filter(s => s.ready).map(s => [s.id, { at: readAt(s.id), error: this.registry.error(s.id) }])),
    }
  }

  private modelsChanged() {
    this.events.toAll(this.modelsMessage())
  }

  // provider menolak model yang ada di daftarnya: sesi yang sedang memakainya pindah ke model bawaan sumber itu
  private modelRejected(source: SourceId, model: string) {
    for (const r of this.runs.values()) if (r.source === source && r.model === model) r.leaveModel(model)
  }

  // nama model seperti di daftar sumber itu: alias Claude Code ("opus") diterjemahkan ke model sebenarnya; undefined = tidak tersedia
  private canonical(source: SourceId, value: string): string | undefined {
    const list = this.modelsFor(source)
    if (list.some(m => m.value === value)) return value
    const real = this.catalog.models.find(c => c.value === value)?.resolved
    return real && list.some(m => m.value === real) ? real : undefined
  }

  // Model untuk proses baru. lost: pilihan yang ternyata tidak ada di sumber ini, supaya pengguna diberi tahu.
  pickModel(source: SourceId, want?: string): { model: string; lost?: string } {
    let lost: string | undefined
    if (want && want !== 'default') {
      const ok = this.canonical(source, want)
      if (ok) return { model: ok }
      if (!this.modelsFor(source).length) return { model: want } // daftar belum terbaca: tidak bisa dinilai
      lost = want
    }
    if (want === 'default' && sourceType(source) === 'claude') return { model: '' }
    const def = defaultOf(source) || this.modelsFor(source)[0]?.value || ''
    return { model: def === 'default' ? '' : def, lost }
  }

  // Pemetaan model baru ke model yang dikenal Claude Code (lihat pickerRows). Hanya untuk akun Claude: di sumber lain pemetaan membuat
  // Claude Code menganggap konteks dan batas keluarannya sebesar model Claude, padahal nama tak dikenal sudah diterima dengan batas aman.
  modelPicker(source: SourceId): { modelPicker?: { options: { model: string; behavesAs: string }[] } } {
    const options = sourceType(source) === 'claude' ? pickerRows(this.modelsFor(source), this.catalog.models) : []
    return options.length ? { modelPicker: { options } } : {}
  }

  startModelRefresh() {
    this.registry.start()
    void this.learnCatalog()
  }

  // katalog berubah hanya kalau versi Claude Code berganti
  private async learnCatalog() {
    try {
      const bin = fs.realpathSync(CLAUDE_BIN)
      if (this.catalog.bin === bin && this.catalog.models.length) return
      const source = sourceList().find(s => s.type === 'claude' && s.ready)?.id
      if (!source) return
      const models = await probeCatalog(source)
      if (!models.length) return
      this.catalog = { bin, models }
      writeJson(CATALOG_FILE, this.catalog)
      this.modelsChanged()
      await Promise.all(sourceList().filter(s => s.type === 'claude').map(s => this.registry.refresh(s.id)))
    } catch (e) {
      console.log(`[models] katalog Claude Code belum terbaca: ${(e as Error).message}`)
    }
  }

  // Hanya untuk sesi ini. Proses yang sedang ditutup atau menunggu pindah sumber tidak disentuh: pilihannya berlaku di proses berikutnya.
  async setModel(sessionId: string, model: string): Promise<ServerMessage> {
    const r = this.runs.get(sessionId)
    const source = this.sourceOf(sessionId)
    const real = model === 'default' ? model : this.canonical(source, model) ?? model
    if (r && !r.closing && r.source === source) await r.setModel(real)
    this.savePref(sessionId, { model: real })
    return r ? r.statusMessage() : this.closedStatus(sessionId)
  }

  // pilihan di layar sesi baru jadi bawaan sesi baru berikutnya di sumber itu
  private remember(source: SourceId, model: string) {
    if (defaultOf(source) === model) return
    rememberLast(source, model)
    this.modelsChanged()
  }

  async setEffort(sessionId: string, effort: EffortLevel | 'default'): Promise<ServerMessage> {
    this.savePref(sessionId, { effort: effort === 'default' ? null : effort })
    const r = this.runs.get(sessionId)
    if (!r) return this.closedStatus(sessionId)
    if (!r.closing && !this.moved(r)) await r.setEffort(effort)
    return r.statusMessage()
  }

  // konteks hanya ada untuk sesi yang sedang berjalan; kuota milik sumber yang diminta, tanpa itu sumber sesi ini
  async usage(sessionId?: string, source?: SourceId): Promise<{ context: ContextInfo | null; plan: PlanInfo | null; planSource: SourceId }> {
    const r = sessionId ? this.runs.get(sessionId) : undefined
    const context = r ? await withTimeout(r.contextUsage(), 20_000).catch(() => null) : null
    const planSource = source ?? (sessionId ? this.sourceOf(sessionId) : this.saved.source)
    await this.refreshPlan(planSource)
    return { context, plan: this.plans.get(planSource)?.plan ?? null, planSource }
  }

  // Ganti nama sesi: baris custom-title ditambahkan ke JSONL, format yang sama dengan /rename di Claude Code
  rename(id: string, raw: string): string | undefined {
    const title = raw.replace(/\s+/g, ' ').trim().slice(0, 120)
    if (!title) return undefined
    const f = findFile(id)
    if (!f) return undefined
    fs.appendFileSync(f.file, JSON.stringify({ type: 'custom-title', customTitle: title, sessionId: id }) + '\n')
    // custom-title.json yang sudah ada ikut diperbarui, supaya Claude Code dan pembaca lain tidak kembali ke nama lama
    const side = path.join(path.dirname(f.file), id, 'custom-title.json')
    if (fs.existsSync(side)) {
      fs.writeFileSync(side + '.tmp', JSON.stringify({ customTitle: title }), { mode: 0o600 })
      fs.renameSync(side + '.tmp', side)
    }
    this.runs.get(id)?.rename(title)
    return title
  }

  // Sesi yang sedang bekerja atau terbuka di terminal dilewati; sesi yang hanya menganggur ditutup dulu
  async deleteSessions(ids: string[]): Promise<{ deleted: string[]; skipped: { id: string; reason: string }[] }> {
    const deleted: string[] = []
    const skipped: { id: string; reason: string }[] = []
    const live = liveElsewhere()
    for (const id of ids) {
      if (live.has(id)) {
        skipped.push({ id, reason: 'terbuka di terminal' })
        continue
      }
      const r = this.runs.get(id)
      if (r && (r.status !== 'idle' || r.pending.size)) {
        skipped.push({ id, reason: 'sedang berjalan' })
        continue
      }
      if (r) {
        await new Promise<void>(done => {
          r.afterClose(done)
          r.stop()
        })
      }
      let f = findFile(id)
      if (!f) {
        skipped.push({ id, reason: 'tidak ditemukan' })
        continue
      }
      // id yang sama bisa ada di lebih dari satu folder proyek
      for (; f; f = findFile(id)) deleteSessionFiles(f)
      this.savePref(id, { model: null, effort: null })
      deleted.push(id)
    }
    return { deleted, skipped }
  }

  // sesi berakhir atas permintaan pengguna
  end(sessionId: string) {
    const r = this.runs.get(sessionId)
    if (!r) return
    if (r.status === 'idle' && !r.pending.size) r.compactThenStop()
    else r.stop()
  }

  tokens(sessionId: string): number {
    const r = this.runs.get(sessionId)
    if (r?.tokens) return r.tokens
    const f = findFile(sessionId)
    return f ? lastContextTokens(f) : 0
  }

  remove(r: Run) {
    this.fresh.delete(r)
    if (this.runs.get(r.sessionId) === r) this.runs.delete(r.sessionId)
  }

  // Kirim pesan ke sesi yang sudah ada (dilanjutkan bila belum jalan) atau buat sesi baru
  send(opts: {
    ref: string; sessionId?: string; cwd?: string; text: string; images?: ImageAttachment[]; model?: string; effort?: EffortLevel; uuid?: string
  }): string | null {
    const images = opts.images ?? []
    if (opts.sessionId) {
      const running = this.runs.get(opts.sessionId)
      if (running && (running.closing || running.mustReopen)) {
        // pesan ini milik proses berikutnya (sumber baru); tetap langsung tampil di percakapan selagi menunggu giliran lama selesai
        const uuid = opts.uuid ?? crypto.randomUUID()
        running.userItem(uuid, opts.text, images)
        running.afterClose(() => {
          const err = this.send({ ...opts, uuid })
          if (err) this.events.toSubscribers(opts.sessionId!, { t: 'error', ref: opts.ref, sessionId: opts.sessionId, message: err })
        })
        if (!running.closing) this.closeWhenFree(running)
        return null
      }
      if (running) {
        running.send(opts.text, images, opts.uuid)
        return null
      }
      const pid = liveElsewhere().get(opts.sessionId)
      if (pid) return `Sesi ini sedang terbuka di terminal Bima (pid ${pid}). Tutup dulu di sana supaya riwayatnya tidak bercabang.`
      const f = findFile(opts.sessionId)
      if (!f) return 'Sesi tidak ditemukan'
      const m = meta(f)
      const source = this.sourceOf(f.id)
      const info = sourceList().find(x => x.id === source)
      if (info && !info.ready) return `Akun ${info.label} yang dipakai sesi ini belum siap. Pilih akun lain lewat angka penggunaan di kolom ketik.`
      const want = this.pref(f.id).model
      const lost = this.pin(f.id, source)
      const p = this.pref(f.id)
      const r = new Run(this, {
        sessionId: f.id, cwd: realCwd(m.cwd), mode: DEFAULT_MODE, title: m.title, model: lost ? want : p.model ?? 'default', effort: p.effort,
        source, compactWindow: this.saved.compactWindow, tokens: lastContextTokens(f),
      })
      this.runs.set(f.id, r)
      r.send(opts.text, images, opts.uuid)
      return null
    }
    if (opts.model && (opts.model === 'default' ? sourceType(this.saved.source) === 'claude' : this.canonical(this.saved.source, opts.model))) {
      this.remember(this.saved.source, opts.model === 'default' ? 'default' : this.canonical(this.saved.source, opts.model)!)
    }
    // sesi baru dari tombol + dibuat di home (~), kecuali aplikasi menyebut folder lain
    const r = new Run(this, {
      cwd: realCwd(opts.cwd), mode: DEFAULT_MODE, ref: opts.ref, model: opts.model, effort: opts.effort,
      source: this.saved.source, compactWindow: this.saved.compactWindow,
    })
    this.fresh.add(r)
    r.send(opts.text, images)
    return null
  }

  answer(a: Answer): boolean {
    for (const r of this.runs.values()) if (r.answer(a)) return true
    return false
  }
}

function realCwd(cwd: string | undefined): string {
  // sesi lama Bima tercatat dengan cwd /home/anla (kini symlink ke /home/itsanla); realpath membuat
  // Claude Code mencari sesi di folder proyek yang benar
  try {
    return fs.realpathSync(cwd || DEFAULT_CWD)
  } catch {
    return DEFAULT_CWD
  }
}
