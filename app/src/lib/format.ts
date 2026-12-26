import type { ChatItem, PermissionMode, PlanInfo, PlanWindow, SessionStatus } from '../../../shared/protocol'
import { C } from './theme'

export function timeAgo(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000)
  if (s < 60) return 'baru saja'
  if (s < 3600) return `${Math.floor(s / 60)} mnt`
  if (s < 86400) return `${Math.floor(s / 3600)} jam`
  // dihitung per hari kalender, sama dengan judul kelompok di daftar sesi ("7 hari terakhir")
  const d = new Date(ms)
  const now = new Date()
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000)
  if (days <= 7) return `${days} hari`
  return `${d.getDate()} ${BULAN[d.getMonth()].slice(0, 3)}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}`
}

// baris kecil di bawah judul sesi: waktu pesan terakhir dan ukuran konteks (token setelah compact terakhir)
export function sessionSub(x: { lastAt?: number; mtime: number; tokens?: number; activeBytes?: number; automated: boolean }): string {
  return [
    timeAgo(x.lastAt ?? x.mtime),
    x.tokens ? `${Math.round(x.tokens / 1000)}k token` : null,
    x.activeBytes ? megabytes(x.activeBytes) : null,
    x.automated ? 'otomatis' : null,
  ].filter(Boolean).join(' · ')
}

// ukuran sesi sejak compact terakhir: "0,4 MB", "12 MB"
export function megabytes(b: number): string {
  const mb = b / 1048576
  return `${(mb < 10 ? mb.toFixed(1) : String(Math.round(mb))).replace('.', ',')} MB`
}

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
// "7 November 2026 18.43" dalam zona waktu perangkat; tanpa Intl supaya sama di Hermes (Android) dan browser
export function fullTime(ts: string | number): string {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}.${p(d.getMinutes())}`
}

// lama pengerjaan: "6s", "2m 05s", "1j 03m"
export function duration(ms: number): string {
  const s = Math.floor(Math.max(0, ms) / 1000)
  const p = (n: number) => String(n).padStart(2, '0')
  if (s < 1) return '<1s'
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${p(s % 60)}s`
  return `${Math.floor(s / 3600)}j ${p(Math.floor((s % 3600) / 60))}m`
}

// waktu pesan, ditambah lama respons di pesan penutupnya: "26 Desember 2026 21.05 · 5m 12s"
export function itemTime(item: ChatItem): string {
  return [fullTime(item.ts), item.k === 'assistant' && item.took !== undefined ? duration(item.took) : null].filter(Boolean).join(' · ')
}

export function shortPath(p: string): string {
  return p.replace(/^\/home\/(itsanla|anla)/, '~')
}

export const STATUS: Record<SessionStatus, { label: string; color: string }> = {
  closed: { label: '', color: C.faint },
  starting: { label: 'Memulai', color: C.warn },
  running: { label: 'Berjalan', color: C.accent },
  waiting: { label: 'Menunggu kamu', color: C.warn },
  idle: { label: 'Siap', color: C.ok },
  terminal: { label: 'Terbuka di terminal', color: C.link },
}

export const MODES: { mode: PermissionMode; label: string; hint: string }[] = [
  { mode: 'default', label: 'Tanya', hint: 'Setiap tool berisiko meminta izin' },
  { mode: 'acceptEdits', label: 'Edit otomatis', hint: 'Edit berkas langsung diizinkan' },
  { mode: 'plan', label: 'Rencana', hint: 'Claude menyusun rencana dulu tanpa mengubah apa pun' },
  { mode: 'auto', label: 'Auto', hint: 'Classifier yang memutuskan, bertanya bila ragu' },
  { mode: 'bypassPermissions', label: 'Bypass', hint: 'Semua tool tanpa izin. Hati-hati.' },
]

// keterangan di bawah batang kuota
export function resetIn(w: PlanWindow): string {
  if (w.utilization === null) return 'Angka terbaru belum terbaca, dicoba lagi otomatis'
  if (!w.resetsAt) return w.utilization ? '' : 'Belum dipakai sejak diatur ulang'
  const ms = new Date(w.resetsAt).getTime() - Date.now()
  if (ms <= 0) return 'Segera diatur ulang'
  const h = Math.floor(ms / 3.6e6), m = Math.floor((ms % 3.6e6) / 6e4)
  return `Diatur ulang dalam ${h ? `${h} jam ` : ''}${m} mnt`
}

// angka ringkas di kanan atas: kuota 5 jam, kuota mingguan, token konteks ("12% 16% 265k")
export function liveLine(plan: PlanInfo | null, tokens?: number): string {
  const pct = (u?: number | null) => (u === null || u === undefined ? null : `${Math.round(u)}%`)
  const week = plan?.weekly.find(w => w.label === 'Semua model') ?? plan?.weekly[0]
  // tanda '-' menjaga urutan, supaya kuota mingguan tidak terbaca sebagai kuota 5 jam
  return [plan?.session ? pct(plan.session.utilization) ?? '-' : null, pct(week?.utilization), tokens ? `${Math.round(tokens / 1000)}k` : null].filter(Boolean).join(' ')
}

export const windowLabel = (n: number) => (n >= 1e6 ? `${n / 1e6}M` : `${n / 1000}k`)
