import { useRef, useState } from 'react'

// Pengaman kirim (web dan HP): teks tidak dihapus sebelum server mengonfirmasi, error tampil jelas di atas kolom ketik, dan kirim ulang
// memakai ref yang sama selama isinya tidak berubah (server tidak menjalankan pesan yang sama dua kali).
export function useSendGuard() {
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const last = useRef<{ sig: string; ref: string }>(undefined)
  const run = async (sig: string, fn: (ref: string) => Promise<void>) => {
    if (last.current?.sig !== sig) last.current = { sig, ref: Math.random().toString(36).slice(2) }
    setError(null)
    setSending(true)
    try {
      await fn(last.current.ref)
      last.current = undefined
    } catch (e) {
      setError(`${e instanceof Error ? e.message : String(e)} Teks Anda masih tersimpan di kolom ketik, kirim sekali lagi untuk mencoba ulang.`)
    } finally {
      setSending(false)
    }
  }
  return { error, sending, run, clearError: () => setError(null) }
}
