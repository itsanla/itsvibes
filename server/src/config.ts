import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { CONFIG_DIR, ITSVIBES_HOME, STATE_DIR } from './paths.ts'

export { CONFIG_DIR, ITSVIBES_HOME, STATE_DIR }

const home = os.homedir()

export const VERSION = '1.8.0'
// Traefik (coolify-proxy) menjangkau host lewat gateway jaringan coolify, jadi port ini tidak perlu terbuka ke internet
export const HOST = process.env.ITSVIBES_HOST ?? '10.0.1.1'
export const PORT = Number(process.env.ITSVIBES_PORT ?? 6700)
export const CLAUDE_BIN = process.env.ITSVIBES_CLAUDE ?? path.join(home, '.local/bin/claude')
export const PROJECTS_DIR = path.join(home, '.claude/projects')
export const LIVE_DIR = path.join(home, '.claude/sessions')
// unggahan dari HP dan cache (pratinjau Office, Chromium) ikut ITSVIBES_HOME
export const UPLOADS_DIR = path.join(ITSVIBES_HOME, 'uploads')
// gambar buatan sumber GPT (gptproxy.ts)
export const GENERATED_DIR = path.join(ITSVIBES_HOME, 'generated')
export const CACHE_DIR = path.join(ITSVIBES_HOME, 'cache')
// Sumber Grok: Claude Code tetap yang menjalankan agen, tetapi bicara ke proxy penerjemah lokal (grokproxy.ts) yang meneruskan ke xAI
export const GROK_PROXY_PORT = Number(process.env.ITSVIBES_GROK_PROXY_PORT ?? 6713)
// rahasia per proses server: hanya proses claude anak itsvibes yang boleh memakai proxy
export const GROK_PROXY_SECRET = crypto.randomBytes(24).toString('hex')
// sumber GPT: penerjemah lokal yang sama polanya dengan Grok, ke backend ChatGPT memakai login akun (openai.ts, gptproxy.ts)
export const GPT_PROXY_PORT = Number(process.env.ITSVIBES_GPT_PROXY_PORT ?? 6712)
export const GPT_PROXY_SECRET = crypto.randomBytes(24).toString('hex')
// hasil `expo export -p web` (deploy/build-web.sh); kosong = versi web belum dipasang
export const WEB_DIR = process.env.ITSVIBES_WEB ?? path.join(STATE_DIR, 'web')
export const DEFAULT_CWD = process.env.ITSVIBES_CWD ?? home
// sesi yang menganggur selama ini diringkas lalu dihentikan; 40 menit masih di dalam cache 1 jam, jadi compact-nya murah.
// isinya tetap di JSONL dan dilanjutkan saat ada pesan baru
export const IDLE_MS = Number(process.env.ITSVIBES_IDLE_MIN ?? 40) * 60_000
// compact saat sesi berakhir hanya kalau konteks minimal sebesar ini; sesi hampir kosong sudah sekitar 20-50k (system prompt dan tool)
export const MIN_COMPACT_TOKENS = Number(process.env.ITSVIBES_MIN_COMPACT ?? 60_000)

// browser bersama untuk Claude dan Aan (browser.ts): Chromium berjendela di layar virtual Xvfb, profil tetap
export const BROWSER_DISPLAY = Number(process.env.ITSVIBES_BROWSER_DISPLAY ?? 77)
export const BROWSER_PORT = Number(process.env.ITSVIBES_BROWSER_PORT ?? 9333)
export const BROWSER_PROFILE = process.env.ITSVIBES_BROWSER_PROFILE ?? path.join(CONFIG_DIR, 'browser-profile')
export const BROWSER_SIZE = { w: 1920, h: 1080 }
export const BROWSER_ENABLED = process.env.ITSVIBES_BROWSER !== '0'
