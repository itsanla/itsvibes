// itsvibes TOTP: seed dari grup Cred berjenis TOTP disalin sekali saat online, disimpan terenkripsi
// (PBKDF2 + AES-GCM dengan sandi halaman Cred), lalu kodenya dihitung di browser tanpa jaringan.
// Data yang sudah dibuka disimpan di storage.session supaya popup tidak minta sandi tiap dibuka; hilang saat browser ditutup.

const SERVER = 'https://itsvibes.anla.my.id'
const ITER = 310000
const $ = id => document.getElementById(id)
const enc = new TextEncoder()

// ---------- kripto vault ----------
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)))
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0))

async function deriveKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function seal(password, data) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt)
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(data)))
  return { v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) }
}

async function open(password, vault) {
  const key = await deriveKey(password, unb64(vault.salt))
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(vault.iv) }, key, unb64(vault.ct))
  return JSON.parse(new TextDecoder().decode(pt))
}

// ---------- TOTP (RFC 6238), aturan sama dengan server/src/totp.ts ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const ALGOS = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' }

function base32(s) {
  const clean = s.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase()
  if (!clean) return null
  const out = []
  let bits = 0, acc = 0
  for (const ch of clean) {
    const v = B32.indexOf(ch)
    if (v < 0) return null
    acc = ((acc << 5) | v) & 0xffff
    bits += 5
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff) }
  }
  return out.length ? new Uint8Array(out) : null
}

function parseSeed(input) {
  const text = String(input ?? '').trim()
  if (!text) return null
  if (!/^otpauth:/i.test(text)) {
    const secret = base32(text)
    return secret ? { secret, digits: 6, period: 30, algo: 'SHA-1' } : null
  }
  try {
    const u = new URL(text)
    if (u.host.toLowerCase() !== 'totp') return null
    const secret = base32(u.searchParams.get('secret') ?? '')
    const digits = Number(u.searchParams.get('digits') ?? 6)
    const period = Number(u.searchParams.get('period') ?? 30)
    const algo = ALGOS[(u.searchParams.get('algorithm') ?? 'SHA1').toUpperCase()]
    if (!secret || !algo || !Number.isInteger(digits) || digits < 6 || digits > 8 || !Number.isInteger(period) || period < 1 || period > 300) return null
    return { secret, digits, period, algo }
  } catch {
    return null
  }
}

async function totpAt(p, ms) {
  const counter = Math.floor(ms / 1000 / p.period)
  const msg = new DataView(new ArrayBuffer(8))
  msg.setUint32(0, Math.floor(counter / 2 ** 32))
  msg.setUint32(4, counter >>> 0)
  const key = p.key ??= await crypto.subtle.importKey('raw', p.secret, { name: 'HMAC', hash: p.algo }, false, ['sign'])
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg.buffer))
  const o = h[h.length - 1] & 0x0f
  const n = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 10 ** p.digits
  return String(n).padStart(p.digits, '0')
}

// ---------- server ----------
async function api(path, { token, body, method } = {}) {
  const res = await fetch(SERVER + path, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new Error('Server itsvibes tidak terjangkau, cek koneksi') })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Server menjawab ${res.status}`)
  return data
}

// ambil seed semua grup TOTP; sandi Cred dipakai server untuk membuka nilai, lalu dipakai lagi di sini untuk mengenkripsi vault
async function fetchSeeds(token, password) {
  const [list, revealed] = [await api('/api/creds', { token }), await api('/api/cred-reveal', { token, body: { password } })]
  const totp = new Set(list.filter(g => g.type === 'TOTP').map(g => g.name))
  return revealed
    .filter(g => totp.has(g.name))
    .map(g => ({ name: g.name, seed: g.fields.find(f => f.key === 'SEED')?.value ?? '' }))
    .filter(g => g.seed)
}

async function saveVault(password, data) {
  await chrome.storage.local.set({ vault: await seal(password, data) })
  await chrome.storage.session.set({ data })
}

// ---------- tampilan ----------
let items = []
let used = {} // nama akun -> waktu terakhir kodenya disalin; dipakai untuk urutan daftar
let timer = 0

function show(view) {
  for (const id of ['setup', 'unlock', 'main']) $(id).hidden = id !== view
  $('sub').textContent = view === 'main' ? `${items.length} akun` : ''
  const first = $(view).querySelector('input')
  if (first) first.focus()
}

function say(text, ok = false) {
  $('msg').hidden = !text
  $('msg').textContent = text || ''
  $('msg').className = ok ? 'ok' : ''
}

async function busy(form, fn) {
  const btn = form.querySelector('button')
  btn.disabled = true
  say('')
  try { await fn() } catch (e) { say(e.message === 'The operation failed for an operation-specific reason' || e.name === 'OperationError' ? 'Sandi salah' : e.message) }
  finally { btn.disabled = false }
}

function ago(ts) {
  const m = Math.round((Date.now() - ts) / 60000)
  if (m < 1) return 'baru saja'
  if (m < 60) return `${m} menit lalu`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} jam lalu` : new Date(ts).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
}

// yang terakhir disalin di atas, sisanya urut nama
const byUse = (a, b) => (used[b.name] ?? 0) - (used[a.name] ?? 0) || a.name.localeCompare(b.name)

async function enter(data) {
  used = (await chrome.storage.local.get('used')).used ?? {}
  items = data.items.map(it => ({ ...it, p: parseSeed(it.seed) })).sort(byUse)
  $('synced').textContent = `Sinkron ${ago(data.synced)}`
  $('resync').hidden = true
  render()
  show('main')
  $('q').focus()
  clearInterval(timer)
  timer = setInterval(tick, 1000)
  tick()
}

function render() {
  const q = $('q').value.trim().toLowerCase()
  const list = $('list')
  list.replaceChildren()
  const shown = items.filter(it => it.name.toLowerCase().includes(q))
  if (!shown.length) {
    const li = document.createElement('li')
    li.className = 'empty'
    li.textContent = items.length ? 'Tidak ada yang cocok' : 'Belum ada grup TOTP di itsvibes Cred'
    list.append(li)
  }
  for (const it of shown) {
    const li = document.createElement('li')
    li.title = 'Klik untuk menyalin'
    const name = document.createElement('span')
    name.className = 'name'
    name.textContent = it.name
    li.append(name)
    if (!it.p) {
      const bad = document.createElement('span')
      bad.className = 'bad'
      bad.textContent = 'SEED tidak valid'
      li.append(bad)
      li.style.cursor = 'default'
    } else {
      it.codeEl = document.createElement('span')
      it.codeEl.className = 'code'
      it.leftEl = document.createElement('span')
      it.leftEl.className = 'left'
      li.append(it.codeEl, it.leftEl)
      li.addEventListener('click', () => copy(it, li))
    }
    list.append(li)
  }
}

async function tick() {
  const now = Date.now()
  for (const it of items) {
    if (!it.p || !it.codeEl?.isConnected) continue
    it.code = await totpAt(it.p, now)
    const left = it.p.period - Math.floor(now / 1000) % it.p.period
    const half = Math.ceil(it.code.length / 2)
    it.codeEl.textContent = `${it.code.slice(0, half)} ${it.code.slice(half)}`
    it.codeEl.classList.toggle('soon', left <= 5)
    it.leftEl.textContent = `${left}`
  }
}

async function copy(it, li) {
  if (!it.code) return
  await navigator.clipboard.writeText(it.code)
  used[it.name] = Date.now()
  await chrome.storage.local.set({ used })
  items.sort(byUse) // urutan baru dipakai saat popup dibuka lagi atau pencarian berubah, supaya baris tidak loncat di bawah kursor
  li.classList.add('copied')
  say(`Kode ${it.name} disalin`, true)
  setTimeout(() => li.classList.remove('copied'), 1200)
}

// ---------- alur ----------
$('setup').addEventListener('submit', e => {
  e.preventDefault()
  const f = e.target
  busy(f, async () => {
    const password = f.password.value
    const { token } = await api('/api/pair', { body: { code: f.code.value.trim(), name: 'Brave TOTP' } })
    const data = { token, items: await fetchSeeds(token, password), synced: Date.now() }
    await saveVault(password, data)
    f.reset()
    await enter(data)
  })
})

$('unlock').addEventListener('submit', e => {
  e.preventDefault()
  const f = e.target
  busy(f, async () => {
    const { vault } = await chrome.storage.local.get('vault')
    const data = await open(f.password.value, vault)
    await chrome.storage.session.set({ data })
    f.reset()
    await enter(data)
  })
})

$('resync').addEventListener('submit', e => {
  e.preventDefault()
  const f = e.target
  busy(f, async () => {
    const password = f.password.value
    const { data: old } = await chrome.storage.session.get('data')
    const data = { ...old, items: await fetchSeeds(old.token, password), synced: Date.now() }
    await saveVault(password, data)
    f.reset()
    await enter(data)
    say(`Sinkron selesai, ${data.items.length} akun`, true)
  })
})

$('sync').addEventListener('click', () => {
  $('resync').hidden = !$('resync').hidden
  if (!$('resync').hidden) $('resync').password.focus()
})

$('lock').addEventListener('click', async () => {
  clearInterval(timer)
  items = []
  await chrome.storage.session.remove('data')
  say('')
  show('unlock')
})

$('reset').addEventListener('click', async e => {
  e.preventDefault()
  if (!confirm('Hapus seed tersimpan di browser ini? Perlu kode pairing baru untuk menghubungkan ulang.')) return
  await chrome.storage.local.clear()
  await chrome.storage.session.clear()
  show('setup')
})

$('q').addEventListener('input', () => { render(); tick() })
// Enter di kotak cari menyalin kode pertama yang tampil
$('q').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return
  const it = items.find(x => x.p && x.codeEl?.isConnected)
  if (it) copy(it, it.codeEl.parentElement)
})

;(async () => {
  const { data } = await chrome.storage.session.get('data')
  if (data) return enter(data)
  const { vault } = await chrome.storage.local.get('vault')
  show(vault ? 'unlock' : 'setup')
})()
