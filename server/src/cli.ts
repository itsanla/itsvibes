import { spawn, spawnSync } from 'node:child_process'
import { createPairCode } from './auth.ts'
import { CLAUDE_BIN } from './config.ts'
import { LAYOUT_HELP, loadLayout, resetLayout, setLayout } from './credlayout.ts'
import { CredError, addKeys, credEnv, credHistory, deleteKeys, listCreds, moveKeys, removeGroup, renameGroup, renameKey, scrub, setCredType, undoCred } from './creds.ts'
import { gatewaySources, importCredentials } from './gateway.ts'
import { RESERVED_IDS, accountDir, extraAccounts, hasLogin, prepareAccount, saveExtraAccounts, sourceEnv, type AccountType } from './sources.ts'
import { deviceLogin } from './xai.ts'

// Perintah `itsvibes` di terminal Bima. Server tetap dijalankan systemd lewat src/index.ts.

const USAGE = `Pakai:
  itsvibes pair                                            kode pairing 6 digit untuk memasangkan HP (berlaku 10 menit)
  itsvibes auth list                                       daftar sumber AI dan status login
  itsvibes auth login --type=<claude|grok> [--name=id] [--label="Nama"]
                                                           tambah akun baru lalu login (tanpa --name: akun3, akun4, ... atau grok, grok2, ...)
  itsvibes auth import <id> <.credentials.json> [--force]  pasang kredensial akun Claude dari berkas
  itsvibes auth remove <id>                                keluarkan akun tambahan dari daftar (folder login tidak dihapus)
  itsvibes cred list                                       nama variabel kredensial (halaman Cred), tanpa nilainya
  itsvibes cred run [--use=grup,grup] -- <perintah...>     jalankan perintah dengan variabel kredensial sebagai environment, keluaran disensor
                                                           (satu argumen = lewat shell: itsvibes cred run 'curl -u "$ODOO_USER:$ODOO_PASSWORD" "$ODOO_URL/..."')
  itsvibes cred rename <grup> <grup-baru>                  ganti nama grup (variabel ikut berganti: GRUP_KUNCI)
  itsvibes cred delete <grup>                              hapus grup beserta nilainya
  itsvibes cred key add <grup> <KUNCI...> [--type=jenis]   tambah kunci kosong (grup dibuat bila belum ada); nilainya diisi di tab Cred
  itsvibes cred key rename <grup> <KUNCI> <KUNCI_BARU>     ganti nama kunci
  itsvibes cred key move <grup> <KUNCI...> <grup-tujuan> [--as=KUNCI_BARU] [--type=jenis]
                                                           pindahkan kunci beserta nilainya ke grup lain (dibuat bila belum ada)
  itsvibes cred key delete <grup> <KUNCI...>               hapus kunci beserta nilainya
  itsvibes cred undo                                       batalkan perubahan struktur terakhir (rename, key, delete); history = daftar cadangan
  itsvibes cred type                                       grup per jenis (kategori: folder di sidebar, sheet di spreadsheet)
  itsvibes cred type <grup...> <jenis>                     pindahkan grup ke jenis itu; jenis baru terbentuk sendiri
  itsvibes cred layout                                     tata letak spreadsheet kredensial (JSON) dan penjelasan kuncinya
  itsvibes cred layout set '<json>'                        ubah sebagian tata letak; spreadsheet disinkron ulang otomatis oleh server
  itsvibes cred layout reset                               kembali ke tata letak bawaan`

function fail(msg: string): never {
  console.error(`itsvibes: ${msg}`)
  process.exit(1)
}

function flags(args: string[]) {
  const named = new Map<string, string>()
  const rest: string[] = []
  for (const a of args) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a)
    if (m) named.set(m[1], m[2] ?? 'true')
    else rest.push(a)
  }
  return { named, rest }
}

function nextId(type: AccountType): string {
  const used = new Set([...RESERVED_IDS, ...extraAccounts().map(a => a.id)])
  if (type === 'grok') {
    for (let n = 1; ; n++) if (!used.has(n === 1 ? 'grok' : `grok${n}`)) return n === 1 ? 'grok' : `grok${n}`
  }
  for (let n = 3; ; n++) if (!used.has(`akun${n}`)) return `akun${n}`
}

async function login(args: string[]) {
  const { named } = flags(args)
  const type = named.get('type')
  if (type !== 'claude' && type !== 'grok') fail('wajib --type=claude atau --type=grok')
  const list = extraAccounts()
  const id = named.get('name') ?? nextId(type)
  if (!/^[a-z0-9-]{2,20}$/.test(id)) fail('--name hanya huruf kecil, angka, dan tanda hubung (2 sampai 20 karakter)')
  if (RESERVED_IDS.includes(id)) fail(`nama ${id} dipakai sumber bawaan`)
  const existing = list.find(a => a.id === id)
  if (existing && existing.type !== type) fail(`${id} sudah dipakai akun ${existing.type}`)
  const label = named.get('label') ?? existing?.label ?? (type === 'grok' ? `Grok${id === 'grok' ? '' : ' ' + id.replace(/^grok/, '')}` : `Akun ${id.replace(/^akun/, '') || id}`)
  console.log(`${existing ? 'Login ulang' : 'Akun baru'}: ${id} (${label}, ${type}), folder ${accountDir(id)}`)
  if (type === 'claude') {
    prepareAccount(id)
    const r = spawnSync(CLAUDE_BIN, ['auth', 'login'], { stdio: 'inherit', env: { ...process.env, ...sourceEnv(id) } })
    if (r.error) fail(`tidak bisa menjalankan ${CLAUDE_BIN}: ${r.error.message}`)
    if (r.status !== 0 || !hasLogin(type, id)) fail(`login belum selesai${existing ? '' : ', akun belum ditambahkan'}. Ulangi: itsvibes auth login --type=${type} --name=${id}`)
  } else {
    // login xAI dilakukan itsvibes sendiri (device code), tanpa Grok CLI
    try {
      await deviceLogin(id, (url, code) => console.log(`\nBuka alamat ini di browser:\n\n  ${url}\n\nlalu pastikan kode yang tampil sama dengan: ${code}\nMenunggu persetujuan...`))
    } catch (e) {
      fail(`${(e as Error).message}${existing ? '' : ' Akun belum ditambahkan.'}`)
    }
  }
  if (!existing) saveExtraAccounts([...list, { id, label, type }])
  else if (named.has('label')) saveExtraAccounts(list.map(a => (a.id === id ? { id, label, type } : a)))
  console.log(`Selesai. Sumber "${label}" langsung muncul di pilihan sumber AI (aplikasi dan web).`)
}

const CRED_RUN_LIMIT = 10 * 1024 * 1024

// Jalankan perintah dengan kredensial di environment-nya. Keluaran ditampung lalu disensor sebelum dicetak, supaya nilai yang
// terpotong di batas potongan data tidak lolos; exit code perintah diteruskan.
function credRun(args: string[]): Promise<number> {
  // "--" memisahkan opsi dari perintah; tanpa "--", argumen sesudah opsi --use dianggap perintah
  const split = args.indexOf('--')
  const parsed = flags(split < 0 ? args : args.slice(0, split))
  const cmd = split < 0 ? parsed.rest : args.slice(split + 1)
  const use = parsed.named.get('use')?.split(',').filter(Boolean)
  if (!cmd.length) fail('Pakai: itsvibes cred run [--use=grup] -- <perintah...>')
  const known = new Set(listCreds().map(g => g.name))
  for (const u of use ?? []) if (!known.has(u)) fail(`grup "${u}" tidak ada. Lihat: itsvibes cred list`)
  const env = credEnv(use)
  const child = cmd.length === 1 ? spawn('/bin/sh', ['-c', cmd[0]], { env: { ...process.env, ...env } }) : spawn(cmd[0], cmd.slice(1), { env: { ...process.env, ...env } })
  const out: Buffer[] = []
  const err: Buffer[] = []
  let size = 0
  const keep = (to: Buffer[]) => (d: Buffer) => {
    size += d.length
    if (size <= CRED_RUN_LIMIT) to.push(d)
  }
  child.stdout.on('data', keep(out))
  child.stderr.on('data', keep(err))
  process.stdin.pipe(child.stdin)
  process.stdin.on('error', () => undefined)
  child.stdin.on('error', () => undefined)
  return new Promise(resolve => {
    child.on('error', e => {
      process.stderr.write(`itsvibes: ${scrub(e.message, env)}\n`)
      resolve(127)
    })
    child.on('close', (code, signal) => {
      process.stdout.write(scrub(Buffer.concat(out).toString('utf8'), env))
      process.stderr.write(scrub(Buffer.concat(err).toString('utf8'), env))
      if (size > CRED_RUN_LIMIT) process.stderr.write('itsvibes: keluaran lebih dari 10 MB, sisanya dibuang\n')
      resolve(code ?? (signal ? 128 : 1))
    })
  })
}

const [group, cmd, ...rest] = process.argv.slice(2)

if (group === 'pair') {
  console.log(`Kode pairing itsvibes: ${createPairCode()} (berlaku 10 menit, maksimal 5 kali salah)`)
} else if (group === 'auth' && cmd === 'login') {
  await login(rest)
} else if (group === 'auth' && cmd === 'list') {
  for (const s of gatewaySources()) {
    console.log([s.id, s.label, s.type, s.ready ? 'siap' : 'BELUM login', 'plan' in s ? (s.plan ?? '-') : '-', 'expiresInMin' in s && s.expiresInMin != null ? `${s.expiresInMin} mnt` : '-'].join('\t'))
  }
} else if (group === 'auth' && cmd === 'import') {
  const { named, rest: pos } = flags(rest)
  if (pos.length !== 2) fail(USAGE)
  try {
    console.log(importCredentials(pos[0], pos[1], named.has('force')))
  } catch (e) {
    fail((e as Error).message)
  }
} else if (group === 'auth' && cmd === 'remove') {
  const id = rest[0]
  const list = extraAccounts()
  if (!id || !list.some(a => a.id === id)) fail(`${id ?? '(kosong)'} bukan akun tambahan. Lihat: itsvibes auth list`)
  saveExtraAccounts(list.filter(a => a.id !== id))
  console.log(`${id} dikeluarkan dari daftar. Folder ${accountDir(id)} tetap ada; hapus manual kalau tidak dipakai lagi.`)
} else if (group === 'cred' && cmd === 'list') {
  const all = listCreds()
  if (!all.length) console.log('Belum ada kredensial. Isi lewat tab Cred di itsvibes.')
  for (const g of all) console.log(`${g.name}\t${g.fields.map(f => f.variable).join(' ')}`)
} else if (group === 'cred' && cmd === 'run') {
  process.exit(await credRun(rest))
} else if (group === 'cred' && ['rename', 'delete', 'key', 'undo', 'history'].includes(cmd)) {
  // struktur saja: nilai dipindah di dalam berkas dan tidak pernah dicetak. Agen boleh memakainya.
  const before = new Set(listCreds().flatMap(g => g.fields.map(f => f.variable)))
  const { named, rest: pos } = flags(rest)
  const show = (gs: ReturnType<typeof listCreds>, touched: string[]) => {
    for (const g of gs.filter(x => touched.includes(x.name))) {
      console.log(`${g.name}\t[${g.type}]\t${g.fields.map(f => f.variable + (f.empty ? '(kosong)' : '')).join(' ')}`)
    }
    const after = new Set(gs.flatMap(g => g.fields.map(f => f.variable)))
    const gone = [...before].filter(v => !after.has(v))
    const added = [...after].filter(v => !before.has(v))
    if (gone.length) console.log(`Variabel lama yang tidak berlaku lagi: ${gone.join(' ')}`)
    if (added.length) console.log(`Variabel baru: ${added.join(' ')}`)
    console.log('Tersimpan (cadangan dibuat; batalkan dengan itsvibes cred undo). Spreadsheet disinkron ulang server dalam beberapa detik.')
  }
  const usage = (u: string): never => fail(`Pakai: itsvibes cred ${u}`)
  try {
    if (cmd === 'rename') {
      if (pos.length !== 2) usage('rename <grup> <grup-baru>')
      show(renameGroup(pos[0], pos[1]), [pos[1]])
    } else if (cmd === 'delete') {
      if (pos.length !== 1) usage('delete <grup>')
      show(removeGroup(pos[0]), [])
    } else if (cmd === 'undo') {
      const r = undoCred()
      console.log(`Dibatalkan: ${r.label}`)
      for (const g of r.groups) console.log(`${g.name}\t[${g.type}]\t${g.fields.map(f => f.variable).join(' ')}`)
    } else if (cmd === 'history') {
      const h = credHistory()
      if (!h.length) console.log('Belum ada cadangan.')
      for (const x of h) console.log(`${x.at}\t${x.label}`)
    } else {
      const [sub, g, ...args] = pos
      const type = named.get('type')
      if (sub === 'add') {
        if (!g || !args.length) usage('key add <grup> <KUNCI...> [--type=jenis]')
        show(addKeys(g, args, type), [g])
      } else if (sub === 'rename') {
        if (!g || args.length !== 2) usage('key rename <grup> <KUNCI> <KUNCI_BARU>')
        show(renameKey(g, args[0], args[1]), [g])
      } else if (sub === 'move') {
        if (!g || args.length < 2) usage('key move <grup> <KUNCI...> <grup-tujuan> [--as=KUNCI_BARU] [--type=jenis]')
        const to = args[args.length - 1]
        show(moveKeys(g, args.slice(0, -1), to, { as: named.get('as'), type }), [g, to])
      } else if (sub === 'delete') {
        if (!g || !args.length) usage('key delete <grup> <KUNCI...>')
        show(deleteKeys(g, args), [g])
      } else usage('key add|rename|move|delete ...')
    }
  } catch (e) {
    fail(e instanceof CredError ? e.message : String(e))
  }
} else if (group === 'cred' && cmd === 'type') {
  // hanya label, tidak berisi rahasia: agen boleh memindahkan grup antar jenis
  const show = (all: ReturnType<typeof listCreds>) => {
    const by = new Map<string, string[]>()
    for (const g of all) by.set(g.type, [...(by.get(g.type) ?? []), g.name])
    for (const [t, gs] of [...by].sort(([a], [b]) => a.localeCompare(b))) console.log(`${t}\t${gs.join(' ')}`)
  }
  if (!rest.length) show(listCreds())
  else if (rest.length < 2) fail('Pakai: itsvibes cred type <grup...> <jenis>   (contoh: itsvibes cred type odoo_pg odoo_finance Odoo)')
  else {
    try {
      show(setCredType(rest.slice(0, -1), rest[rest.length - 1]))
      console.log('Tersimpan. Sidebar berubah saat tab Cred dimuat ulang; spreadsheet disinkron ulang server dalam beberapa detik.')
    } catch (e) {
      fail(e instanceof CredError ? e.message : String(e))
    }
  }
} else if (group === 'cred' && cmd === 'layout') {
  // tidak berisi rahasia: agen boleh membaca dan mengubahnya
  const [sub, ...arg] = rest
  try {
    if (!sub) console.log(`${JSON.stringify(loadLayout(), null, 2)}\n\n${LAYOUT_HELP}`)
    else if (sub === 'set' && arg.length) console.log(`${JSON.stringify(setLayout(arg.join(' ')), null, 2)}\nTersimpan. Server menyinkronkan ulang spreadsheet dalam beberapa detik (lihat Settings di tab Cred).`)
    else if (sub === 'reset') console.log(`${JSON.stringify(resetLayout(), null, 2)}\nKembali ke bawaan. Spreadsheet disinkron ulang dalam beberapa detik.`)
    else fail("Pakai: itsvibes cred layout [set '<json>' | reset]")
  } catch (e) {
    fail((e as Error).message)
  }
} else {
  console.log(USAGE)
  process.exit(group ? 1 : 0)
}
