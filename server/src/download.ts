import crypto from 'node:crypto'
import fs from 'node:fs'
import type http from 'node:http'
import path from 'node:path'
import yazl from 'yazl'
import { isCredPath } from './creds.ts'
import { FolderError, HIDDEN, inRoots } from './folders.ts'

// Unduhan dari mode Folder: satu berkas apa adanya; folder atau beberapa item sebagai ZIP yang dialirkan.
// Browser mengunduh lewat tautan biasa (langsung ke disk), yang tidak bisa membawa header token. Jadi klien minta
// tiket dulu (POST, dengan token), dan tautannya hanya membawa tiket acak berumur pendek, bukan token itsvibes.

const TTL = 2 * 60_000
const MAX_ENTRIES = 20_000
const MAX_BYTES = 4_000_000_000 // di bawah batas 4 GiB format ZIP biasa
// sudah terkompresi: disimpan apa adanya supaya Bima tidak membuang CPU
const STORED = new Set(['.mp3', '.mp4', '.m4a', '.mkv', '.webm', '.ogg', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.zip', '.gz', '.xz', '.zst', '.7z', '.rar', '.pdf', '.docx', '.xlsx', '.pptx', '.apk'])

interface Entry { real: string; name: string; size: number; mtime: Date; dir?: boolean }
interface Ticket { name: string; zip: boolean; entries: Entry[]; expires: number }
const tickets = new Map<string, Ticket>()

// nama di dalam ZIP: garis miring terbalik dan awalan seperti "C:" ditolak format ZIP
const zipName = (s: string) => s.replace(/\\/g, '_').replace(/^([a-zA-Z]):/, '$1_')

async function collect(paths: string[], all: boolean): Promise<{ entries: Entry[]; skipped: number }> {
  const entries: Entry[] = []
  let bytes = 0
  let skipped = 0
  const add = (e: Entry) => {
    entries.push(e)
    bytes += e.size
    if (entries.length > MAX_ENTRIES || bytes > MAX_BYTES) throw new FolderError(413, 'Terlalu besar untuk sekali unduh (maks 20.000 item atau 4 GB). Pilih lebih sedikit.')
  }
  // real sudah realpath; hanya berkas biasa dan folder (membaca FIFO atau soket akan menggantung)
  const visit = async (real: string, name: string): Promise<void> => {
    try {
      if (!inRoots(real) || isCredPath(real)) throw new Error('dilewati')
      const st = await fs.promises.stat(real)
      if (st.isFile()) {
        await fs.promises.access(real, fs.constants.R_OK)
        return add({ real, name, size: st.size, mtime: st.mtime })
      }
      if (!st.isDirectory()) throw new Error('dilewati')
      const list = await fs.promises.readdir(real, { withFileTypes: true })
      const before = entries.length
      for (const d of list) {
        if (!all && HIDDEN.has(d.name)) continue
        const child = path.join(real, d.name)
        if (!d.isSymbolicLink()) await visit(child, `${name}/${zipName(d.name)}`)
        else {
          // tautan ke berkas ikut isinya; tautan ke folder tidak ditelusuri (bisa berputar tanpa akhir)
          const target = await fs.promises.realpath(child).catch(() => '')
          if (target && (await fs.promises.stat(target)).isFile()) await visit(target, `${name}/${zipName(d.name)}`)
          else skipped++
        }
      }
      if (entries.length === before) add({ real, name, size: 0, mtime: st.mtime, dir: true })
    } catch (e) {
      if (e instanceof FolderError) throw e
      skipped++
    }
  }
  for (const raw of paths) {
    let real: string
    try {
      real = await fs.promises.realpath(raw)
    } catch {
      throw new FolderError(404, 'Tidak ditemukan: ' + raw)
    }
    if (!inRoots(real)) throw new FolderError(403, 'Di luar folder yang diizinkan (~, /Data_A/project, /tmp)')
    if (isCredPath(real)) throw new FolderError(403, 'Berkas kredensial tidak bisa diunduh')
    await visit(real, zipName(path.basename(raw)))
  }
  if (!entries.length) throw new FolderError(400, 'Tidak ada berkas yang bisa diunduh')
  return { entries, skipped }
}

export async function downloadApi(input: { paths?: unknown; all?: unknown }): Promise<[number, unknown]> {
  try {
    const paths = Array.isArray(input.paths) ? input.paths.map(String).filter(p => path.isAbsolute(p)) : []
    if (!paths.length) throw new FolderError(400, 'Tidak ada yang dipilih')
    const { entries, skipped } = await collect(paths, !!input.all)
    const first = path.basename(paths[0]!)
    const single = paths.length === 1 && entries.length === 1 && !entries[0]!.dir && entries[0]!.name === zipName(first)
    // satu folder dinamai folder itu; beberapa item dinamai folder tempatnya berada
    const name = single ? first : `${(paths.length === 1 ? first : path.basename(path.dirname(paths[0]!))) || 'unduhan'}.zip`
    for (const [id, t] of tickets) if (t.expires < Date.now()) tickets.delete(id)
    const id = crypto.randomBytes(24).toString('base64url')
    tickets.set(id, { name, zip: !single, entries, expires: Date.now() + TTL })
    return [200, { id, name, skipped }]
  } catch (e) {
    if (e instanceof FolderError) return [e.status, { error: e.message }]
    throw e
  }
}

// false = tiket tidak dikenal atau kedaluwarsa
export function sendDownload(req: http.IncomingMessage, res: http.ServerResponse, id: string): boolean {
  const t = tickets.get(id)
  if (!t || t.expires < Date.now()) return false
  const plain = t.name.replace(/[^\x20-\x7e]|["\\]/g, '_')
  const utf8 = encodeURIComponent(t.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
  const headers = {
    'content-type': t.zip ? 'application/zip' : 'application/octet-stream',
    'content-disposition': `attachment; filename="${plain}"; filename*=UTF-8''${utf8}`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  }
  let current: fs.ReadStream | undefined
  const open = (real: string) => {
    current = fs.createReadStream(real)
    // gagal membaca di tengah jalan: putus, supaya browser menandainya gagal alih-alih menyimpan berkas rusak
    current.on('error', () => res.destroy())
    return current
  }
  res.on('close', () => current?.destroy())
  if (!t.zip) {
    const file = t.entries[0]!.real
    res.writeHead(200, { ...headers, 'content-length': fs.statSync(file).size })
    if (req.method === 'HEAD') res.end()
    else open(file).pipe(res)
    return true
  }
  res.writeHead(200, headers)
  if (req.method === 'HEAD') {
    res.end()
    return true
  }
  const zip = new yazl.ZipFile()
  zip.on('error', () => res.destroy())
  for (const e of t.entries) {
    if (e.dir) zip.addEmptyDirectory(e.name, { mtime: e.mtime })
    else zip.addReadStreamLazy(e.name, { mtime: e.mtime, compress: !STORED.has(path.extname(e.real).toLowerCase()) }, cb => cb(null, open(e.real)))
  }
  zip.outputStream.pipe(res)
  zip.end()
  return true
}
