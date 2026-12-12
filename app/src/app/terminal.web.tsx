import { Redirect } from 'expo-router'
import { useClient } from '../lib/client'
import TermView from '../web/TermView'

// tab Terminal di desktop (?id= = sesi terminal yang dibuka)
export default function TerminalRoute() {
  const c = useClient()
  if (!c.ready) return null
  if (!c.paired) return <Redirect href="/pair" />
  return <TermView />
}
