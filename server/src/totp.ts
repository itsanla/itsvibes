import crypto from 'node:crypto'

// TOTP (RFC 6238) untuk grup berjenis TOTP: kode dihitung di server dari kunci SEED, jadi seed tidak pernah dikirim ke browser.
// Seed boleh base32 polos (spasi dan huruf kecil diabaikan) atau URI otpauth://totp/... yang membawa digits, period, algorithm.

export interface TotpParams { secret: Buffer; digits: number; period: number; algo: 'sha1' | 'sha256' | 'sha512' }

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32(s: string): Buffer | null {
  const clean = s.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase()
  if (!clean) return null
  const out: number[] = []
  let bits = 0
  let acc = 0
  for (const ch of clean) {
    const v = B32.indexOf(ch)
    if (v < 0) return null
    acc = ((acc << 5) | v) & 0xffff
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out.push((acc >> bits) & 0xff)
    }
  }
  return out.length ? Buffer.from(out) : null
}

const ALGOS: Record<string, TotpParams['algo']> = { SHA1: 'sha1', SHA256: 'sha256', SHA512: 'sha512' }

export function parseSeed(input: string): TotpParams | null {
  const text = input.trim()
  if (!text) return null
  if (!/^otpauth:/i.test(text)) {
    const secret = base32(text)
    return secret ? { secret, digits: 6, period: 30, algo: 'sha1' } : null
  }
  try {
    const u = new URL(text)
    if (u.host.toLowerCase() !== 'totp') return null // hotp dan lainnya tidak didukung
    const secret = base32(u.searchParams.get('secret') ?? '')
    const digits = Number(u.searchParams.get('digits') ?? 6)
    const period = Number(u.searchParams.get('period') ?? 30)
    const algo = ALGOS[(u.searchParams.get('algorithm') ?? 'SHA1').toUpperCase()]
    if (!secret || !algo || !Number.isInteger(digits) || digits < 6 || digits > 8 || !Number.isInteger(period) || period < 1 || period > 300) return null
    return { secret, digits, period, algo }
  } catch {
    return null
  }
}

export function totpAt(p: TotpParams, ms: number): string {
  const counter = Math.floor(ms / 1000 / p.period)
  const msg = Buffer.alloc(8)
  msg.writeUInt32BE(Math.floor(counter / 2 ** 32), 0)
  msg.writeUInt32BE(counter >>> 0, 4)
  const h = crypto.createHmac(p.algo, p.secret).update(msg).digest()
  const o = h[h.length - 1] & 0x0f
  const n = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 10 ** p.digits
  return String(n).padStart(p.digits, '0')
}

// batas akhir jendela yang sedang berjalan (ms), saat kodenya berganti
export const windowEnd = (p: TotpParams, ms: number) => (Math.floor(ms / 1000 / p.period) + 1) * p.period * 1000
