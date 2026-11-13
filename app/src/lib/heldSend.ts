import { useEffect, useRef, useState } from 'react'

// Kirim yang ditahan: Enter/tombol kirim ditekan saat lampiran (mis. gambar hasil tempel) masih diproses tidak langsung
// mengirim, tapi menunggu lampiran masuk lalu mengirim otomatis.
export function useHeldSend(p: { attachBusy: boolean; canSend: boolean; busy: boolean; onSend: () => void }) {
  const [waiting, setWaiting] = useState(false)
  const latest = useRef(p)
  useEffect(() => {
    latest.current = p
  })
  useEffect(() => {
    if (!waiting || p.attachBusy) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lampiran baru selesai: lepas tahanan lalu kirim sekali
    setWaiting(false)
    const cur = latest.current
    if (cur.canSend && !cur.busy) cur.onSend()
  }, [waiting, p.attachBusy])
  const trySend = () => {
    if (p.attachBusy) setWaiting(true)
    else if (p.canSend && !p.busy) p.onSend()
  }
  return { trySend, waiting }
}
