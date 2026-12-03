import fs from 'node:fs'
import path from 'node:path'
import { STATE_DIR } from './config.ts'
import { FolderError, resolveDir } from './folders.ts'

// Path project yang dihubungkan ke sebuah sesi ("Hubungkan path project" di menu kolom ketik). Hanya penanda di itsvibes:
// tidak ada symlink di disk, dan folder kerja sesi (cwd) tidak berubah. Dipakai tombol Project untuk membuka mode kode.

const FILE = path.join(STATE_DIR, 'projects.json')

function read(): Record<string, string> {
  const out: Record<string, string> = {}
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Record<string, unknown>
    for (const [id, p] of Object.entries(data)) if (/^[0-9a-f-]{8,64}$/i.test(id) && typeof p === 'string') out[id] = p
  } catch {
    // belum ada atau rusak: mulai kosong
  }
  return out
}

export function projectsApi(method: string, input: Record<string, unknown>): [number, unknown] {
  const all = read()
  if (method === 'GET') return [200, all]
  if (method !== 'PUT') return [405, { error: 'Gunakan GET atau PUT' }]
  const { session, path: raw } = input
  if (typeof session !== 'string' || !/^[0-9a-f-]{8,64}$/i.test(session)) return [400, { error: 'session bukan id sesi' }]
  if (raw === null || raw === '') delete all[session]
  else {
    try {
      all[session] = resolveDir(String(raw))
    } catch (e) {
      if (e instanceof FolderError) return [e.status, { error: e.message }]
      throw e
    }
  }
  const tmp = `${FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, FILE)
  return [200, all]
}
