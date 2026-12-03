// Uji mode Folder (pintasan + pohon berkas) tanpa memakai kuota. Jalankan terhadap server uji, bukan service produksi,
// dengan HOME dan ITSVIBES_STATE sementara supaya folders.json dan kredensial asli tidak tersentuh:
//   HOME=/tmp/ivt-home ITSVIBES_STATE=/tmp/ivt-home/state ITSVIBES_CONFIG=/tmp/ivt-home/config ITSVIBES_BROWSER=0 \
//     ITSVIBES_HOST=127.0.0.1 ITSVIBES_PORT=6799 node src/index.ts
// Pakai: ITSVIBES_URL=http://127.0.0.1:6799 ITSVIBES_TOKEN=... node test/folders.ts
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const url = process.env.ITSVIBES_URL!
const token = process.env.ITSVIBES_TOKEN!
const ok = (n: string, c: boolean, i: unknown = '') => { console.log(`${c ? 'OK  ' : 'GAGAL'} ${n}`, i); if (!c) process.exitCode = 1 }
const call = async (p: string, method = 'GET', body?: unknown, auth = true) => {
  const headers: Record<string, string> = auth ? { authorization: `Bearer ${token}` } : {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(url + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, data: (await res.json()) as any }
}
const tree = (p: string, all = false) => call(`/api/tree?path=${encodeURIComponent(p)}${all ? '&all=1' : ''}`)

// repo uji: berkas berubah, berkas baru, folder baru, .gitignore, node_modules, symlink keluar folder yang diizinkan
const root = '/tmp/ivt-folders'
fs.rmSync(root, { recursive: true, force: true })
const repo = path.join(root, 'proj')
fs.mkdirSync(path.join(repo, 'src/lib'), { recursive: true })
fs.mkdirSync(path.join(repo, 'node_modules/x'), { recursive: true })
fs.mkdirSync(path.join(repo, 'logs'), { recursive: true })
fs.writeFileSync(path.join(repo, '.gitignore'), 'logs/\n*.tmp\n')
fs.writeFileSync(path.join(repo, 'a.ts'), 'a\n')
fs.writeFileSync(path.join(repo, 'src/lib/b.ts'), 'b\n')
fs.writeFileSync(path.join(repo, 'src/c10.ts'), 'c\n')
fs.writeFileSync(path.join(repo, 'src/c9.ts'), 'c\n')
const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'pipe' })
git('init', '-q')
git('add', '.')
git('commit', '-qm', 'awal')
fs.writeFileSync(path.join(repo, 'a.ts'), 'a2\n')
fs.writeFileSync(path.join(repo, 'src/lib/b.ts'), 'b2\n')
fs.writeFileSync(path.join(repo, 'baru.ts'), 'n\n')
fs.writeFileSync(path.join(repo, 'x.tmp'), 't\n')
fs.mkdirSync(path.join(repo, 'fresh'))
fs.writeFileSync(path.join(repo, 'fresh/f.ts'), 'f\n')
fs.symlinkSync('/etc', path.join(root, 'keluar'))

ok('tanpa token ditolak', (await call('/api/folders', 'GET', undefined, false)).status === 401)

// ---------- pohon ----------
const t = await tree(repo)
const names = t.data.entries.map((e: any) => e.name)
const by = (n: string) => t.data.entries.find((e: any) => e.name === n)
ok('daftar folder repo', t.status === 200 && t.data.repo === repo, names)
ok('folder dulu, lalu berkas', names.indexOf('src') < names.indexOf('a.ts') && names.indexOf('fresh') < names.indexOf('a.ts'))
ok('node_modules, .git, .gitignore-an disembunyikan', !names.includes('node_modules') && !names.includes('.git') && !names.includes('logs') && !names.includes('x.tmp'), t.data.hidden)
ok('jumlah disembunyikan', t.data.hidden === 4, t.data.hidden)
ok('status git berkas', by('a.ts')?.git === 'M' && by('baru.ts')?.git === '?', [by('a.ts'), by('baru.ts')])
ok('folder berisi perubahan ditandai *', by('src')?.git === '*' && by('fresh')?.git === '?', [by('src'), by('fresh')])
ok('jumlah isi folder', by('src')?.count === 3, by('src'))
const all = await tree(repo, true)
const hid = (n: string) => all.data.entries.find((e: any) => e.name === n)
ok('tampilkan semua', hid('node_modules')?.hidden === true && hid('logs')?.hidden === true && hid('.git')?.hidden === true && all.data.hidden === 0)
const sub = await tree(path.join(repo, 'src'))
ok('urutan angka alami', sub.data.entries.map((e: any) => e.name).join() === 'lib,c9.ts,c10.ts', sub.data.entries.map((e: any) => e.name))
ok('status di subfolder', sub.data.entries.find((e: any) => e.name === 'lib')?.git === '*')
const fresh = await tree(path.join(repo, 'fresh'))
ok('isi folder baru ditandai ?', fresh.data.entries[0]?.git === '?', fresh.data.entries)
const logs = await tree(path.join(repo, 'logs'))
ok('folder yang diabaikan tetap bisa dibuka langsung', logs.status === 200)

// ---------- keamanan path ----------
ok('/etc ditolak', (await tree('/etc')).status === 403)
ok('../ keluar folder ditolak', (await tree(`${root}/../../etc`)).status === 403)
ok('symlink keluar folder ditolak', (await tree(path.join(root, 'keluar'))).status === 403)
ok('symlink keluar tetap terlihat sebagai folder', (await tree(root)).data.entries.find((e: any) => e.name === 'keluar')?.link === true)
ok('path relatif ditolak', (await tree('proj')).status === 400)
ok('berkas bukan folder', (await tree(path.join(repo, 'a.ts'))).status === 400)
ok('tidak ada', (await tree(path.join(root, 'tidak-ada'))).status === 404)

// ---------- pintasan ----------
let r = await call('/api/folders')
ok('awal: hanya Home', r.status === 200 && r.data.length === 1 && r.data[0].label === 'Home', r.data)
const home = r.data[0].id
r = await call('/api/folders', 'POST', { path: repo, label: '  Proyek   Uji ' })
const added = r.data.find((s: any) => s.path === repo)
ok('tambah pintasan', r.status === 200 && added?.label === 'Proyek Uji', r.data)
ok('id Home tetap', r.data[0].id === home, r.data[0])
ok('tambah ganda ditolak', (await call('/api/folders', 'POST', { path: repo + '/' })).status === 409)
ok('tambah berkas ditolak', (await call('/api/folders', 'POST', { path: path.join(repo, 'a.ts') })).status === 400)
ok('tambah di luar folder diizinkan ditolak', (await call('/api/folders', 'POST', { path: '/etc' })).status === 403)
r = await call('/api/folders', 'POST', { path: path.join(repo, 'src') })
ok('label bawaan = nama folder', r.data.at(-1)?.label === 'src', r.data.at(-1))
r = await call(`/api/folders/${added.id}`, 'PATCH', { label: 'POC Uji' })
ok('ubah nama', r.data.find((s: any) => s.id === added.id)?.label === 'POC Uji')
const ids = r.data.map((s: any) => s.id).reverse()
r = await call('/api/folders/order', 'PUT', { ids: [ids[0], 'deadbeef'] })
ok('urutan baru, id asing diabaikan', r.data[0].id === ids[0] && r.data.length === 3, r.data.map((s: any) => s.label))
r = await call(`/api/folders/${added.id}`, 'DELETE')
ok('hapus pintasan', r.status === 200 && !r.data.some((s: any) => s.id === added.id) && fs.existsSync(repo))
ok('hapus id tidak ada', (await call(`/api/folders/${added.id}`, 'DELETE')).status === 404)
r = await call('/api/folders')
ok('tersimpan di server', r.data.length === 2)
// kembalikan ke keadaan awal supaya uji bisa diulang
for (const s of r.data) if (s.id !== home) await call(`/api/folders/${s.id}`, 'DELETE')

fs.rmSync(root, { recursive: true, force: true })
