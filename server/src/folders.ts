import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { STATE_DIR } from './config.ts'
import type { FolderShortcut, TreeEntry, TreeListing, TreeSearch, TreeSearchHit } from '../../shared/protocol.ts'

// Mode Folder di sidebar web: pintasan folder (disimpan di Bima supaya laptop dan HP melihat daftar yang sama)
// dan pohon berkas yang dimuat satu folder per permintaan. Hanya membaca: tidak ada buat/hapus/ganti nama berkas.

const FILE = path.join(STATE_DIR, 'folders.json')
const MAX_SHORTCUTS = 100
const MAX_ENTRIES = 2000 // folder berisi ribuan berkas dipotong, sisanya hanya dihitung
const MAX_COUNTED = 300 // jumlah isi subfolder hanya dihitung kalau subfolder sebanyak ini atau kurang
// disembunyikan bawaan, tampil lewat "Tampilkan semua"
const HIDDEN = new Set(['node_modules', '.next', '.git', 'dist', 'build', '.venv', '__pycache__', '.cache', '.expo', '.turbo', '.DS_Store'])

export class FolderError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// folder yang sama dengan pratinjau berkas (/api/file), supaya berkas di pohon selalu bisa dibuka di drawer
function roots(): string[] {
  return [os.homedir(), '/Data_A/project', '/tmp'].flatMap(r => {
    try {
      return [fs.realpathSync(r)]
    } catch {
      return []
    }
  })
}

// path dari klien (absolut atau ~/...) diselesaikan dulu (realpath) supaya ../ dan symlink keluar folder yang diizinkan tidak lolos
export function resolveDir(raw: string): string {
  let p = String(raw ?? '').trim()
  if (!p) throw new FolderError(400, 'Path kosong')
  if (p === '~' || p.startsWith('~/')) p = path.join(os.homedir(), p.slice(1))
  if (!path.isAbsolute(p)) throw new FolderError(400, 'Pakai path absolut (/...) atau ~/...')
  let real: string
  try {
    real = fs.realpathSync(p)
  } catch {
    throw new FolderError(404, 'Folder tidak ditemukan: ' + p)
  }
  if (!roots().some(r => real === r || real.startsWith(r + path.sep))) throw new FolderError(403, 'Folder ini di luar folder yang diizinkan (~, /Data_A/project, /tmp)')
  if (!fs.statSync(real).isDirectory()) throw new FolderError(400, 'Bukan folder: ' + p)
  try {
    fs.accessSync(real, fs.constants.R_OK | fs.constants.X_OK)
  } catch {
    throw new FolderError(403, 'Folder tidak bisa dibaca server')
  }
  return real
}

// ---------- pintasan ----------

function readShortcuts(): FolderShortcut[] {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8')) as { shortcuts?: FolderShortcut[] } | null
    if (!Array.isArray(data?.shortcuts)) throw new Error('bentuk folders.json tidak dikenal')
    return data.shortcuts
  } catch (e) {
    // belum pernah dipakai: mulai dengan home saja (langsung disimpan supaya id-nya tetap)
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return writeShortcuts([{ id: newId(), label: 'Home', path: os.homedir() }])
    // berkas rusak: disalin dulu dan tidak ditimpa, supaya pintasan lama masih bisa diselamatkan
    try {
      fs.copyFileSync(FILE, FILE + '.bad')
    } catch {
      // tidak terbaca sama sekali: pesan di bawah tetap muncul
    }
    throw new FolderError(500, `folders.json tidak bisa dibaca (salinannya di ${FILE}.bad). Perbaiki atau hapus berkas itu di Bima.`)
  }
}

function writeShortcuts(list: FolderShortcut[]): FolderShortcut[] {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  const tmp = FILE + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify({ shortcuts: list }, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, FILE)
  return list
}

const newId = () => crypto.randomBytes(4).toString('hex')
const cleanLabel = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)

export function addShortcut(rawPath: unknown, rawLabel?: unknown): FolderShortcut[] {
  const real = resolveDir(String(rawPath ?? ''))
  const list = readShortcuts()
  if (list.some(s => s.path === real)) throw new FolderError(409, 'Folder ini sudah ada di daftar')
  if (list.length >= MAX_SHORTCUTS) throw new FolderError(400, `Maksimal ${MAX_SHORTCUTS} pintasan`)
  const label = cleanLabel(rawLabel) || (real === os.homedir() ? 'Home' : path.basename(real))
  return writeShortcuts([...list, { id: newId(), label, path: real }])
}

export function renameShortcut(id: string, rawLabel: unknown): FolderShortcut[] {
  const label = cleanLabel(rawLabel)
  if (!label) throw new FolderError(400, 'Nama kosong')
  const list = readShortcuts()
  const s = list.find(x => x.id === id)
  if (!s) throw new FolderError(404, 'Pintasan tidak ditemukan')
  s.label = label
  return writeShortcuts(list)
}

// format pintasan: folder biasa atau kode
export function formatShortcut(id: string, code: boolean): FolderShortcut[] {
  const list = readShortcuts()
  const s = list.find(x => x.id === id)
  if (!s) throw new FolderError(404, 'Pintasan tidak ditemukan')
  if (code) s.code = true
  else delete s.code
  return writeShortcuts(list)
}

export function removeShortcut(id: string): FolderShortcut[] {
  const list = readShortcuts()
  if (!list.some(x => x.id === id)) throw new FolderError(404, 'Pintasan tidak ditemukan')
  return writeShortcuts(list.filter(x => x.id !== id))
}

// urutan baru dari klien; id yang tidak dikenal diabaikan, pintasan yang tidak disebut tetap di belakang
export function orderShortcuts(ids: unknown): FolderShortcut[] {
  if (!Array.isArray(ids)) throw new FolderError(400, 'ids harus berupa daftar')
  const list = readShortcuts()
  const byId = new Map(list.map(s => [s.id, s]))
  const head = [...new Set(ids.map(String))].flatMap(id => byId.get(id) ?? [])
  return writeShortcuts([...head, ...list.filter(s => !head.includes(s))])
}

// ---------- git ----------

const run = (cwd: string, args: string[], input?: string) =>
  new Promise<string>((resolve, reject) => {
    // GIT_OPTIONAL_LOCKS=0: status tidak menulis index.lock, jadi tidak berebut dengan git yang sedang dipakai agen lain
    const p = execFile('git', ['-C', cwd, ...args], { timeout: 4000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }, (err, out) => {
      // check-ignore keluar dengan kode 1 kalau tidak ada yang diabaikan
      if (err && !(args[0] === 'check-ignore' && (err as { code?: unknown }).code === 1)) reject(err)
      else resolve(out)
    })
    if (input !== undefined) p.stdin?.end(input)
  })

function repoOf(dir: string): string | null {
  for (let d = dir; ; d = path.dirname(d)) {
    if (path.basename(d) === '.git') return null // isi folder .git sendiri
    if (fs.existsSync(path.join(d, '.git'))) return d
    if (d === path.dirname(d)) return null
  }
}

// kode satu huruf dari kolom XY git status --porcelain
function code(xy: string): string {
  if (xy === '??') return '?'
  if (xy.includes('U') || xy === 'AA' || xy === 'DD') return 'U'
  if (xy[0] === 'A') return 'A'
  if (xy[0] === 'R' || xy[0] === 'C') return 'R'
  if (xy.includes('D')) return 'D'
  return 'M'
}

// status per repo disimpan sebentar: satu folder yang dibuka memicu banyak permintaan berurutan (folder dan subfolder)
const statusCache = new Map<string, { at: number; p: Promise<Map<string, string> | null> }>()
// fresh: tombol muat ulang; tetap berbagi hasil 1 detik karena semua folder yang terbuka dimuat ulang bersamaan
function repoStatus(repo: string, fresh = false): Promise<Map<string, string> | null> {
  const hit = statusCache.get(repo)
  if (hit && Date.now() - hit.at < (fresh ? 1000 : 5000)) return hit.p
  const p = run(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=normal']).then(
    out => {
      const map = new Map<string, string>()
      const parts = out.split('\0')
      for (let i = 0; i < parts.length; i++) {
        const e = parts[i]
        if (e.length < 4) continue
        map.set(e.slice(3), code(e.slice(0, 2)))
        if (e[0] === 'R' || e[0] === 'C') i++ // path asal rename
      }
      return map
    },
    () => null, // bukan repo yang bisa dibaca (dubious ownership, timeout): tanpa tanda
  )
  statusCache.set(repo, { at: Date.now(), p })
  if (statusCache.size > 50) statusCache.delete(statusCache.keys().next().value!)
  return p
}

// ---------- pohon berkas ----------

export async function listDir(raw: string, all: boolean, fresh = false): Promise<TreeListing> {
  const dir = resolveDir(raw)
  let dirents: fs.Dirent[]
  try {
    dirents = await fs.promises.readdir(dir, { withFileTypes: true })
  } catch {
    throw new FolderError(403, 'Folder tidak bisa dibaca server')
  }
  const entries: TreeEntry[] = await Promise.all(dirents.map(async d => {
    const e: TreeEntry = { name: d.name, dir: d.isDirectory() }
    // waktu dan ukuran untuk urutan dan tampilan kotak; symlink dinilai dari tujuan sebenarnya
    const st = await fs.promises.stat(path.join(dir, d.name)).catch(() => null)
    if (st) {
      e.mtime = Math.round(st.mtimeMs)
      e.size = st.size
      e.dir = st.isDirectory()
    }
    if (d.isSymbolicLink()) e.link = true
    return e
  }))

  const repo = repoOf(dir)
  const rel = repo ? path.relative(repo, dir) : ''
  // nama yang cocok dengan .gitignore proyek (termasuk .gitignore bertingkat dan exclude global): satu proses git per folder
  const ignored = new Set<string>()
  if (repo && entries.length) {
    const base = rel.split(path.sep).join('/')
    const asked = entries.filter(e => !HIDDEN.has(e.name)).map(e => path.posix.join(base, e.name) + (e.dir ? '/' : ''))
    // folder yang dibuka ikut ditanyakan: kalau ia sendiri diabaikan (pintasan ke dist/ misalnya), isinya tetap tampil
    if (base) asked.push(base + '/')
    const out = asked.length ? await run(repo, ['check-ignore', '-z', '--stdin'], asked.join('\0') + '\0').catch(() => '') : ''
    const hits = out.split('\0').filter(Boolean)
    if (!hits.includes(base + '/')) for (const p of hits) ignored.add(p.replace(/\/$/, '').split('/').pop()!)
  }
  for (const e of entries) if (HIDDEN.has(e.name) || ignored.has(e.name)) e.hidden = true

  if (repo) {
    const status = await repoStatus(repo, fresh)
    if (status) {
      const prefix = rel ? rel.split(path.sep).join('/') + '/' : ''
      const byName = new Map(entries.map(e => [e.name, e]))
      for (const [p, c] of status) {
        // folder baru yang belum dilacak tercatat sebagai "a/b/"; isinya ikut ditandai
        if (p.endsWith('/') && prefix.startsWith(p)) {
          for (const e of entries) e.git = '?'
          break
        }
        if (!p.startsWith(prefix)) continue
        const rest = p.slice(prefix.length).replace(/\/$/, '')
        const slash = rest.indexOf('/')
        const e = byName.get(slash < 0 ? rest : rest.slice(0, slash))
        // folder yang isinya berubah ditandai '*', berkas memakai kodenya sendiri
        if (e && !e.git) e.git = e.dir && slash >= 0 ? '*' : c
      }
    }
  }

  const shown = entries.filter(e => all || !e.hidden)
  shown.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, 'id', { numeric: true, sensitivity: 'base' }) : a.dir ? -1 : 1))
  const out = shown.slice(0, MAX_ENTRIES)
  // jumlah isi subfolder (tanpa yang disembunyikan bawaan); folder raksasa dilewati supaya tetap cepat
  const dirs = out.filter(e => e.dir)
  if (dirs.length <= MAX_COUNTED) {
    await Promise.all(dirs.map(async e => {
      const names = await fs.promises.readdir(path.join(dir, e.name)).catch(() => null)
      if (names) e.count = all ? names.length : names.filter(n => !HIDDEN.has(n)).length
    }))
  }
  return { path: dir, repo: repo ?? undefined, entries: out, hidden: entries.length - shown.length, truncated: shown.length - out.length }
}

// ---------- pencarian berkas ----------

const SEARCH_MAX = 200 // hasil dipotong, sisanya hanya dihitung
const SEARCH_DIRS = 400 // sebanyak ini folder yang boleh dimasuki satu pencarian
const SEARCH_DEPTH = 8

// tanpa repo git: telusuri folder anak sendiri, aturan sembunyi sama seperti pohon
async function walkSearch(dir: string, depth: number, all: boolean, q: string, out: TreeSearchHit[], budget: { dirs: number }) {
  if (depth <= 0 || budget.dirs <= 0 || out.length >= SEARCH_MAX) return
  budget.dirs--
  const dirents = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => null)
  if (!dirents) return
  for (const d of dirents) {
    if (out.length >= SEARCH_MAX || budget.dirs <= 0) return
    if (!all && HIDDEN.has(d.name)) continue
    const p = path.join(dir, d.name)
    if (d.isDirectory()) await walkSearch(p, depth - 1, all, q, out, budget)
    else if (d.name.toLowerCase().includes(q)) out.push({ name: d.name, path: p })
  }
}

// mencari berkas hanya di dalam folder yang dibuka beserta anak-anaknya
export async function searchDir(raw: string, rawQ: string, all: boolean): Promise<TreeSearch> {
  const dir = resolveDir(raw)
  const q = String(rawQ ?? '').trim().toLowerCase()
  if (!q) throw new FolderError(400, 'Kata kunci pencarian kosong')
  let hits: TreeSearchHit[] = []
  const repo = repoOf(dir)
  if (repo && !all) {
    // satu proses git untuk seluruh repo: berkas terlacak plus yang belum dilacak dan tidak diabaikan,
    // supaya hasilnya sama dengan yang tampil di pohon
    const rel = path.relative(repo, dir)
    const prefix = rel ? rel.split(path.sep).join('/') + '/' : ''
    const out = await run(repo, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).catch(() => '')
    for (const p of out.split('\0')) {
      if (!p || !p.startsWith(prefix)) continue
      const rest = p.slice(prefix.length)
      if (rest.split('/').some(seg => HIDDEN.has(seg))) continue
      const name = p.split('/').pop()!
      if (name.toLowerCase().includes(q)) hits.push({ name, path: path.join(repo, p) })
    }
  } else {
    await walkSearch(dir, SEARCH_DEPTH, all, q, hits, { dirs: SEARCH_DIRS })
  }
  hits.sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true, sensitivity: 'base' }) || a.path.localeCompare(b.path))
  const truncated = Math.max(0, hits.length - SEARCH_MAX)
  return { path: dir, q: String(rawQ ?? '').trim(), entries: hits.slice(0, SEARCH_MAX), truncated }
}

// ---------- rute HTTP (dipanggil index.ts setelah token diperiksa) ----------

export async function foldersApi(method: string, url: URL, input: Record<string, unknown>): Promise<[number, unknown]> {
  try {
    if (url.pathname === '/api/tree/search' && method === 'GET') return [200, await searchDir(url.searchParams.get('path') ?? '', url.searchParams.get('q') ?? '', url.searchParams.get('all') === '1')]
    if (url.pathname === '/api/tree' && method === 'GET') return [200, await listDir(url.searchParams.get('path') ?? '', url.searchParams.get('all') === '1', url.searchParams.get('fresh') === '1')]
    if (url.pathname === '/api/folders') {
      if (method === 'GET') return [200, readShortcuts()]
      if (method === 'POST') return [200, addShortcut(input.path, input.label)]
    }
    if (url.pathname === '/api/folders/order' && method === 'PUT') return [200, orderShortcuts(input.ids)]
    const m = /^\/api\/folders\/([0-9a-f]{8})$/.exec(url.pathname)
    if (m && method === 'PATCH') return [200, typeof input.code === 'boolean' ? formatShortcut(m[1], input.code) : renameShortcut(m[1], input.label)]
    if (m && method === 'DELETE') return [200, removeShortcut(m[1])]
    return [404, { error: 'Tidak ada' }]
  } catch (e) {
    if (e instanceof FolderError) return [e.status, { error: e.message }]
    throw e
  }
}
