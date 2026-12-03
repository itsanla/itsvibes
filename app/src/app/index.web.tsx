import { Redirect, useLocalSearchParams } from 'expo-router'
import { useClient } from '../lib/client'
import Welcome from '../web/Welcome'

export default function Index() {
  const c = useClient()
  // ?cwd=: "Buka sesi di sini" dari mode Folder; key membuat layar dipasang ulang dengan folder kerja itu
  const { cwd } = useLocalSearchParams<{ cwd?: string }>()
  if (!c.ready) return null
  if (!c.paired) return <Redirect href="/pair" />
  return <Welcome key={cwd ?? ''} initialCwd={cwd || undefined} />
}
