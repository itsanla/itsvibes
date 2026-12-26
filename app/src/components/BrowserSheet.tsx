import { useState } from 'react'
import { useClient } from '../lib/client'
import WebModal from './WebModal'

// Layar browser bersama (Chromium di Bima yang dipakai Claude) di dalam aplikasi: halaman web /browser di WebView layar penuh,
// token ikut lewat fragmen. Geser untuk menggulir, ketuk untuk klik, tombol keyboard untuk mengetik.
export default function BrowserSheet({ sessionId, onClose }: { sessionId?: string; onClose: () => void }) {
  const c = useClient()
  const [url] = useState(() => c.browserUrl(sessionId))
  return <WebModal url={url} title="Browser" subtitle="Chromium di Bima" onClose={onClose} />
}
