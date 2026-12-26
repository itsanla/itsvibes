import { useEffect, useState } from 'react'
import { duration } from './format'

// lama sejak `since` (ms epoch), berdetak tiap detik; kosong kalau belum ada yang berjalan
export function useElapsed(since?: number): string {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!since) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [since])
  return since ? duration(now - since) : ''
}
