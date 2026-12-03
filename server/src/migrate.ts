import fs from 'node:fs'
import path from 'node:path'
import { ITSVIBES_HOME, LEGACY_CONFIG, LEGACY_STATE, LEGACY_LAYOUT } from './paths.ts'

// Memindahkan data lokasi lama ke ITSVIBES_HOME, sekali saja, saat server dijalankan. Diimpor paling awal di index.ts karena config.ts
// menghitung lokasi saat dimuat. Perintah singkat (pair, gateway-import) dan CLI tidak memindahkan apa pun.
// Aman bila terputus: semuanya dikumpulkan di folder sementara dan baru diberi nama akhir setelah lengkap, jadi ITSVIBES_HOME
// tidak pernah ada dalam keadaan setengah jadi (yang akan membuat lokasi lama dianggap kosong).

const isServer = path.basename(process.argv[1] ?? '') === 'index.ts' && !['pair', 'gateway-import'].includes(process.argv[2] ?? '')

function move(from: string, to: string) {
  try {
    fs.renameSync(from, to)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
    fs.cpSync(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true })
    fs.rmSync(from, { recursive: true })
  }
}

if (isServer && LEGACY_LAYOUT) {
  const tmp = `${ITSVIBES_HOME}.migrating`
  const moved: [string, string][] = []
  try {
    fs.rmSync(tmp, { recursive: true, force: true })
    fs.mkdirSync(tmp, { mode: 0o700, recursive: true })
    for (const [old, name] of [[LEGACY_CONFIG, 'config'], [LEGACY_STATE, 'state']] as const) {
      if (!fs.existsSync(old)) {
        fs.mkdirSync(path.join(tmp, name), { mode: 0o700 })
        continue
      }
      move(old, path.join(tmp, name))
      moved.push([old, name])
    }
    fs.renameSync(tmp, ITSVIBES_HOME)
    // path absolut lama (mis. ITSVIBES_KEYSTORE di signing.env, skrip, alias) tetap berlaku lewat tautan ke lokasi baru
    for (const [old, name] of moved) fs.symlinkSync(path.join(ITSVIBES_HOME, name), old)
    console.log(`[migrasi] data dipindah ke ${ITSVIBES_HOME}: ${moved.map(([o, n]) => `${o} -> ${n}/`).join(', ') || '(kosong)'}; lokasi lama kini tautan`)
  } catch (e) {
    // kembalikan apa yang sudah sempat dipindah supaya server tetap memakai lokasi lama
    let restored = true
    for (const [old, name] of moved.reverse()) {
      try {
        if (!fs.existsSync(old)) move(path.join(tmp, name), old)
      } catch (err) {
        restored = false
        console.error(`[migrasi] GAGAL mengembalikan ${old}: data ada di ${path.join(tmp, name)}: ${(err as Error).message}`)
      }
    }
    // folder sementara hanya dibuang kalau semua data sudah kembali (isinya tinggal folder kosong)
    if (restored) fs.rmSync(tmp, { recursive: true, force: true })
    console.error(`[migrasi] dibatalkan: ${(e as Error).message}. Server memakai lokasi lama.`)
    process.exitCode = 0
  }
}
