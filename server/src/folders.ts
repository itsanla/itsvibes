import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { STATE_DIR } from './config.ts'
import type { FolderShortcut, TreeEntry, TreeListing, TreeSearch, TreeSearchHit } from '../../shared/protocol.ts'

// Mode Folder di sidebar web: pintasan folder (disimpan di Bima supaya laptop dan HP melihat daftar yang sama)
// dan pohon berkas yang dimuat satu folder per permintaan. Hanya membaca: tidak ada buat/hapus/ganti nama berkas.
// Unduhan berkas dan ZIP ada di download.ts.

const FILE = path.join(STATE_DIR, 'folders.json')
const MAX_SHORTCUTS = 100
const MAX_ENTRIES = 2000 // folder berisi ribuan berkas dipotong, sisanya hanya dihitung
const MAX_COUNTED = 300 // jumlah isi subfolder hanya dihitung kalau subfolder sebanyak ini atau kurang
// disembunyikan bawaan, tampil lewat "Tampilkan semua"
export const HIDDEN = new Set(['node_modules', '.next', '.git', 'dist', 'build', '.venv', '__pycache__', '.cache', '.expo', '.turbo', '.DS_Store'])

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

export const inRoots = (real: string) => roots().some(r => real === r || real.startsWith(r + path.sep))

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
  if (!inRoots(real)) throw new FolderError(403, 'Folder ini di luar folder yang diizinkan (~, /Data_A/project, /tmp)')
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

// ---------- pencarian berkas dan folder ----------

const SEARCH_MAX = 200 // hasil dipotong, sisanya hanya dihitung
const SEARCH_MS = 6000 // folder sebesar home tidak ditelusuri sampai habis; yang belum sempat dilaporkan lewat `partial`
const SEARCH_PARALLEL = 24

// isi repo git tanpa yang diabaikan .gitignore, supaya hasilnya sama dengan yang tampil di pohon. null: telusuri biasa saja
// (bukan repo, tidak bisa dibaca git, atau folder yang dibuka sendiri diabaikan, misalnya dist/)
async function repoFiles(dir: string): Promise<{ files: string[]; dirs: string[] } | null> {
  const out = await run(dir, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).catch(() => '')
  if (!out) return null
  const files: string[] = []
  const dirs: string[] = [] // repo lain di dalam repo ini, tercatat sebagai "nama/"
  for (const p of new Set(out.split('\0'))) {
    if (!p || p.split('/').some(seg => HIDDEN.has(seg))) continue
    if (p.endsWith('/')) dirs.push(p.slice(0, -1))
    else files.push(p)
  }
  return { files, dirs }
}

// Mencari di dalam folder yang dibuka beserta semua anaknya. Setiap kata harus ada di path (relatif), minimal satu di namanya;
// kata yang memuat garis miring dicocokkan ke path saja.
export async function searchDir(raw: string, rawQ: string, all: boolean, withDirs = false): Promise<TreeSearch> {
  const root = resolveDir(raw)
  const q = String(rawQ ?? '').trim()
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) throw new FolderError(400, 'Kata kunci pencarian kosong')
  const found = new Map<string, TreeSearchHit & { rel: string; rank: number }>()
  const test = (rel: string, dir: boolean) => {
    if (dir && !withDirs) return
    const low = rel.toLowerCase()
    const name = low.slice(low.lastIndexOf('/') + 1)
    if (!words.every(w => low.includes(w)) || !words.some(w => w.includes('/') || name.includes(w))) return
    const rank = name === words[0] || name.replace(/\.[^.]+$/, '') === words[0] ? 0 : name.startsWith(words[0]) ? 1 : name.includes(words[0]) ? 2 : 3
    found.set(rel, { name: rel.slice(rel.lastIndexOf('/') + 1), path: path.join(root, rel), ...(dir ? { dir: true } : {}), rel, rank })
  }
  const until = Date.now() + SEARCH_MS
  // melebar per tingkat: folder yang dekat selalu terbaca lebih dulu, satu subfolder besar tidak menghabiskan jatah yang lain
  let level = ['']
  const repoRoot = repoOf(root)
  while (level.length && Date.now() < until) {
    const next: string[] = []
    const queue = level.values()
    const left: string[] = []
    await Promise.all(Array.from({ length: SEARCH_PARALLEL }, async () => {
      for (const rel of queue) {
        if (Date.now() >= until) {
          left.push(rel)
          continue
        }
        const abs = path.join(root, rel)
        if (!all && (rel ? fs.existsSync(path.join(abs, '.git')) : repoRoot)) {
          const git = await repoFiles(abs)
          if (git) {
            const seen = new Set<string>()
            for (const p of git.files) {
              test(rel ? `${rel}/${p}` : p, false)
              for (let i = p.lastIndexOf('/'); i > 0; i = p.lastIndexOf('/', i - 1)) {
                const d = p.slice(0, i)
                if (seen.has(d)) break
                seen.add(d)
                test(rel ? `${rel}/${d}` : d, true)
              }
            }
            for (const d of git.dirs) {
              const r = rel ? `${rel}/${d}` : d
              test(r, true)
              next.push(r)
            }
            continue
          }
        }
        const dirents = await fs.promises.readdir(abs, { withFileTypes: true }).catch(() => null)
        for (const d of dirents ?? []) {
          if (!all && HIDDEN.has(d.name)) continue
          const r = rel ? `${rel}/${d.name}` : d.name
          if (d.isDirectory()) {
            test(r, true)
            next.push(r)
          } else if (d.isSymbolicLink()) {
            // tujuan tautan tidak ditelusuri (bisa berputar), tetapi jenisnya harus benar supaya folder tidak dibuka sebagai berkas
            const st = await fs.promises.stat(path.join(abs, d.name)).catch(() => null)
            test(r, !!st?.isDirectory())
          } else test(r, false)
        }
      }
    }))
    level = left.length ? left : next
  }
  const depth = (r: string) => r.split('/').length
  const hits = [...found.values()].sort((a, b) =>
    a.rank - b.rank || Number(!!b.dir) - Number(!!a.dir) || depth(a.rel) - depth(b.rel) || a.rel.localeCompare(b.rel, 'id', { numeric: true, sensitivity: 'base' }))
  // berkas yang sudah dihapus tetapi masih tercatat di git tidak bisa dibuka
  const top = hits.slice(0, SEARCH_MAX * 2)
  const alive = await Promise.all(top.map(h => fs.promises.lstat(h.path).then(() => true, () => false)))
  const entries = top.filter((_, i) => alive[i]).slice(0, SEARCH_MAX)
  const gone = alive.filter(x => !x).length
  return {
    path: root, q, entries: entries.map(({ name, path: p, dir }) => ({ name, path: p, ...(dir ? { dir } : {}) })),
    truncated: hits.length - gone - entries.length, ...(level.length ? { partial: true } : {}),
  }
}

// ---------- rute HTTP (dipanggil index.ts setelah token diperiksa) ----------

export async function foldersApi(method: string, url: URL, input: Record<string, unknown>): Promise<[number, unknown]> {
  try {
    if (url.pathname === '/api/tree/search' && method === 'GET') return [200, await searchDir(url.searchParams.get('path') ?? '', url.searchParams.get('q') ?? '', url.searchParams.get('all') === '1', url.searchParams.get('dirs') === '1')]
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
