import { useRef, useState } from 'react'
import { Alert } from 'react-native'
import { useClient } from '../lib/client'
import WebModal from './WebModal'

// Editor berkas teks layar penuh (/editor.html, CodeMirror). Penutupan dengan perubahan yang belum disimpan ditanyakan dulu.
export default function EditorSheet({ path, onClose }: { path: string; onClose: (changed: boolean) => void }) {
  const c = useClient()
  const [url] = useState(() => c.editorUrl(path, true))
  const dirty = useRef(false)
  const saved = useRef(false)
  const close = () => {
    if (!dirty.current) return onClose(saved.current)
    Alert.alert('Belum disimpan', 'Perubahan di berkas ini belum disimpan. Buang perubahan?', [
      { text: 'Lanjut edit', style: 'cancel' },
      { text: 'Buang', style: 'destructive', onPress: () => onClose(saved.current) },
    ])
  }
  return (
    <WebModal
      url={url}
      title={path.split('/').pop() ?? path}
      onMessage={m => {
        if (m === 'dirty') dirty.current = true
        else if (m === 'clean') dirty.current = false
        else if (m === 'saved') saved.current = true
      }}
      onClose={close}
    />
  )
}
