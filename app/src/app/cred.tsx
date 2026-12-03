import { Redirect } from 'expo-router'

// Halaman Cred baru ada di web (cred.web.tsx); Expo Router mewajibkan berkas pendamping tanpa ekstensi platform
export default function CredRoute() {
  return <Redirect href="/" />
}
