import { Redirect } from 'expo-router'
import { useClient } from '../lib/client'
import CredView from '../web/CredView'

// halaman Cred dari tab Cred di sidebar, hanya di desktop (?g= = grup yang dibuka, ?new=1 = grup baru)
export default function CredRoute() {
  const c = useClient()
  if (!c.ready) return null
  if (!c.paired) return <Redirect href="/pair" />
  return <CredView />
}
