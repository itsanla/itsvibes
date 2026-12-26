import crypto from 'node:crypto'
import http from 'node:http'
import { GROK_PROXY_PORT, GROK_PROXY_SECRET } from './config.ts'
import { defaultOf, isModelError, modelsOf, rejectModel } from './modelstore.ts'
import { XAI_CHAT, XaiError, xaiHeaders, xaiModels } from './xai.ts'

// Penerjemah untuk sumber Grok. Claude Code berbicara format Anthropic Messages ke sini (ANTHROPIC_BASE_URL), proxy mengubahnya
// jadi OpenAI chat completions untuk proxy chat xAI, lalu mengubah jawabannya (stream) kembali. Hanya didengarkan di 127.0.0.1 dan
// hanya melayani proses yang membawa GROK_PROXY_SECRET, jadi token akun xAI tidak pernah keluar dari server.

export type Json = Record<string, any>

const textOf = (c: unknown): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => (b?.type === 'text' ? String(b.text ?? '') : b?.type === 'image' ? '[gambar]' : '')).filter(Boolean).join('\n') : ''

// ---------- permintaan: Anthropic -> OpenAI ----------

export function toOpenAI(body: Json, model: string): Json {
  const messages: Json[] = []
  const system = typeof body.system === 'string' ? body.system : Array.isArray(body.system) ? body.system.map((b: Json) => String(b.text ?? '')).join('\n\n') : ''
  if (system) messages.push({ role: 'system', content: system })
  for (const m of (body.messages ?? []) as Json[]) {
    const blocks: Json[] = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content ?? [])
    if (m.role === 'assistant') {
      const text = blocks.filter(b => b.type === 'text').map(b => String(b.text ?? '')).join('')
      const calls = blocks
        .filter(b => b.type === 'tool_use')
        .map(b => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }))
      messages.push({ role: 'assistant', content: text || (calls.length ? null : ''), ...(calls.length ? { tool_calls: calls } : {}) })
      continue
    }
    // hasil tool harus tepat setelah pesan assistant yang memanggilnya, jadi didahulukan sebelum teks pengguna
    for (const b of blocks) {
      if (b.type === 'tool_result') messages.push({ role: 'tool', tool_call_id: b.tool_use_id, content: textOf(b.content) || (b.is_error ? 'Error' : '(kosong)') })
    }
    const parts = blocks
      .filter(b => (b.type === 'text' && String(b.text ?? '').length) || b.type === 'image')
      .map(b =>
        b.type === 'text'
          ? { type: 'text', text: String(b.text) }
          : { type: 'image_url', image_url: { url: b.source?.type === 'base64' ? `data:${b.source.media_type};base64,${b.source.data}` : String(b.source?.url ?? '') } },
      )
    if (parts.length) messages.push({ role: 'user', content: parts.every(p => p.type === 'text') ? parts.map(p => p.text).join('\n') : parts })
  }
  const tools = ((body.tools ?? []) as Json[])
    .filter(t => !t.type || t.type === 'custom')
    .map(t => ({ type: 'function', function: { name: t.name, description: t.description ?? '', parameters: t.input_schema ?? { type: 'object', properties: {} } } }))
  const choice = body.tool_choice?.type
  return {
    model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(body.max_tokens ? { max_tokens: body.max_tokens } : {}),
    ...(typeof body.temperature === 'number' ? { temperature: body.temperature } : {}),
    ...(typeof body.top_p === 'number' ? { top_p: body.top_p } : {}),
    ...(Array.isArray(body.stop_sequences) && body.stop_sequences.length ? { stop: body.stop_sequences } : {}),
    ...(tools.length
      ? {
          tools,
          tool_choice: choice === 'any' ? 'required' : choice === 'none' ? 'none' : choice === 'tool' ? { type: 'function', function: { name: body.tool_choice.name } } : 'auto',
          ...(body.tool_choice?.disable_parallel_tool_use ? { parallel_tool_calls: false } : {}),
        }
      : {}),
  }
}

// ---------- jawaban: OpenAI (stream) -> Anthropic (event) ----------

export type Ev = [string, Json]

export class Translator {
  private started = false
  private cur: { kind: 'text' | 'tool'; idx: number } | null = null
  private next = 0
  private tools = new Map<number, number>() // indeks tool_call upstream -> indeks blok
  private usage: Json = {}
  private finish = ''
  private model: string
  private estimate: number // perkiraan token masukan untuk indikator konteks sementara; angka sebenarnya menyusul di akhir
  readonly id = `msg_${crypto.randomBytes(12).toString('hex')}`

  constructor(model: string, estimate = 0) {
    this.model = model
    this.estimate = estimate
  }

  private close(out: Ev[]) {
    if (this.cur) out.push(['content_block_stop', { type: 'content_block_stop', index: this.cur.idx }])
    this.cur = null
  }

  feed(c: Json): Ev[] {
    const out: Ev[] = []
    if (!this.started) {
      this.started = true
      out.push(['message_start', {
        type: 'message_start',
        message: { id: this.id, type: 'message', role: 'assistant', model: this.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: this.estimate, output_tokens: 0 } },
      }])
    }
    if (c.usage) this.usage = c.usage
    const ch = c.choices?.[0]
    const d = ch?.delta
    if (typeof d?.content === 'string' && d.content) {
      if (this.cur?.kind !== 'text') {
        this.close(out)
        this.cur = { kind: 'text', idx: this.next++ }
        out.push(['content_block_start', { type: 'content_block_start', index: this.cur.idx, content_block: { type: 'text', text: '' } }])
      }
      out.push(['content_block_delta', { type: 'content_block_delta', index: this.cur.idx, delta: { type: 'text_delta', text: d.content } }])
    }
    for (const tc of (d?.tool_calls ?? []) as Json[]) {
      const key = Number(tc.index ?? 0)
      let idx = this.tools.get(key)
      if (idx === undefined) {
        this.close(out)
        idx = this.next++
        this.tools.set(key, idx)
        this.cur = { kind: 'tool', idx }
        out.push(['content_block_start', {
          type: 'content_block_start', index: idx,
          content_block: { type: 'tool_use', id: String(tc.id ?? `toolu_${crypto.randomBytes(8).toString('hex')}`), name: String(tc.function?.name ?? ''), input: {} },
        }])
      }
      const args = tc.function?.arguments
      if (typeof args === 'string' && args) out.push(['content_block_delta', { type: 'content_block_delta', index: idx, delta: { type: 'input_json_delta', partial_json: args } }])
    }
    if (ch?.finish_reason) this.finish = String(ch.finish_reason)
    return out
  }

  end(): Ev[] {
    const out: Ev[] = []
    if (!this.started) out.push(...this.feed({}))
    this.close(out)
    const stop = this.tools.size ? 'tool_use' : this.finish === 'length' ? 'max_tokens' : 'end_turn'
    const cached = Number(this.usage.prompt_tokens_details?.cached_tokens ?? 0)
    out.push(['message_delta', {
      type: 'message_delta',
      delta: { stop_reason: stop, stop_sequence: null },
      usage: {
        input_tokens: Math.max(0, Number(this.usage.prompt_tokens ?? 0) - cached),
        cache_read_input_tokens: cached,
        output_tokens: Number(this.usage.completion_tokens ?? 0),
      },
    }])
    out.push(['message_stop', { type: 'message_stop' }])
    return out
  }
}

// jawaban utuh (permintaan tanpa stream) disusun dari event yang sama
export function aggregate(id: string, model: string, events: Ev[]): Json {
  const msg: Json = { id, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } }
  const json = new Map<number, string>()
  for (const [, e] of events) {
    if (e.type === 'content_block_start') msg.content[e.index] = { ...e.content_block }
    else if (e.type === 'content_block_delta') {
      const b = msg.content[e.index]
      if (e.delta.type === 'text_delta') b.text += e.delta.text
      else json.set(e.index, (json.get(e.index) ?? '') + e.delta.partial_json)
    } else if (e.type === 'message_delta') {
      msg.stop_reason = e.delta.stop_reason
      msg.usage = e.usage
    }
  }
  for (const [i, s] of json) {
    try {
      msg.content[i].input = JSON.parse(s || '{}')
    } catch {
      msg.content[i].input = {}
    }
  }
  return msg
}

export async function* sse(body: ReadableStream<Uint8Array>): AsyncGenerator<Json> {
  const dec = new TextDecoder()
  let buf = ''
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true })
    let delimiter: RegExpExecArray | null
    while ((delimiter = /\r?\n\r?\n/.exec(buf))) {
      const frame = buf.slice(0, delimiter.index)
      buf = buf.slice(delimiter.index + delimiter[0].length)
      const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n')
      if (!data || data === '[DONE]') continue
      try {
        yield JSON.parse(data)
      } catch {
        // potongan rusak diabaikan; pemanggil tetap memeriksa event terminal
      }
    }
  }
}

// ---------- server ----------

export const errorType = (s: number) => (s === 401 || s === 403 ? 'authentication_error' : s === 429 ? 'rate_limit_error' : s >= 400 && s < 500 ? 'invalid_request_error' : 'api_error')

function fail(res: http.ServerResponse, status: number, message: string) {
  if (res.headersSent) return res.end()
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ type: 'error', error: { type: errorType(status), message } }))
}

export function readBody(req: http.IncomingMessage): Promise<Json> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []
    let size = 0
    req.on('data', (d: Buffer) => {
      size += d.length
      if (size > 64 << 20) {
        reject(new Error('Permintaan terlalu besar'))
        req.destroy()
      } else parts.push(d)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))
      } catch {
        reject(new Error('Isi permintaan bukan JSON'))
      }
    })
    req.on('error', reject)
  })
}

export const authed = (req: http.IncomingMessage, secret = GROK_PROXY_SECRET) => {
  const given = String(req.headers['x-api-key'] ?? '') || /^Bearer (.+)$/i.exec(String(req.headers.authorization ?? ''))?.[1] || ''
  const a = Buffer.from(given)
  const b = Buffer.from(secret)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

// Model untuk satu permintaan: yang ada di daftar akun diteruskan apa adanya, nama lain (alias Claude Code, panggilan latar belakang)
// jatuh ke model bawaan akun. Kosong = daftar akun belum pernah terbaca.
export const modelFor = (account: string, asked: string) => (modelsOf(account).some(m => m.value === asked) ? asked : defaultOf(account))

// Claude Code memeriksa nama model dengan permintaan satu token saat model diganti. Kalau modelnya memang ada di daftar akun, dijawab
// di sini tanpa memakai kuota.
export function isModelCheck(body: Json, account: string): boolean {
  return body.max_tokens === 1 && !body.stream && modelsOf(account).some(m => m.value === body.model)
}
export const modelCheckReply = (model: string): Json => ({
  id: `msg_${crypto.randomBytes(12).toString('hex')}`, type: 'message', role: 'assistant', model, content: [{ type: 'text', text: 'ok' }],
  stop_reason: 'max_tokens', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
})

async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
  const m = /^\/([a-z0-9-]+)\/v1\/(messages\/count_tokens|messages|models)$/.exec(new URL(req.url ?? '/', 'http://x').pathname)
  if (!m) return fail(res, 404, 'Tidak ditemukan')
  if (!authed(req)) return fail(res, 401, 'Tidak diizinkan')
  const [, account, route] = m
  try {
    if (route === 'models' && req.method === 'GET') {
      const list = await xaiModels(account)
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ data: list.map(x => ({ type: 'model', id: x.value, display_name: x.displayName, created_at: '2026-01-01T00:00:00Z' })), has_more: false, first_id: list[0]?.value ?? null, last_id: list.at(-1)?.value ?? null }))
    }
    if (req.method !== 'POST') return fail(res, 405, 'Metode tidak didukung')
    const body = await readBody(req)
    if (route === 'messages/count_tokens') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ input_tokens: Math.ceil(JSON.stringify(body).length / 4) }))
    }
    if (isModelCheck(body, account)) {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(modelCheckReply(String(body.model))))
    }
    const model = modelFor(account, String(body.model))
    if (!model) return fail(res, 503, 'Daftar model akun Grok ini belum terbaca. Coba lagi sebentar.')
    const payload = JSON.stringify(toOpenAI(body, model))
    const ctl = new AbortController()
    res.on('close', () => ctl.abort())
    const up = await fetch(`${XAI_CHAT}/v1/chat/completions`, {
      method: 'POST',
      headers: { ...(await xaiHeaders(account)), 'content-type': 'application/json', 'x-grok-model-override': model },
      body: payload,
      signal: ctl.signal,
    })
    if (!up.ok || !up.body) {
      const message = (await up.text().catch(() => '')).slice(0, 600) || `xAI menjawab ${up.status}`
      if ([400, 403, 404].includes(up.status) && isModelError(message)) rejectModel(account, model)
      return fail(res, up.status || 502, message)
    }
    const tr = new Translator(model, Math.ceil(payload.length / 4))
    const write = (events: Ev[]) => {
      for (const [name, data] of events) res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
    }
    if (body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      try {
        for await (const c of sse(up.body)) write(tr.feed(c))
        write(tr.end())
      } catch (e) {
        if (!ctl.signal.aborted) res.write(`event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'api_error', message: (e as Error).message } })}\n\n`)
      }
      return res.end()
    }
    const events: Ev[] = []
    for await (const c of sse(up.body)) events.push(...tr.feed(c))
    events.push(...tr.end())
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(aggregate(tr.id, model, events)))
  } catch (e) {
    fail(res, e instanceof XaiError ? e.status : 502, (e as Error).message)
  }
}

export function startGrokProxy() {
  const server = http.createServer((req, res) => void handle(req, res))
  server.on('error', e => console.error(`[grokproxy] gagal mendengarkan di 127.0.0.1:${GROK_PROXY_PORT}: ${e.message}`))
  server.listen(GROK_PROXY_PORT, '127.0.0.1', () => console.log(`[grokproxy] 127.0.0.1:${GROK_PROXY_PORT}`))
  server.unref()
}
