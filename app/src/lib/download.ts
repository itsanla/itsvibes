import { client } from './client'
import { storage } from './storage'

// Unduh berkas dari Bima ke folder di HP (pasangan tombol Unduh di web). Memakai Storage Access Framework Android:
// folder dipilih sekali lewat pemilih sistem, lalu diingat; kalau izinnya hilang, pemilih muncul lagi.

const DIR_KEY = 'itsvibes.downloadDir'

export async function downloadFile(path: string, cwd?: string): Promise<string> {
  const FS = await import('expo-file-system/legacy')
  const SAF = FS.StorageAccessFramework
  const { uri, name } = await client.fetchFileData(path, cwd)
  const comma = uri.indexOf(',')
  const type = /^data:([^;,]+)/.exec(uri)?.[1] ?? 'application/octet-stream'
  const data = uri.slice(comma + 1)
  const write = async (dir: string) => {
    const file = await SAF.createFileAsync(dir, name, type)
    await FS.writeAsStringAsync(file, data, { encoding: FS.EncodingType.Base64 })
  }
  const saved = await storage.get(DIR_KEY).catch(() => null)
  if (saved) {
    try {
      await write(saved)
      return name
    } catch {
      // izin folder dicabut atau folder dihapus: pilih ulang
    }
  }
  const perm = await SAF.requestDirectoryPermissionsAsync()
  if (!perm.granted) throw new Error('Folder unduhan belum dipilih')
  await storage.set(DIR_KEY, perm.directoryUri).catch(() => undefined)
  await write(perm.directoryUri)
  return name
}
