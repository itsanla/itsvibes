// TOTP (RFC 6238) di browser: seed dibaca dari nilai kunci SEED grup jenis TOTP yang sudah dibuka dengan password halaman Cred,
// jadi seed tidak punya jalur baru ke browser dan kodenya hanya terlihat setelah Tampilkan. Seed boleh base32 polos
// ("JBSWY3DPEHPK3PXP", spasi dan huruf kecil diabaikan) atau URI otpauth:// lengkap (membawa digits, period, algorithm).

export type Algo = 'SHA-1' | 'SHA-256' | 'SHA-512'
export interface TotpParams { secret: Uint8Array; digits: number; period: number; algo: Algo }

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32(s: string): Uint8Array | null {
  const clean = s.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase()
  if (!clean) return null
  const out: number[] = []
  let bits = 0
  let acc = 0
  for (const ch of clean) {
    const v = B32.indexOf(ch)
    if (v < 0) return null
    acc = (acc << 5) | v
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out.push((acc >> bits) & 0xff)
    }
  }
  return out.length ? Uint8Array.from(out) : null
}

const ALGOS: Record<string, Algo> = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' }

export function parseSeed(input: string): TotpParams | null {
  const text = input.trim()
  if (!text) return null
  if (!/^otpauth:/i.test(text)) {
    const secret = base32(text)
    return secret ? { secret, digits: 6, period: 30, algo: 'SHA-1' } : null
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

// nomor jendela waktu; kode yang sama berlaku selama satu jendela
export const counterAt = (p: TotpParams, ms: number) => Math.floor(ms / 1000 / p.period)

export async function totpCode(p: TotpParams, counter: number): Promise<string> {
  const msg = new DataView(new ArrayBuffer(8))
  msg.setUint32(0, Math.floor(counter / 2 ** 32))
  msg.setUint32(4, counter >>> 0)
  const key = await crypto.subtle.importKey('raw', p.secret as BufferSource, { name: 'HMAC', hash: p.algo }, false, ['sign'])
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg))
  const o = h[h.length - 1] & 0x0f
  const n = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 10 ** p.digits
  return String(n).padStart(p.digits, '0')
}

// detik tersisa sampai kode berganti (1..period)
export const secondsLeft = (p: TotpParams, sec: number) => p.period - (sec % p.period)
