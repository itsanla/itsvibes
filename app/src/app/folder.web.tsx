import { Redirect } from 'expo-router'
import { useClient } from '../lib/client'
import FolderView from '../web/FolderView'

// isi folder dari mode Folder di sidebar, hanya di desktop (?path= = folder yang dibuka)
export default function FolderRoute() {
  const c = useClient()
  if (!c.ready) return null
  if (!c.paired) return <Redirect href="/pair" />
  return <FolderView />
}
