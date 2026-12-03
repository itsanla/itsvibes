import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history as cmHistory, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { sql } from '@codemirror/lang-sql'
import { xml } from '@codemirror/lang-xml'
import { yaml } from '@codemirror/lang-yaml'
import { bracketMatching, indentOnInput, type LanguageSupport } from '@codemirror/language'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { EditorState, type Text } from '@codemirror/state'
import { oneDark } from '@codemirror/theme-one-dark'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'

// Editor berkas teks di Bima (CodeMirror 6): dibuka di area Kode web (iframe) dan di sheet aplikasi Android (WebView).
// Parameter lewat fragmen URL (#path=..&token=..&keys=1) supaya token tidak tercatat di log proxy.
// keys=1: tampilan HP (baris dibungkus, tombol Tab/Undo/Redo). Kabar ke induk lewat postMessage: 'dirty' | 'clean' | 'saved'.
// Menyimpan lewat PUT /api/file dengan mtime saat dibaca; kalau berkas berubah di server, pengguna memilih timpa atau muat ulang.

const params = new URLSearchParams(location.hash.slice(1))
history.replaceState(null, '', location.pathname)
const file = params.get('path') ?? ''
const token = params.get('token') ?? ''
const mobile = params.get('keys') === '1'
const name = file.split('/').pop() ?? file
const bar = document.getElementById('bar') as HTMLElement
const warn = document.getElementById('warn') as HTMLElement
const host = document.getElementById('edit') as HTMLElement

const tell = (m: string) => {
  const rn = (window as unknown as { ReactNativeWebView?: { postMessage(s: string): void } }).ReactNativeWebView
  if (rn) rn.postMessage(m)
  else if (window.parent !== window) window.parent.postMessage({ itsvibes: 'editor', file, m }, location.origin)
}

function status(text: string, err = false) {
  host.replaceChildren()
  const p = document.createElement('p')
  p.className = err ? 'status err' : 'status'
  p.textContent = text
  host.append(p)
}

const LANGS: Record<string, () => LanguageSupport> = {
  js: () => javascript(), mjs: () => javascript(), cjs: () => javascript(), jsx: () => javascript({ jsx: true }),
  ts: () => javascript({ typescript: true }), tsx: () => javascript({ typescript: true, jsx: true }),
  json: () => json(), jsonl: () => json(), py: () => python(), md: () => markdown(), markdown: () => markdown(),
  html: () => html(), htm: () => html(), vue: () => html(), css: () => css(),
  xml: () => xml(), svg: () => xml(), bpmn: () => xml(), yml: () => yaml(), yaml: () => yaml(), sql: () => sql(),
}
const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''

let view: EditorView | null = null
let mtime = 0
let crlf = false
let saved: Text | null = null
let dirty = false
let saving = false

const stateEl = document.createElement('span')
stateEl.className = 'state'
const saveBtn = document.createElement('button')
saveBtn.className = 'primary'
saveBtn.textContent = 'Simpan'
saveBtn.disabled = true

function setState(text: string, cls = '') {
  stateEl.textContent = text
  stateEl.className = `state ${cls}`.trim()
}

function setDirty(d: boolean) {
  if (d === dirty) return
  dirty = d
  saveBtn.disabled = !d || saving
  setState(d ? 'Belum disimpan' : 'Tersimpan', d ? 'dirty' : '')
  tell(d ? 'dirty' : 'clean')
}

async function save(force = false) {
  if (!view || saving || (!dirty && !force)) return
  saving = true
  saveBtn.disabled = true
  setState('Menyimpan…')
  warn.hidden = true
  const doc = view.state.doc
  const text = doc.toString().replace(/\n/g, crlf ? '\r\n' : '\n')
  try {
    const res = await fetch(`/api/file?${new URLSearchParams({ path: file })}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ text, mtime, force }),
    })
    const data = (await res.json().catch(() => ({}))) as { mtime?: number; error?: string }
    if (res.status === 409) return conflict()
    if (!res.ok || typeof data.mtime !== 'number') throw new Error(data.error ?? (res.ok ? 'Server belum mendukung penyimpanan (perlu dihidupkan ulang)' : `HTTP ${res.status}`))
    mtime = data.mtime ?? mtime
    saved = doc
    saving = false
    dirty = true // supaya setDirty memberi tahu induk
    setDirty(!view.state.doc.eq(doc)) // kalau diketik lagi saat menyimpan, tetap belum tersimpan
    tell('saved')
  } catch (e) {
    setState('Gagal menyimpan: ' + (e instanceof Error ? e.message : String(e)), 'err')
    saveBtn.disabled = false
  } finally {
    saving = false
    saveBtn.disabled = !dirty
  }
}

function conflict() {
  setState('Berkas berubah di server', 'err')
  warn.hidden = false
  warn.replaceChildren('Berkas ini berubah di server sejak dibuka (mungkin diedit Claude). ')
  const over = document.createElement('button')
  over.textContent = 'Timpa dengan isi saya'
  over.onclick = () => void save(true)
  const reload = document.createElement('button')
  reload.textContent = 'Buang dan muat ulang'
  reload.onclick = () => {
    warn.hidden = true
    void load()
  }
  warn.append(over, reload)
}

async function load() {
  status('Memuat…')
  const res = await fetch(`/api/text?${new URLSearchParams({ path: file })}`, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' })
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`)
  if (res.headers.get('x-truncated') === '1') throw new Error('Berkas lebih dari 2 MB, tidak bisa diedit di sini')
  mtime = Number(res.headers.get('x-mtime')) || 0
  const raw = new TextDecoder('utf-8').decode(await res.arrayBuffer())
  crlf = raw.includes('\r\n')
  const text = crlf ? raw.replace(/\r\n/g, '\n') : raw
  const lang = LANGS[ext]
  view?.destroy()
  host.replaceChildren()
  view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: text,
      extensions: [
        lineNumbers(), highlightActiveLineGutter(), cmHistory(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(),
        highlightActiveLine(), highlightSelectionMatches(), oneDark, EditorState.tabSize.of(2),
        ...(mobile ? [EditorView.lineWrapping] : []),
        ...(lang ? [lang()] : []),
        keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => (void save(), true) }, ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of(u => {
          if (u.docChanged) setDirty(!saved || !u.state.doc.eq(saved))
        }),
      ],
    }),
  })
  saved = view.state.doc
  dirty = false
  saveBtn.disabled = true
  setState('Tersimpan')
  tell('clean')
  view.focus()
}

const title = document.createElement('span')
title.className = 'name'
title.textContent = name
title.title = file
const sp = document.createElement('span')
sp.className = 'sp'
bar.append(title, stateEl, sp)
if (mobile) {
  const tool = (label: string, run: () => void) => {
    const b = document.createElement('button')
    b.textContent = label
    b.addEventListener('pointerdown', e => {
      e.preventDefault()
      run()
      view?.focus()
    })
    bar.append(b)
  }
  tool('↶', () => view && undo(view))
  tool('↷', () => view && redo(view))
  tool('Tab', () => view && indentWithTab.run?.(view))
}
saveBtn.onclick = () => void save()
bar.append(saveBtn)

if (!file || !token) status('Berkas tidak disebutkan', true)
else load().catch(e => (setState(''), status('Gagal membuka berkas: ' + (e instanceof Error ? e.message : String(e)), true)))
