import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const UNIT = process.env.ITSVIBES_UNIT ?? 'itsvibes.service'

// Restart service lewat systemd. Hanya kalau proses ini memang proses utama service itu, supaya server uji tidak ikut merestart
// server yang dipakai. --no-block: perintahnya selesai dulu, baru systemd menghentikan proses ini.
export async function restartService() {
  const { stdout } = await run('systemctl', ['--user', 'show', UNIT, '-p', 'MainPID', '--value'])
  if (Number(stdout.trim()) !== process.pid) throw new Error(`Server ini tidak dijalankan oleh ${UNIT}, jadi tidak bisa direstart dari sini`)
  console.log('[restart] diminta dari aplikasi')
  setTimeout(() => {
    run('systemctl', ['--user', '--no-block', 'restart', UNIT]).catch(e => console.error(`[restart] gagal: ${(e as Error).message}`))
  }, 300)
}
