import { useState } from 'react'
import { useClient } from '../lib/client'
import { shortPath } from '../lib/format'
import WebModal from './WebModal'

// Terminal setengah layar dari mode Folder: shell di Bima lewat /terminal.html. Menutupnya tidak menghentikan shell;
// membuka folder yang sama lagi menyambung ke terminal yang sama (id dari path).
function termId(cwd: string) {
  let h = 5381
  for (const ch of cwd) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0
  return `m-${h.toString(36)}`
}

export default function TerminalSheet({ cwd, onClose }: { cwd: string; onClose: () => void }) {
  const c = useClient()
  const [url] = useState(() => c.terminalUrl(termId(cwd), cwd, true))
  return <WebModal half url={url} title="Terminal" subtitle={shortPath(cwd)} onClose={onClose} />
}
