import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { GENERATED_DIR, GPT_PROXY_PORT, GPT_PROXY_SECRET } from './config.ts'
import { type Ev, type Json, aggregate, authed, errorType, isModelCheck, modelCheckReply, modelFor, readBody, sse } from './grokproxy.ts'
import { isModelError, rejectModel } from './modelstore.ts'
import { GPT_BASE, GptError, gptHeaders, gptModels } from './openai.ts'

// Penerjemah untuk sumber GPT. Claude Code berbicara format Anthropic Messages ke sini (ANTHROPIC_BASE_URL), proxy mengubahnya
// jadi OpenAI Responses untuk backend ChatGPT dengan login akun itu, lalu mengubah jawabannya (stream) kembali. Hanya didengarkan
// di 127.0.0.1 dan hanya melayani proses yang membawa GPT_PROXY_SECRET, jadi token akun ChatGPT tidak pernah keluar dari server.

const textOf = (c: unknown): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => (b?.type === 'text' ? String(b.text ?? '') : b?.type === 'image' ? '[gambar]' : '')).filter(Boolean).join('\n') : ''

const imageUrl = (b: Json) => (b.source?.type === 'base64' ? `data:${b.source.media_type};base64,${b.source.data}` : String(b.source?.url ?? ''))

// ---------- permintaan: Anthropic -> Responses ----------

// id sesi Claude Code: metadata.user_id dulu "user_..._session_<uuid>", sekarang JSON berisi "session_id":"<uuid>"
export const sessionOf = (body: Json, header?: unknown): string | undefined =>
  /^[0-9a-f-]{36}$/.exec(String(header ?? ''))?.[0] ?? /session_(?:id"\s*:\s*")?([0-9a-f-]{36})/.exec(String(body.metadata?.user_id ?? ''))?.[1]

export const webTool = (body: Json): Json | undefined => ((body.tools ?? []) as Json[]).find(t => /^web_search_/.test(String(t.type ?? '')))

export function toResponses(body: Json, model: string, images = false, sessionKey = sessionOf(body)): Json {
  const input: Json[] = []
  const system = typeof body.system === 'string' ? body.system : Array.isArray(body.system) ? body.system.map((b: Json) => String(b.text ?? '')).join('\n\n') : ''
  if (system) input.push({ type: 'message', role: 'developer', content: [{ type: 'input_text', text: system }] })
  for (const m of (body.messages ?? []) as Json[]) {
    const blocks: Json[] = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content ?? [])
    if (m.role === 'assistant') {
      // urutan blok dipertahankan: teks dan pemanggilan tool bisa berselang-seling
      let text = ''
      const flush = () => {
        if (text) input.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] })
        text = ''
      }
      for (const b of blocks) {
        if (b.type === 'text') text += String(b.text ?? '')
        else if (b.type === 'tool_use') {
          flush()
          input.push({ type: 'function_call', call_id: String(b.id), name: String(b.name), arguments: JSON.stringify(b.input ?? {}) })
        }
      }
      flush()
      continue
    }
    // hasil tool harus tepat setelah pemanggilnya, jadi didahulukan sebelum teks pengguna
    for (const b of blocks) {
      if (b.type !== 'tool_result') continue
      const parts = Array.isArray(b.content) ? (b.content as Json[]) : []
      const images = parts.filter(p => p.type === 'image')
      input.push({ type: 'function_call_output', call_id: String(b.tool_use_id), output: textOf(b.content) || (b.is_error ? 'Error' : '(kosong)') })
      // gambar hasil tool (misalnya tangkapan layar) tidak bisa masuk ke output fungsi, jadi diteruskan sebagai pesan pengguna
      if (images.length) input.push({ type: 'message', role: 'user', content: images.map(p => ({ type: 'input_image', image_url: imageUrl(p) })) })
    }
    const content = blocks
      .filter(b => (b.type === 'text' && String(b.text ?? '').length) || b.type === 'image')
      .map(b => (b.type === 'text' ? { type: 'input_text', text: String(b.text) } : { type: 'input_image', image_url: imageUrl(b) }))
    if (content.length) input.push({ type: 'message', role: 'user', content })
  }
  const tools: Json[] = ((body.tools ?? []) as Json[])
    .filter(t => !t.type || t.type === 'custom')
    .map(t => ({ type: 'function', name: t.name, description: t.description ?? '', strict: false, parameters: t.input_schema ?? { type: 'object', properties: {} } }))
  const choice = body.tool_choice?.type
  // Claude Code tidak punya tool gambar, jadi tool bawaan OpenAI ditawarkan di sini; permintaan kecil tanpa tool (judul, ringkasan) tidak perlu
  if (images && tools.length && (!choice || choice === 'auto')) tools.push({ type: 'image_generation', output_format: 'png' })
  // WebSearch Claude Code berupa permintaan terpisah dengan tool server Anthropic; di sini dikerjakan pencarian web bawaan OpenAI
  const web = webTool(body)
  if (web) {
    const filters = { ...(web.allowed_domains?.length ? { allowed_domains: web.allowed_domains } : {}), ...(web.blocked_domains?.length ? { blocked_domains: web.blocked_domains } : {}) }
    tools.push({ type: 'web_search', ...(Object.keys(filters).length ? { filters } : {}) })
  }
  const searchOnly = !!web && tools.length === 1 && choice !== 'none'
  return {
    model,
    input,
    stream: true,
    store: false,
    include: web ? ['web_search_call.action.sources'] : [],
    tools,
    tool_choice: searchOnly || (web && choice === 'tool' && body.tool_choice.name === web.name) ? { type: 'web_search' } : !tools.length ? 'auto' : choice === 'any' ? 'required' : choice === 'none' ? 'none' : choice === 'tool' ? { type: 'function', name: body.tool_choice.name } : 'auto',
    parallel_tool_calls: !body.tool_choice?.disable_parallel_tool_use,
    ...(sessionKey ? { prompt_cache_key: sessionKey } : {}),
  }
}

// ---------- jawaban: Responses (stream) -> Anthropic (event) ----------

// gambar dari tool OpenAI disimpan sebagai berkas; Claude Code hanya menerima teks, jadi yang diteruskan adalah path-nya
function saveImage(item: Json): string {
  const ext = item.output_format === 'jpeg' || item.output_format === 'webp' ? item.output_format : 'png'
  const file = path.join(GENERATED_DIR, `gpt-${new Date().toISOString().slice(0, 10)}-${crypto.randomBytes(4).toString('hex')}.${ext}`)
  fs.mkdirSync(GENERATED_DIR, { recursive: true, mode: 0o700 })
  fs.writeFileSync(file, Buffer.from(String(item.result), 'base64'), { mode: 0o600 })
  return file
}

const cleanUrl = (s: string) => s.replace(/([?&])utm_source=openai(&?)/g, (_, a: string, b: string) => (b ? a : ''))
const MAX_LINKS = 10

export class ResponsesTranslator {
  private started = false
  private open = new Map<number, { idx: number; kind: 'text' | 'tool'; args: boolean }>() // output_index upstream -> blok
  private next = 0
  private usage: Json = {}
  private calls = 0
  private incomplete = ''
  // permintaan pencarian web: judul tautan baru diketahui dari kutipan di akhir jawaban, jadi teks dan hasilnya ditahan sampai end()
  private web: boolean
  private text = ''
  private searches: { id: string; ok: boolean; urls: string[] }[] = []
  private titles = new Map<string, string>()
  error = ''
  private model: string
  private estimate: number
  readonly id = `msg_${crypto.randomBytes(12).toString('hex')}`

  constructor(model: string, estimate = 0, web = false) {
    this.model = model
    this.estimate = estimate
    this.web = web
  }

  private whole(out: Ev[], content_block: Json, delta?: Json) {
    const index = this.next++
    out.push(['content_block_start', { type: 'content_block_start', index, content_block }])
    if (delta) out.push(['content_block_delta', { type: 'content_block_delta', index, delta }])
    out.push(['content_block_stop', { type: 'content_block_stop', index }])
  }

  private searched(out: Ev[], item: Json) {
    const a = item.action ?? {}
    if (a.type && a.type !== 'search') return // membuka halaman hasil: bukan pencarian baru
    const id = `srvtoolu_${crypto.randomBytes(12).toString('hex')}`
    this.searches.push({ id, ok: item.status !== 'failed', urls: ((a.sources ?? []) as Json[]).map(x => cleanUrl(String(x.url ?? ''))).filter(Boolean) })
    this.whole(out, { type: 'server_tool_use', id, name: 'web_search', input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify({ query: String(a.query ?? a.queries?.[0] ?? '') }) })
  }

  // tautan yang dikutip didahulukan karena punya judul; sisanya diberi judul dari alamatnya
  private results(out: Ev[]) {
    const used = new Set<string>()
    this.searches.forEach((x, i) => {
      const urls = [...x.urls.filter(u => this.titles.has(u)), ...(i === 0 ? [...this.titles.keys()].filter(u => !this.searches.some(y => y.urls.includes(u))) : []), ...x.urls]
      const links = [...new Set(urls)].filter(u => !used.has(u)).slice(0, MAX_LINKS)
      for (const u of links) used.add(u)
      this.whole(out, {
        type: 'web_search_tool_result', tool_use_id: x.id,
        content: x.ok
          ? links.map(url => ({ type: 'web_search_result', url, title: this.titles.get(url) ?? url.replace(/^https?:\/\/(www\.)?/, '').split('?')[0], encrypted_content: '', page_age: null }))
          : { type: 'web_search_tool_result_error', error_code: 'unavailable' },
      })
    })
    if (this.text) this.whole(out, { type: 'text', text: '' }, { type: 'text_delta', text: cleanUrl(this.text) })
  }

  private start(out: Ev[]) {
    if (this.started) return
    this.started = true
    out.push(['message_start', {
      type: 'message_start',
      message: { id: this.id, type: 'message', role: 'assistant', model: this.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: this.estimate, output_tokens: 0 } },
    }])
  }

  private block(out: Ev[], key: number, kind: 'text' | 'tool', item?: Json) {
    let b = this.open.get(key)
    if (b) return b
    b = { idx: this.next++, kind, args: false }
    this.open.set(key, b)
    out.push(['content_block_start', {
      type: 'content_block_start', index: b.idx,
      content_block: kind === 'text'
        ? { type: 'text', text: '' }
        : { type: 'tool_use', id: String(item?.call_id ?? `toolu_${crypto.randomBytes(8).toString('hex')}`), name: String(item?.name ?? ''), input: {} },
    }])
    if (kind === 'tool') this.calls++
    return b
  }

  private close(out: Ev[], key: number) {
    const b = this.open.get(key)
    if (!b) return
    out.push(['content_block_stop', { type: 'content_block_stop', index: b.idx }])
    this.open.delete(key)
  }

  feed(e: Json): Ev[] {
    const out: Ev[] = []
    this.start(out)
    const key = Number(e.output_index ?? 0)
    switch (e.type) {
      case 'response.output_item.added':
        if (e.item?.type === 'function_call') this.block(out, key, 'tool', e.item)
        break
      case 'response.output_text.delta':
        if (this.web) this.text += String(e.delta ?? '')
        else if (e.delta) out.push(['content_block_delta', { type: 'content_block_delta', index: this.block(out, key, 'text').idx, delta: { type: 'text_delta', text: String(e.delta) } }])
        break
      case 'response.function_call_arguments.delta': {
        const b = this.open.get(key)
        if (b && e.delta) {
          b.args = true
          out.push(['content_block_delta', { type: 'content_block_delta', index: b.idx, delta: { type: 'input_json_delta', partial_json: String(e.delta) } }])
        }
        break
      }
      case 'response.output_item.done': {
        const item = e.item ?? {}
        if (item.type === 'function_call') {
          const b = this.block(out, key, 'tool', item)
          // argumen yang tidak datang sebagai potongan dikirim utuh di sini
          if (!b.args && item.arguments) out.push(['content_block_delta', { type: 'content_block_delta', index: b.idx, delta: { type: 'input_json_delta', partial_json: String(item.arguments) } }])
        } else if (item.type === 'web_search_call') {
          this.searched(out, item)
        } else if (this.web && item.type === 'message') {
          for (const a of ((item.content ?? []) as Json[]).flatMap(c => (c.annotations ?? []) as Json[])) if (a.type === 'url_citation' && a.url) this.titles.set(cleanUrl(String(a.url)), String(a.title || a.url))
        } else if (item.type === 'image_generation_call') {
          let text = 'Gambar gagal dibuat.'
          try {
            if (item.result) text = `Gambar tersimpan: \`${saveImage(item)}\``
          } catch (err) {
            text = `Gambar gagal disimpan: ${(err as Error).message}`
          }
          out.push(['content_block_delta', { type: 'content_block_delta', index: this.block(out, key, 'text').idx, delta: { type: 'text_delta', text: `\n\n${text}\n\n` } }])
        }
        this.close(out, key)
        break
      }
      case 'response.completed':
      case 'response.incomplete':
        this.usage = e.response?.usage ?? {}
        if (e.type === 'response.incomplete') this.incomplete = String(e.response?.incomplete_details?.reason ?? 'incomplete')
        break
      case 'response.failed':
        this.error = String(e.response?.error?.message ?? 'Backend ChatGPT gagal menjawab')
        break
      case 'error':
        this.error = String(e.message ?? e.error?.message ?? 'Backend ChatGPT gagal menjawab')
        break
    }
    return out
  }

  end(): Ev[] {
    const out: Ev[] = []
    this.start(out)
    for (const key of [...this.open.keys()]) this.close(out, key)
    if (this.web) this.results(out)
    const stop = this.calls ? 'tool_use' : this.incomplete === 'max_output_tokens' ? 'max_tokens' : 'end_turn'
    const cached = Number(this.usage.input_tokens_details?.cached_tokens ?? 0)
    out.push(['message_delta', {
      type: 'message_delta',
      delta: { stop_reason: stop, stop_sequence: null },
      usage: {
        input_tokens: Math.max(0, Number(this.usage.input_tokens ?? 0) - cached),
        cache_read_input_tokens: cached,
        output_tokens: Number(this.usage.output_tokens ?? 0),
      },
    }])
    out.push(['message_stop', { type: 'message_stop' }])
    return out
  }
}

// ---------- server ----------

// akun/model yang menolak tool gambar; permintaan berikutnya tidak menawarkannya lagi
const noImages = new Set<string>()

function fail(res: http.ServerResponse, status: number, message: string) {
  if (res.headersSent) return res.end()
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ type: 'error', error: { type: errorType(status), message } }))
}

// pesan galat backend biasanya JSON {detail} atau {error:{message}}; yang lain dipotong apa adanya
function upstreamMessage(text: string, status: number): string {
  try {
    const j = JSON.parse(text)
    const m = j.detail?.message ?? j.detail ?? j.error?.message ?? j.message
    if (m) return `ChatGPT ${status}: ${typeof m === 'string' ? m : JSON.stringify(m)}`
  } catch {
    // bukan JSON
  }
  return text.slice(0, 600) || `ChatGPT menjawab ${status}`
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
  const m = /^\/([a-z0-9-]+)\/v1\/(messages\/count_tokens|messages|models)$/.exec(new URL(req.url ?? '/', 'http://x').pathname)
  if (!m) return fail(res, 404, 'Tidak ditemukan')
  if (!authed(req, GPT_PROXY_SECRET)) return fail(res, 401, 'Tidak diizinkan')
  const [, account, route] = m
  try {
    if (route === 'models' && req.method === 'GET') {
      const list = await gptModels(account)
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
    if (!model) return fail(res, 503, 'Daftar model akun GPT ini belum terbaca. Coba lagi sebentar.')
    const imageKey = `${account}/${model}`
    const session = sessionOf(body, req.headers['x-claude-code-session-id'])
    let payload = JSON.stringify(toResponses(body, model, !noImages.has(imageKey), session))
    // harus tetap sepanjang sesi: backend memilih cache dari sini, jadi id acak membuat seluruh percakapan ditagih penuh di tiap panggilan
    const cacheSession = session ?? crypto.randomUUID()
    const ctl = new AbortController()
    res.on('close', () => ctl.abort())
    const send = async (force: boolean) =>
      fetch(`${GPT_BASE}/responses`, {
        method: 'POST',
        headers: { ...(await gptHeaders(account, force)), 'content-type': 'application/json', accept: 'text/event-stream', session_id: cacheSession },
        body: payload,
        signal: ctl.signal,
      })
    let up = await send(false)
    // token dicabut atau kedaluwarsa lebih cepat dari perkiraan: perpanjang sekali lalu ulangi
    if (up.status === 401) up = await send(true)
    let message = up.ok ? '' : upstreamMessage(await up.text().catch(() => ''), up.status)
    if (up.status === 400 && /image_generation/.test(message) && !noImages.has(imageKey)) {
      noImages.add(imageKey)
      payload = JSON.stringify(toResponses(body, model, false, session))
      up = await send(false)
      message = up.ok ? '' : upstreamMessage(await up.text().catch(() => ''), up.status)
    }
    if (!up.ok || !up.body) {
      if ([400, 403, 404].includes(up.status) && isModelError(message)) rejectModel(account, model)
      return fail(res, up.status || 502, message)
    }
    const tr = new ResponsesTranslator(model, Math.ceil(payload.length / 4), !!webTool(body))
    const write = (events: Ev[]) => {
      for (const [name, data] of events) res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
    }
    if (body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      try {
        for await (const c of sse(up.body)) {
          write(tr.feed(c))
          if (tr.error) break
        }
        if (tr.error) res.write(`event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'api_error', message: tr.error } })}\n\n`)
        else write(tr.end())
      } catch (e) {
        if (!ctl.signal.aborted) res.write(`event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'api_error', message: (e as Error).message } })}\n\n`)
      }
      return res.end()
    }
    const events: Ev[] = []
    for await (const c of sse(up.body)) {
      events.push(...tr.feed(c))
      if (tr.error) return fail(res, 502, tr.error)
    }
    events.push(...tr.end())
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(aggregate(tr.id, model, events)))
  } catch (e) {
    fail(res, e instanceof GptError ? e.status : 502, (e as Error).message)
  }
}

export function startGptProxy() {
  const server = http.createServer((req, res) => void handle(req, res))
  server.on('error', e => console.error(`[gptproxy] gagal mendengarkan di 127.0.0.1:${GPT_PROXY_PORT}: ${e.message}`))
  server.listen(GPT_PROXY_PORT, '127.0.0.1', () => console.log(`[gptproxy] 127.0.0.1:${GPT_PROXY_PORT}`))
  server.unref()
}
