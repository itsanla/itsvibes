import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { CACHE_DIR } from './config.ts'

// Dokumen Office (docx, pptx, xlsx, xls) diubah ke PDF oleh LibreOffice lewat Gotenberg supaya tampilannya sama dengan aslinya.
// Hasilnya disimpan sebagai <hash path>-<waktu ubah>-<ukuran>.pdf dan dipakai terus selama berkas induk tidak berubah.
// Begitu berkas induk berubah, PDF dikonversi ulang dan versi lamanya dihapus.
const GOTENBERG = process.env.ITSVIBES_GOTENBERG ?? 'http://127.0.0.1:3918'
const DIR = path.join(CACHE_DIR, 'preview')
export const OFFICE = /\.(docx|pptx|xlsx|xls)$/i

// konversi berkas yang sama yang diminta berbarengan cukup dijalankan sekali
const running = new Map<string, Promise<string>>()

export function officePdf(real: string, st: fs.Stats): Promise<string> {
  const id = crypto.createHash('sha256').update(real).digest('hex').slice(0, 32)
  const key = `${id}-${Math.round(st.mtimeMs)}-${st.size}`
  const out = path.join(DIR, `${key}.pdf`)
  if (fs.existsSync(out)) return Promise.resolve(out)
  let job = running.get(key)
  if (!job) {
    job = convert(real, out)
      .then(pdf => (dropOld(id, pdf), pdf))
      .finally(() => running.delete(key))
    running.set(key, job)
  }
  return job
}

async function convert(real: string, out: string): Promise<string> {
  const form = new FormData()
  // nama berkas asli bisa berisi karakter aneh, LibreOffice cukup tahu ekstensinya
  form.append('files', new Blob([await fs.promises.readFile(real)]), `dokumen${path.extname(real).toLowerCase()}`)
  // tiap sheet Excel jadi satu halaman, supaya sheet yang lebar tidak terpotong ke banyak halaman
  if (/\.xlsx?$/i.test(real)) form.append('singlePageSheets', 'true')
  let res: Response
  try {
    res = await fetch(`${GOTENBERG}/forms/libreoffice/convert`, { method: 'POST', body: form, signal: AbortSignal.timeout(120_000) })
  } catch (e) {
    throw new Error(`Layanan konversi (Gotenberg ${GOTENBERG}) tidak bisa dihubungi: ${(e as Error).message}`)
  }
  if (!res.ok) throw new Error(`Konversi ke PDF gagal (Gotenberg ${res.status}): ${(await res.text()).slice(0, 200)}`)
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  const tmp = `${out}.${process.pid}.tmp`
  await fs.promises.writeFile(tmp, Buffer.from(await res.arrayBuffer()), { mode: 0o600 })
  fs.renameSync(tmp, out)
  return out
}

// versi PDF lama dari berkas induk yang sama
function dropOld(id: string, keep: string) {
  for (const n of fs.readdirSync(DIR)) {
    const f = path.join(DIR, n)
    if (n.startsWith(`${id}-`) && n.endsWith('.pdf') && f !== keep) fs.rmSync(f, { force: true })
  }
}
