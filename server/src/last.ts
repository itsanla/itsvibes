import fs from 'node:fs'
import path from 'node:path'
import { STATE_DIR } from './config.ts'

// Terakhir dibuka per perangkat: sesi (chat) dan folder di penjelajah berkas. Web dan HP dipisah supaya
// berpindah antara layar Sesi dan Folder kembali ke tempat terakhir di perangkat itu, bukan di perangkat lain.

const FILE = path.join(STATE_DIR, 'last.json')
const DEVICES = ['web', 'mobile'] as const
type Device = (typeof DEVICES)[number]
interface Last { chat?: string; folder?: string }

const isDevice = (v: unknown): v is Device => DEVICES.includes(v as Device)

function read(): Record<Device, Last> {
  const out: Record<Device, Last> = { web: {}, mobile: {} }
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Record<string, Last | undefined>
    for (const d of DEVICES) {
      if (typeof data?.[d]?.chat === 'string') out[d].chat = data[d]!.chat
      if (typeof data?.[d]?.folder === 'string') out[d].folder = data[d]!.folder
    }
  } catch {
    // belum ada atau rusak: mulai kosong, tidak penting seperti pintasan folder
  }
  return out
}

export function lastApi(method: string, url: URL, input: Record<string, unknown>): [number, unknown] {
  const device = method === 'GET' ? url.searchParams.get('device') : input.device
  if (!isDevice(device)) return [400, { error: 'device harus web atau mobile' }]
  const all = read()
  if (method === 'GET') return [200, all[device]]
  if (method !== 'PUT') return [405, { error: 'Gunakan GET atau PUT' }]
  const { chat, folder } = input
  if (chat !== undefined) {
    if (typeof chat !== 'string' || !/^[0-9a-f-]{8,64}$/i.test(chat)) return [400, { error: 'chat bukan id sesi' }]
    all[device].chat = chat
  }
  if (folder !== undefined) {
    if (typeof folder !== 'string' || !folder || folder.length > 4096 || folder.includes('\0')) return [400, { error: 'folder tidak valid' }]
    all[device].folder = folder
  }
  const tmp = `${FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, FILE)
  return [200, all[device]]
}
