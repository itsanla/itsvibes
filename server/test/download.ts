// Uji unduhan mode Folder (/api/download) tanpa memakai kuota. Jalankan terhadap server uji dengan HOME, ITSVIBES_CONFIG,
// dan ITSVIBES_STATE sementara di /tmp (lihat test/folders.ts); jalankan uji ini dengan variabel yang sama.
// Pakai: ITSVIBES_CONFIG=/tmp/... ITSVIBES_STATE=/tmp/... ITSVIBES_URL=http://127.0.0.1:6799 ITSVIBES_TOKEN=... node test/download.ts
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const { CRED_FILE, HISTORY_DIR } = await import('../src/creds.ts')
// penjaga: uji ini menulis berkas kredensial tiruan, jadi tidak boleh pernah mengenai folder asli
if (!CRED_FILE.startsWith('/tmp/')) throw new Error('jalankan dengan ITSVIBES_CONFIG di /tmp')

const url = process.env.ITSVIBES_URL!
const token = process.env.ITSVIBES_TOKEN!
const ok = (n: string, c: boolean, i: unknown = '') => { console.log(`${c ? 'OK  ' : 'GAGAL'} ${n}`, c ? '' : i); if (!c) process.exitCode = 1 }
const ask = async (paths: string[], all = false, auth = true) => {
  const res = await fetch(`${url}/api/download`, { method: 'POST', headers: auth ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ paths, all }) })
  return { status: res.status, data: (await res.json()) as any }
}

const root = '/tmp/ivt-download'
fs.rmSync(root, { recursive: true, force: true })
const out = path.join(root, 'out')
const src = path.join(root, 'musik')
for (const d of [out, path.join(src, 'sub'), path.join(src, 'kosong'), path.join(src, 'node_modules')]) fs.mkdirSync(d, { recursive: true })
const song = crypto.randomBytes(3_000_000)
const songName = "1. Tangih di Rantau — Zalmon (é) 'x'.mp3"
fs.writeFileSync(path.join(src, songName), song)
fs.writeFileSync(path.join(src, 'sub/catatan.txt'), 'halo\n'.repeat(1000))
fs.writeFileSync(path.join(src, 'node_modules/x.js'), 'x')
fs.symlinkSync('/etc/hostname', path.join(src, 'keluar'))
fs.symlinkSync('/etc', path.join(src, 'folder-keluar'))
fs.writeFileSync(path.join(src, 'terkunci'), 'x')
fs.chmodSync(path.join(src, 'terkunci'), 0)
execFileSync('mkfifo', [path.join(src, 'pipa')])

async function get(ticket: { id: string }, as: string) {
  const res = await fetch(`${url}/api/download/${ticket.id}`) // tanpa token: seperti diklik browser
  const file = path.join(out, as)
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
  return { res, file }
}
// isi ZIP dibaca pustaka lain (python), sekaligus memeriksa CRC tiap berkas
const unzip = (file: string): Record<string, string> => JSON.parse(execFileSync('python3', ['-I', '-c',
  'import zipfile,sys,json,hashlib\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps({n: hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()}))', file]).toString())
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex')

ok('tanpa token tidak bisa minta tiket', (await ask([src], false, false)).status === 401)

const one = await ask([path.join(src, songName)])
ok('satu berkas: nama asli', one.status === 200 && one.data.name === songName, one)
const f1 = await get(one.data, 'satu.mp3')
ok('satu berkas: isi utuh', fs.readFileSync(f1.file).equals(song))
ok('satu berkas: diunduh, bukan dibuka', f1.res.headers.get('content-type') === 'application/octet-stream' && f1.res.headers.get('content-length') === String(song.length) && f1.res.headers.get('content-disposition')!.includes(`filename*=UTF-8''1.%20Tangih`), [...f1.res.headers])

const dir = await ask([src])
ok('folder: jadi ZIP bernama folder', dir.data.name === 'musik.zip', dir)
const z = unzip((await get(dir.data, 'musik.zip')).file)
ok('folder: isi dan folder kosong ikut', z[`musik/${songName}`] === sha(song) && 'musik/sub/catatan.txt' in z && 'musik/kosong/' in z, Object.keys(z))
ok('folder: yang tersembunyi tidak ikut', !Object.keys(z).some(n => n.includes('node_modules')), Object.keys(z))
ok('folder: tautan keluar, berkas terkunci, dan FIFO dilewati', !Object.keys(z).some(n => /keluar|terkunci|pipa/.test(n)) && dir.data.skipped === 4, { skipped: dir.data.skipped, names: Object.keys(z) })

const all = await ask([src], true)
ok('"Tampilkan semua" mengikutkan yang tersembunyi', 'musik/node_modules/x.js' in unzip((await get(all.data, 'semua.zip')).file))

const multi = await ask([path.join(src, songName), path.join(src, 'sub')])
const zm = unzip((await get(multi.data, 'pilihan.zip')).file)
ok('beberapa item: di tingkat teratas ZIP', multi.data.name === 'musik.zip' && songName in zm && 'sub/catatan.txt' in zm && Object.keys(zm).length === 2, { name: multi.data.name, keys: Object.keys(zm) })

ok('di luar folder yang diizinkan ditolak', (await ask(['/etc/hostname'])).status === 403)
ok('tautan ke luar yang dipilih langsung ditolak', (await ask([path.join(src, 'keluar')])).status === 403)
ok('path tidak ada', (await ask([path.join(src, 'tidak-ada')])).status === 404)
ok('path relatif ditolak', (await ask(['musik'])).status === 400)

fs.mkdirSync(HISTORY_DIR, { recursive: true })
if (!fs.existsSync(CRED_FILE)) fs.writeFileSync(CRED_FILE, '{}')
fs.writeFileSync(path.join(HISTORY_DIR, 'lama'), 'rahasia')
fs.writeFileSync(path.join(path.dirname(CRED_FILE), 'biasa.txt'), 'x')
ok('kredensial: tidak bisa dipilih', (await ask([CRED_FILE])).status === 403)
const conf = await ask([path.dirname(CRED_FILE)], true)
const zc = Object.keys(unzip((await get(conf.data, 'config.zip')).file))
ok('kredensial: tidak ikut ZIP folder', zc.some(n => n.endsWith('/biasa.txt')) && !zc.some(n => n.endsWith(`/${path.basename(CRED_FILE)}`) || n.includes(`/${path.basename(HISTORY_DIR)}/`)), zc)

ok('tiket palsu', (await fetch(`${url}/api/download/palsu`)).status === 404)

// unduhan dibatalkan di tengah jalan: server tetap hidup dan tiket masih berlaku sampai kedaluwarsa
fs.writeFileSync(path.join(src, 'besar.bin'), crypto.randomBytes(40_000_000))
const big = await ask([src])
const stop = new AbortController()
const res = await fetch(`${url}/api/download/${big.data.id}`, { signal: stop.signal })
await res.body!.getReader().read()
stop.abort()
await new Promise(r => setTimeout(r, 300))
ok('server hidup setelah unduhan dibatalkan', (await fetch(`${url}/health`)).ok)
ok('diulang: ZIP besar utuh', 'musik/besar.bin' in unzip((await get(big.data, 'besar.zip')).file))

fs.chmodSync(path.join(src, 'terkunci'), 0o600)
fs.rmSync(root, { recursive: true, force: true })
