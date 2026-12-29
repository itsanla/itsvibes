// Uji cadangan prompt (/api/prompts) tanpa memakai kuota. Jalankan terhadap server uji dengan HOME dan ITSVIBES_STATE sementara
// (lihat test/folders.ts). Pakai: ITSVIBES_URL=http://127.0.0.1:6799 ITSVIBES_TOKEN=... node test/prompts.ts
const url = process.env.ITSVIBES_URL!
const token = process.env.ITSVIBES_TOKEN!
const ok = (n: string, c: boolean, i: unknown = '') => { console.log(`${c ? 'OK  ' : 'GAGAL'} ${n}`, c ? '' : i); if (!c) process.exitCode = 1 }
const call = async (p: string, method = 'GET', body?: unknown, auth = true) => {
  const headers: Record<string, string> = auth ? { authorization: `Bearer ${token}` } : {}
  const res = await fetch(url + '/api/prompts' + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, data: (await res.json()) as any }
}
const texts = async (p = '') => (await call(p)).data.items.map((x: any) => x.text)
const s = '11111111-2222-3333-4444-555555555555'

ok('tanpa token ditolak', (await call('', 'GET', undefined, false)).status === 401)
ok('awal kosong', (await call('')).data.total === 0)
const items = [
  { id: 'aaaaaaaa1', kind: 'sent', session: s, text: 'lanjut', at: 100 },
  { id: 'aaaaaaaa2', kind: 'sent', session: s, text: 'Cek saldo\nbaris dua', at: 200 },
  { id: 'aaaaaaaa3', kind: 'old', session: 'new', text: 'tulisan yang terhapus', at: 300 },
  { id: 'aaaaaaaa4', kind: 'sent', session: s, text: 'lanjut', at: 400 },
]
ok('kirim', (await call('', 'POST', { items, drafts: [{ session: 'new', text: 'sedang diketik', at: 500 }] })).status === 200)
ok('terbaru dulu, teks sama sekali saja', JSON.stringify(await texts()) === JSON.stringify(['sedang diketik', 'lanjut', 'tulisan yang terhapus', 'Cek saldo\nbaris dua']), await texts())
await call('', 'POST', { items })
ok('kiriman ulang tidak dobel', (await call('')).data.total === 4)
ok('hanya terkirim', JSON.stringify(await texts('?sent=1')) === JSON.stringify(['lanjut', 'Cek saldo\nbaris dua']), await texts('?sent=1'))
ok('cari tanpa beda huruf besar', JSON.stringify(await texts('?q=SALDO')) === JSON.stringify(['Cek saldo\nbaris dua']))
await call('', 'POST', { drafts: [{ session: 'new', text: 'usang', at: 450 }] })
ok('draf usang tidak menimpa', (await texts())[0] === 'sedang diketik')
await call('', 'POST', { drafts: [{ session: 'new', text: '', at: 600 }] })
ok('draf kosong terhapus', !(await texts()).includes('sedang diketik'))
await call('', 'POST', { items: [{ id: '../x', text: 'a', at: 1, session: s }, { id: 'aaaaaaaa9', text: '  ', at: 1, session: s }, null], drafts: [{ session: '../a', text: 'a', at: 1 }, { session: '__proto__', text: 'aman', at: 700 }] })
ok('isian tidak sah dilewati', (await call('')).data.items.every((x: any) => x.text !== 'a'))
await call('', 'DELETE', { text: 'aman' })
await call('', 'DELETE', { text: 'lanjut' })
ok('hapus semua salinan', (await call('')).data.total === 2, await texts())
ok('teks panjang 2 MB', (await call('', 'POST', { items: [{ id: 'bbbbbbbb1', kind: 'sent', session: s, text: 'x'.repeat(2e6), at: 800 }] })).status === 200)
