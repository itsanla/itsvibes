import type { SearchHit } from '../../../shared/protocol'
import { fullTime } from './format'

// Hasil pencarian lanjutan dikelompokkan per tanggal (zona waktu perangkat), terbaru di atas
export function byDay(hits: SearchHit[]): { day: string; count: number; hits: SearchHit[] }[] {
  const out: { day: string; count: number; hits: SearchHit[] }[] = []
  for (const h of hits) {
    const day = fullTime(h.ts).replace(/ \d{2}\.\d{2}$/, '')
    let g = out.find(x => x.day === day)
    if (!g) out.push((g = { day, count: 0, hits: [] }))
    g.count += h.count
    g.hits.push(h)
  }
  return out
}

export function clock(ts: string): string {
  return fullTime(ts).split(' ').pop() ?? ''
}

// potongan teks dipecah supaya kata kunci bisa ditebalkan: [biasa, cocok, biasa, cocok, ...]
export function splitMatch(text: string, q: string): string[] {
  if (!q) return [text]
  const out: string[] = []
  const lower = text.toLowerCase()
  const needle = q.toLowerCase()
  let at = 0
  for (let i = lower.indexOf(needle); i >= 0; i = lower.indexOf(needle, at)) {
    out.push(text.slice(at, i), text.slice(i, i + needle.length))
    at = i + needle.length
  }
  out.push(text.slice(at))
  return out
}

export const KIND_LABEL: Record<SearchHit['kind'], string> = { user: 'Kamu', assistant: 'Claude', tool: 'Tool' }
