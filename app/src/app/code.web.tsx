import { Redirect } from 'expo-router'
import { useClient } from '../lib/client'
import CodeView from '../web/CodeView'

// isi berkas project dari mode Kode (tombol Project di kolom ketik), hanya di desktop (?path= = project, ?file= = berkas)
export default function CodeRoute() {
  const c = useClient()
  if (!c.ready) return null
  if (!c.paired) return <Redirect href="/pair" />
  return <CodeView />
}
