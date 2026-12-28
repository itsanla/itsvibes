import { useRef, useState } from 'react'
import type { CredImport } from '../../../shared/protocol'
import { cleanType, setCreds } from '../web/creds'
import { useClient } from './client'

// Impor kredensial dari berkas JSON di tab Cred, dipakai web dan HP: satu berkas jadi satu folder (jenis) berisi banyak grup.
// Berkas diperiksa server dulu; pratinjaunya hanya nama grup dan variabel, dan baru tersimpan setelah Impor ditekan.

export const IMPORT_EXAMPLE = `{
  "odoo": {
    "URL": "https://odoo.contoh.com",
    "USER": "aan",
    "PASSWORD": "rahasia"
  },
  "email": {
    "HOST": "smtp.contoh.com",
    "PASSWORD": "rahasia"
  }
}`
const MAX = 1_000_000

export function useCredImport() {
  const c = useClient()
  const text = useRef('') // isi berkas hanya di memori selama lembar impor terbuka
  const [file, setFile] = useState('')
  const [type, setType] = useState('')
  const [preview, setPreview] = useState<CredImport | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const attempt = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      return true
    } catch (e) {
      const gone = (e as { status?: number }).status === 404 || /Pilih minimal satu grup/.test(String(e)) // server lama
      setError(gone ? 'Server Bima belum mengenal impor JSON. Restart server dulu lewat tombol di kiri bawah.' : e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  const reset = () => {
    text.current = ''
    setFile('')
    setType('')
    setPreview(null)
    setError('')
  }
  return {
    file, type, setType, preview, error, busy, reset,
    ready: !!preview && !!cleanType(type) && !busy,
    // nama folder bawaan = nama berkas tanpa .json
    load: (name: string, size: number | undefined, read: () => Promise<string>) => {
      reset()
      setFile(name)
      return attempt(async () => {
        if ((size ?? 0) > MAX) throw new Error('Berkas terlalu besar (maksimal 1 MB)')
        const raw = await read()
        const found = await c.checkCredImport(raw)
        text.current = raw
        setType(cleanType(name.replace(/\.json$/i, '')))
        setPreview(found)
      })
    },
    // folder yang sudah ada dipakai apa adanya, supaya "Odoo" dan "odoo" tidak jadi dua folder
    submit: async (folders: string[]): Promise<string | null> => {
      const name = cleanType(type)
      const folder = folders.find(f => f.toLowerCase() === name.toLowerCase()) ?? name
      const count = preview?.groups.length ?? 0
      const ok = await attempt(async () => setCreds(await c.importCreds(text.current, folder)))
      if (!ok) return null
      c.showToast(`${count} grup masuk ke folder ${folder}`)
      reset()
      return folder
    },
  }
}
