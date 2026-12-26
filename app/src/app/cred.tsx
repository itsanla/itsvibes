import * as Clipboard from 'expo-clipboard'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { CredGroup, CredSync, DriveFolder, GoogleStatus } from '../../../shared/protocol'
import Icon from '../components/Icon'
import Sheet, { Group, Row } from '../components/Sheet'
import { useClient } from '../lib/client'
import { drawer } from '../lib/drawer'
import { setSide } from '../lib/side'
import { C, mono } from '../lib/theme'
import { groupCode, useTotp, useTotpFeed } from '../lib/totp'
import { DEFAULT_TYPE, PRESETS, TOTP_TYPE, TYPES, cleanType, extraTypes, setCreds, setRevealed, typeOf, useCreds, varName } from '../web/creds'

// Halaman Cred di HP (pasangan web/CredView): formulir satu grup (?g=, ?new=1), daftar kode TOTP (?totp=1), semua kredensial
// sekaligus (?all=1), dan pengaturan sinkron spreadsheet (?settings=1). Nilai tersimpan baru dikirim ke HP lewat Tampilkan, setelah
// password halaman Cred benar, dan ditutup lagi begitu halaman ini ditinggalkan.

interface FormRow { key: string; value: string; had: boolean; empty?: boolean }
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const when = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

function useCopy() {
  const c = useClient()
  return (text: string, toast = 'Disalin') => {
    void Clipboard.setStringAsync(text)
    c.showToast(toast)
  }
}

export default function CredScreen() {
  const c = useClient()
  const insets = useSafeAreaInsets()
  const { list } = useCreds(c)
  const { g, settings, totp, all, type } = useLocalSearchParams<{ g?: string; new?: string; settings?: string; totp?: string; all?: string; type?: string }>()
  const group = g ? list?.find(x => x.name === g) : undefined
  useEffect(() => setSide({ mode: 'cred' }), [])
  useFocusEffect(useCallback(() => () => setRevealed(null), []))

  const title = settings ? 'Pengaturan sinkron' : totp ? 'TOTP' : all ? 'Semua kredensial' : g ?? 'Cred baru'
  let body: ReactNode
  if (settings) body = <SyncSettings />
  else if (totp) body = <TotpList list={list} />
  else if (all) body = <GlobalView list={list} />
  else {
    body = (
      <>
        {g && !list ? <ActivityIndicator color={C.accent} style={{ margin: 20 }} /> : null}
        {g && list && !group ? <Text style={s.note}>Grup &quot;{g}&quot; tidak ditemukan.</Text> : null}
        {group ? <RevealBar /> : null}
        {group && typeOf(group.type) === TOTP_TYPE && group.fields.some(f => f.key === 'SEED') ? <TotpCard name={group.name} /> : null}
        {!g || group ? <CredForm key={g ?? `baru:${type ?? ''}`} group={group} initialType={g ? undefined : type} /> : null}
      </>
    )
  }
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[s.header, { paddingTop: insets.top + 6 }]}>
        <Pressable style={s.hbtn} onPress={() => drawer.open()} hitSlop={8} accessibilityLabel="Menu">
          <Icon name="menu" size={24} />
        </Pressable>
        <Text style={s.title} numberOfLines={1}>{title}</Text>
        {group ? <View style={s.pill}><Icon name="shield" size={13} color={C.ok} /><Text style={s.pillText}>Di Bima</Text></View> : null}
      </View>
      {/* kolom yang sedang diisi digulir ke atas keyboard */}
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, gap: 12 }} keyboardShouldPersistTaps="handled">
        {body}
      </KeyboardAwareScrollView>
    </View>
  )
}

// ---------- TOTP ----------

function TotpCard({ name }: { name: string }) {
  const c = useClient()
  const copy = useCopy()
  useTotpFeed(c, [name])
  const t = useTotp(name)
  if (t.bad) return <Text style={s.err}>Isi SEED bukan seed TOTP yang valid. Pakai kode base32 atau alamat otpauth://totp/…</Text>
  const low = t.left <= 5
  return (
    <Pressable style={s.card} disabled={!t.code} onPress={() => t.code && copy(t.code, 'Kode disalin')}>
      <Text style={[s.bigCode, low && { color: C.warn }]}>{t.code ? groupCode(t.code) : '······'}</Text>
      <View style={s.bar}><View style={[s.barFill, low && { backgroundColor: C.warn }, { width: `${(t.left / t.period) * 100}%` }]} /></View>
      <Text style={s.hint}>{t.left} detik · ketuk untuk menyalin</Text>
    </Pressable>
  )
}

function TotpRow({ name }: { name: string }) {
  const copy = useCopy()
  const t = useTotp(name)
  const low = t.left <= 5
  return (
    <Pressable style={({ pressed }) => [s.totpRow, pressed && s.pressed]} onPress={() => router.replace(`/cred?g=${encodeURIComponent(name)}`)}>
      <Icon name="shield" size={17} color={C.accent} />
      <Text style={s.totpName} numberOfLines={1}>{name}</Text>
      {t.bad ? <Text style={[s.hint, { color: C.err }]}>seed tidak valid</Text> : (
        <>
          <Text style={[s.totpCode, low && { color: C.warn }]}>{t.code ? groupCode(t.code) : '··· ···'}</Text>
          <Text style={[s.totpLeft, low && { color: C.warn }]}>{t.left}s</Text>
        </>
      )}
      <Pressable hitSlop={10} disabled={!t.code} onPress={() => t.code && copy(t.code, 'Kode disalin')}>
        <Icon name="copy" size={18} color={t.code ? C.text : C.faint} />
      </Pressable>
    </Pressable>
  )
}

function TotpList({ list }: { list: CredGroup[] | null }) {
  const c = useClient()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const all = (list ?? []).filter(g => typeOf(g.type) === TOTP_TYPE).sort((a, b) => a.name.localeCompare(b.name))
  const groups = q ? all.filter(g => g.name.toLowerCase().includes(q)) : all
  useTotpFeed(c, all.filter(g => g.fields.some(f => f.key === 'SEED')).map(g => g.name))
  return (
    <>
      <Search value={query} onChange={setQuery} placeholder="Cari akun TOTP" />
      <Text style={s.hint}>Kode dihitung di server dan selalu terlihat. Ikon salin menyalin kode; ketuk baris untuk detailnya.</Text>
      {!list ? <ActivityIndicator color={C.accent} /> : null}
      {list && !all.length ? <Text style={s.note}>Belum ada akun TOTP. Tambahkan lewat Cred baru, isi cepat TOTP.</Text> : null}
      {list && all.length && !groups.length ? <Text style={s.note}>Tidak ada yang cocok.</Text> : null}
      <View style={s.listBox}>{groups.map(g => <TotpRow key={g.name} name={g.name} />)}</View>
    </>
  )
}

// ---------- semua kredensial ----------

function GlobalView({ list }: { list: CredGroup[] | null }) {
  const c = useClient()
  const copy = useCopy()
  const { revealed } = useCreds(c)
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const groups = (list ?? []).filter(g => !q || g.name.toLowerCase().includes(q) || typeOf(g.type).toLowerCase().includes(q) || g.fields.some(f => f.key.toLowerCase().includes(q)))
  const count = (list ?? []).reduce((n, g) => n + g.fields.length, 0)
  return (
    <>
      <Search value={query} onChange={setQuery} placeholder="Cari grup, jenis, atau kunci" />
      <Text style={s.hint}>{(list ?? []).length} grup, {count} nilai</Text>
      <RevealBar label="Tampilkan semua" />
      {!list ? <ActivityIndicator color={C.accent} /> : null}
      {list && !groups.length ? <Text style={s.note}>{q ? 'Tidak ada yang cocok.' : 'Belum ada kredensial.'}</Text> : null}
      {groups.map(g => (
        <View key={g.name} style={s.listBox}>
          <Pressable style={s.globalHead} onPress={() => router.replace(`/cred?g=${encodeURIComponent(g.name)}`)}>
            <Icon name="shield" size={15} color={C.accent} />
            <Text style={s.globalName}>{g.name}</Text>
            <Text style={s.typePill}>{typeOf(g.type)}</Text>
          </Pressable>
          {g.fields.map(f => {
            const value = revealed?.[g.name]?.[f.key]
            return (
              <View key={f.key} style={s.globalRow}>
                <Text style={s.globalKey}>{f.key}</Text>
                <Text style={s.globalVal} numberOfLines={1}>{value ?? (f.empty ? 'belum diisi' : '••••••••')}</Text>
                {value !== undefined ? <Pressable hitSlop={10} onPress={() => copy(value)}><Icon name="copy" size={17} /></Pressable> : null}
              </View>
            )
          })}
        </View>
      ))}
    </>
  )
}

// ---------- Tampilkan ----------

function RevealBar({ label = 'Tampilkan' }: { label?: string }) {
  const c = useClient()
  const { revealed } = useCreds(c)
  const [open, setOpen] = useState(false)
  const [isSet, setIsSet] = useState<boolean | null>(null)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const creating = isSet === false

  const show = () => {
    setOpen(true)
    setErr('')
    setIsSet(null)
    c.credLock().then(l => setIsSet(l.set), e => setErr(errText(e)))
  }
  const close = () => {
    setOpen(false)
    setPw('')
    setPw2('')
    setErr('')
  }
  const submit = async () => {
    if (creating && pw !== pw2) return setErr('Konfirmasi password tidak sama')
    setBusy(true)
    setErr('')
    try {
      if (creating) await c.setCredLock(pw)
      setRevealed(await c.revealCreds(pw))
      close()
    } catch (e) {
      setErr(errText(e))
    }
    setBusy(false)
  }

  return (
    <>
      {revealed ? (
        <View style={s.revealRow}>
          <View style={[s.pill, { borderColor: C.warn }]}><Icon name="eye" size={13} color={C.warn} /><Text style={[s.pillText, { color: C.warn }]}>Nilai ditampilkan</Text></View>
          <Pressable style={s.mini} onPress={() => setRevealed(null)}><Text style={s.miniText}>Sembunyikan</Text></Pressable>
        </View>
      ) : (
        <Pressable style={[s.mini, { alignSelf: 'flex-start' }]} onPress={show}>
          <Icon name="eye" size={16} color={C.text} />
          <Text style={s.miniText}>{label}</Text>
        </Pressable>
      )}
      <Sheet visible={open} onClose={close} title={creating ? 'Buat password Cred' : 'Password halaman Cred'}>
        <Text style={s.sheetHint}>
          {isSet === null ? 'Memeriksa…' : creating ? 'Password ini diminta setiap kali Anda menekan Tampilkan, dan tidak bisa dibaca agen.' : 'Masukkan password halaman Cred untuk menampilkan nilai kredensial.'}
        </Text>
        <TextInput style={s.sheetInput} value={pw} onChangeText={setPw} secureTextEntry autoFocus placeholder={creating ? 'Password baru (minimal 6 karakter)' : 'Password'} placeholderTextColor={C.faint} onSubmitEditing={() => !creating && pw && void submit()} />
        {creating ? <TextInput style={s.sheetInput} value={pw2} onChangeText={setPw2} secureTextEntry placeholder="Ulangi password" placeholderTextColor={C.faint} /> : null}
        <Pressable style={[s.btn, (busy || isSet === null || !pw) && s.off]} disabled={busy || isSet === null || !pw} onPress={() => void submit()}>
          <Text style={s.btnText}>{busy ? 'Memeriksa…' : creating ? 'Buat dan tampilkan' : 'Tampilkan'}</Text>
        </Pressable>
        {err ? <Text style={[s.err, { marginTop: 10 }]}>{err}</Text> : null}
      </Sheet>
    </>
  )
}

// ---------- formulir grup ----------

function CredForm({ group, initialType }: { group?: CredGroup; initialType?: string }) {
  const c = useClient()
  const copy = useCopy()
  const { revealed, list } = useCreds(c)
  const [name, setName] = useState(group?.name ?? '')
  const [type, setType] = useState(typeOf(group?.type ?? initialType))
  const [rows, setRows] = useState<FormRow[]>(() => (group ? group.fields.map(f => ({ key: f.key, value: '', had: true, empty: f.empty })) : [{ key: '', value: '', had: false }]))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [picking, setPicking] = useState(false)
  const [newType, setNewType] = useState('')
  const g = group?.name

  const preset = (p: (typeof PRESETS)[number]) => {
    setName(n => n || p.name)
    setType(p.type)
    setRows(p.keys.map(key => ({ key, value: '', had: false })))
  }
  const setRow = (i: number, patch: Partial<FormRow>) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const clean = name.trim().toLowerCase()
  const used = rows.filter(r => r.key.trim())
  const ready = !!clean && used.length > 0 && used.every(r => r.had || r.value !== '')
  const types = [...new Set([...TYPES, ...extraTypes(), ...(list ?? []).map(x => typeOf(x.type))])]

  const save = () => {
    setBusy(true)
    setErr('')
    c.saveCred(clean, used.map(r => ({ key: r.key.trim(), value: r.value })), type.trim() || DEFAULT_TYPE).then(
      l => {
        setCreds(l)
        setBusy(false)
        setRows(rs => rs.filter(r => r.key.trim()).map(r => ({ ...r, value: '', had: true, empty: r.empty && r.value === '' })))
        c.showToast('Tersimpan di Bima')
        router.replace(`/cred?g=${encodeURIComponent(clean)}`)
      },
      e => {
        setErr(errText(e))
        setBusy(false)
      },
    )
  }
  const remove = () => {
    if (!group) return
    setBusy(true)
    c.deleteCred(group.name).then(
      l => {
        setCreds(l)
        setBusy(false)
        c.showToast('Grup dihapus')
        router.replace('/cred?new=1')
      },
      e => {
        setErr(errText(e))
        setBusy(false)
      },
    )
  }
  const vars = used.map(r => varName(clean || 'grup', r.key.trim()))

  return (
    <View style={{ gap: 10 }}>
      <Text style={s.hint}>Isi kredensial di sini, bukan di percakapan. Agen hanya tahu nama variabel dan memakainya lewat itsvibes cred run; keluarannya disensor.</Text>
      {!g ? (
        <View style={s.chips}>
          <Text style={s.label}>Isi cepat</Text>
          {PRESETS.map(p => <Pressable key={p.label} style={s.chip} onPress={() => preset(p)}><Text style={s.chipText}>{p.label}</Text></Pressable>)}
        </View>
      ) : null}
      <Text style={s.label}>Nama grup</Text>
      <TextInput style={[s.field, !!g && s.readOnly]} value={name} editable={!g} maxLength={32} placeholder="odoo" placeholderTextColor={C.faint} autoCapitalize="none" autoCorrect={false} onChangeText={setName} />
      <Text style={s.label}>Jenis</Text>
      <Pressable style={[s.field, s.select]} onPress={() => setPicking(true)}>
        <Text style={{ color: C.text, fontSize: 15, flex: 1 }}>{type}</Text>
        <Icon name="chevronDown" size={16} color={C.dim} />
      </Pressable>
      <Text style={s.label}>Isi</Text>
      {rows.map((r, i) => {
        const open = r.had && g ? revealed?.[g]?.[r.key.toUpperCase()] : undefined
        const shown = r.value !== '' ? r.value : open ?? ''
        return (
          <View key={i} style={s.rowBox}>
            <View style={s.rowTop}>
              <TextInput style={[s.keyField, r.had && s.readOnly]} value={r.key} editable={!r.had} placeholder="KUNCI" placeholderTextColor={C.faint} autoCapitalize="characters" autoCorrect={false} maxLength={40} onChangeText={v => setRow(i, { key: v.toUpperCase() })} />
              {open !== undefined ? <Pressable hitSlop={8} onPress={() => copy(shown)}><Icon name="copy" size={18} /></Pressable> : null}
              <Pressable hitSlop={8} onPress={() => setRows(rs => rs.filter((_, j) => j !== i))}><Icon name="close" size={18} color={C.dim} /></Pressable>
            </View>
            <TextInput
              style={[s.field, r.empty && r.value === '' && open === undefined && { borderColor: C.warn }]}
              value={shown}
              secureTextEntry={open === undefined}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={r.had ? (r.empty ? 'Belum diisi. Ketik nilainya' : 'Tersimpan. Ketik untuk mengganti') : 'Nilai'}
              placeholderTextColor={C.faint}
              onChangeText={v => setRow(i, { value: v })}
            />
            {r.key.trim() ? <Text style={s.varName}>${varName(clean || 'grup', r.key.trim())}</Text> : null}
          </View>
        )
      })}
      <Pressable style={[s.mini, { alignSelf: 'flex-start' }]} onPress={() => setRows(rs => [...rs, { key: '', value: '', had: false }])}>
        <Icon name="plus" size={16} color={C.text} />
        <Text style={s.miniText}>Tambah baris</Text>
      </Pressable>
      {err ? <Text style={s.err}>{err}</Text> : null}
      <Pressable style={[s.btn, (!ready || busy) && s.off]} disabled={!ready || busy} onPress={save}>
        <Text style={s.btnText}>{busy ? 'Menyimpan…' : 'Simpan'}</Text>
      </Pressable>
      {group ? (
        sure ? (
          <View style={s.revealRow}>
            <Pressable style={s.mini} disabled={busy} onPress={remove}><Text style={[s.miniText, { color: C.err }]}>Ya, hapus grup ini</Text></Pressable>
            <Pressable style={s.mini} onPress={() => setSure(false)}><Text style={s.miniText}>Batal</Text></Pressable>
          </View>
        ) : (
          <Pressable style={[s.mini, { alignSelf: 'flex-start' }]} onPress={() => setSure(true)}><Text style={[s.miniText, { color: C.err }]}>Hapus grup</Text></Pressable>
        )
      ) : null}
      {vars.length ? (
        <View style={{ gap: 8, marginTop: 6 }}>
          <Text style={s.label}>Untuk agen (ketuk untuk menyalin)</Text>
          <View style={s.chips}>
            {vars.map(v => <Pressable key={v} style={s.chip} onPress={() => copy(`$${v}`)}><Text style={[s.chipText, { fontFamily: mono }]}>${v}</Text></Pressable>)}
          </View>
          <Text style={s.hint}>Sebut saja tugasnya, misalnya &quot;cek COA saya di Odoo&quot;. Agen mencari nama variabel lewat itsvibes cred list lalu menjalankan:</Text>
          <Text selectable style={s.codeBox}>{`itsvibes cred run -- <perintah>\nitsvibes cred run --use=${clean || 'grup'} 'curl -s "$${vars[0]}/..."'`}</Text>
        </View>
      ) : null}
      <Sheet visible={picking} onClose={() => setPicking(false)} title="Jenis">
        <Group>
          {types.map((t, i) => <Row key={t} first={i === 0} last={i === types.length - 1} title={t} selected={t === type} onPress={() => { setType(t); setPicking(false) }} />)}
        </Group>
        <TextInput style={s.sheetInput} value={newType} onChangeText={setNewType} maxLength={24} autoCorrect={false} placeholder="Atau ketik jenis baru" placeholderTextColor={C.faint} />
        <Pressable style={[s.btn, !cleanType(newType) && s.off]} disabled={!cleanType(newType)} onPress={() => { setType(cleanType(newType)); setNewType(''); setPicking(false) }}>
          <Text style={s.btnText}>Pakai jenis ini</Text>
        </Pressable>
      </Sheet>
    </View>
  )
}

// ---------- pengaturan sinkron spreadsheet ----------

function SyncSettings() {
  const c = useClient()
  const [gs, setGs] = useState<GoogleStatus | null>(null)
  const [sync, setSync] = useState<CredSync | null>(null)
  const [picking, setPicking] = useState(false)
  const [paste, setPaste] = useState(false)
  const [pasted, setPasted] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const loadGs = useCallback(() => c.googleStatus().then(setGs, () => setGs(null)), [c])
  useEffect(() => {
    void loadGs()
    c.credSync().then(setSync, e => setErr(errText(e)))
  }, [c, loadGs])
  // kembali dari login Google di browser (aplikasi aktif lagi): status dibaca ulang
  useEffect(() => {
    const sub = AppState.addEventListener('change', x => x === 'active' && void loadGs())
    return () => sub.remove()
  }, [loadGs])
  useEffect(() => {
    if (!sync?.running) return
    const t = setTimeout(() => c.credSync().then(setSync, () => {}), 2000)
    return () => clearTimeout(t)
  }, [c, sync])

  const act = (p: Promise<CredSync>) => {
    setBusy(true)
    setErr('')
    p.then(
      x => {
        setSync(x)
        setBusy(false)
        if (x.lastError) setErr(x.lastError)
      },
      e => {
        setErr(errText(e))
        setBusy(false)
      },
    )
  }
  const upload = async () => {
    setErr('')
    try {
      const DocumentPicker = await import('expo-document-picker')
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true })
      if (res.canceled) return
      const f = res.assets[0]
      if ((f.size ?? 0) > 8000) throw new Error('Berkas terlalu besar untuk client OAuth. Pastikan ini berkas client_secret_*.json')
      setBusy(true)
      setPaste(false)
      setGs(await c.googleClient(await (await fetch(f.uri)).text()))
      c.showToast('Berkas client tersimpan di Bima')
    } catch (e) {
      setErr(errText(e))
    }
    setBusy(false)
  }
  const connect = () => {
    setErr('')
    c.googleAuthUrl().then(r => {
      if (!gs?.auto) setPaste(true)
      void Linking.openURL(r.url)
    }, e => setErr(errText(e)))
  }
  const exchange = () => {
    setBusy(true)
    c.googleExchange(pasted).then(x => {
      setGs(x)
      setPaste(false)
      setPasted('')
      setBusy(false)
      c.showToast('Google terhubung')
    }, e => {
      setErr(errText(e))
      setBusy(false)
    })
  }
  const ready = !!gs?.connected && gs.drive

  return (
    <>
      <Text style={s.label}>Google</Text>
      <View style={s.listBox}>
        <View style={s.globalRow}>
          <Text style={[s.globalVal, { color: C.text }]} numberOfLines={2}>
            {!gs ? 'Memeriksa…' : gs.connected ? `Terhubung${gs.email ? ` sebagai ${gs.email}` : ''}` : gs.client ? 'Belum terhubung' : 'Unggah dulu berkas client OAuth (client_secret_*.json)'}
          </Text>
        </View>
        <View style={s.globalRow}>
          <Pressable style={[s.mini, busy && s.off]} disabled={busy} onPress={() => void upload()}><Text style={s.miniText}>{gs?.client ? 'Ganti berkas client' : 'Unggah berkas client'}</Text></Pressable>
          {gs?.client ? <Pressable style={[s.mini, busy && s.off]} disabled={busy} onPress={connect}><Text style={s.miniText}>{gs.connected ? 'Hubungkan ulang' : 'Hubungkan'}</Text></Pressable> : null}
        </View>
      </View>
      {gs?.client && !gs.auto ? (
        <Text style={s.hint}>Berkas ini client jenis Desktop, jadi Google mengembalikan login ke {gs.redirect ?? 'http://localhost'}, bukan ke itsvibes. Supaya cukup dua ketukan, buat OAuth client jenis Web application dengan Authorized redirect URI {c.url}/google/callback, lalu unggah berkasnya.</Text>
      ) : null}
      {gs?.connected && !gs.drive ? <Text style={s.err}>Koneksi ini belum punya izin Drive. Hubungkan ulang dan centang semua izin.</Text> : null}
      {paste ? (
        <>
          <Text style={s.hint}>Setelah menyetujui, halaman localhost gagal terbuka. Salin alamat lengkapnya (memuat code=) lalu tempel di sini.</Text>
          <TextInput style={[s.field, { minHeight: 70 }]} multiline value={pasted} onChangeText={setPasted} autoCapitalize="none" autoCorrect={false} placeholder="http://localhost/?state=...&code=..." placeholderTextColor={C.faint} />
          <Pressable style={[s.btn, (busy || !pasted.trim()) && s.off]} disabled={busy || !pasted.trim()} onPress={exchange}><Text style={s.btnText}>Selesai</Text></Pressable>
        </>
      ) : null}

      <Text style={[s.label, { marginTop: 8 }]}>Spreadsheet kredensial</Text>
      <Text style={s.hint}>Semua kredensial disalin ke satu spreadsheet di Google Drive, satu sheet per jenis, termasuk nilainya. Diperbarui otomatis setelah kredensial disimpan atau dihapus.</Text>
      <View style={s.listBox}>
        <View style={s.globalRow}>
          <Icon name="folder" size={17} color={C.accent} />
          <Text style={[s.globalVal, { color: C.text }]} numberOfLines={2}>{sync?.folderPath || sync?.folderId || 'Belum ada folder tujuan'}</Text>
          <Pressable style={[s.mini, (!ready || busy) && s.off]} disabled={!ready || busy} onPress={() => setPicking(true)}><Text style={s.miniText}>{sync?.folderId ? 'Ganti' : 'Pilih'}</Text></Pressable>
        </View>
        {sync?.folderId ? (
          <View style={s.globalRow}>
            <Text style={[s.globalVal, { color: C.dim }]}>{sync.running || busy ? 'Menyinkronkan…' : sync.lastSync ? `Terakhir ${when(sync.lastSync)}` : 'Belum pernah sinkron'}</Text>
            {sync.url ? <Pressable hitSlop={8} onPress={() => void Linking.openURL(sync.url!)}><Icon name="external" size={18} /></Pressable> : null}
            <Pressable style={[s.mini, (!ready || busy || sync.running) && s.off]} disabled={!ready || busy || sync.running} onPress={() => act(c.runCredSync())}>
              <Icon name="refresh" size={15} color={C.text} />
              <Text style={s.miniText}>Sinkron</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      {err || sync?.lastError ? <Text style={s.err}>{err || sync?.lastError}</Text> : null}
      <DrivePicker visible={picking} onClose={() => setPicking(false)} onPick={(id, p) => { setPicking(false); act(c.setSyncFolder(id, p)) }} />
    </>
  )
}

function DrivePicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (id: string, path: string) => void }) {
  const c = useClient()
  const [trail, setTrail] = useState<DriveFolder[]>([{ id: 'root', name: 'Drive Saya' }])
  const [items, setItems] = useState<DriveFolder[] | null>(null)
  const [err, setErr] = useState('')
  const here = trail[trail.length - 1]
  useEffect(() => {
    if (!visible) return
    let live = true
    c.driveFolders(here.id).then(
      f => { if (live) { setItems(f); setErr('') } },
      e => { if (live) setErr(errText(e)) },
    )
    return () => { live = false }
  }, [c, here.id, visible])
  const go = (next: DriveFolder[]) => {
    setItems(null)
    setTrail(next)
  }
  return (
    <Sheet visible={visible} onClose={onClose} title={here.name} onBack={trail.length > 1 ? () => go(trail.slice(0, -1)) : undefined}>
      {err ? <Text style={s.err}>{err}</Text> : null}
      {!items && !err ? <ActivityIndicator color={C.accent} style={{ margin: 16 }} /> : null}
      {items && !items.length ? <Text style={s.sheetHint}>Tidak ada subfolder.</Text> : null}
      {items?.length ? (
        <Group>
          {items.map((f, i) => <Row key={f.id} first={i === 0} last={i === items.length - 1} title={f.name} onPress={() => go([...trail, f])} right={<Icon name="chevronRight" size={18} color={C.dim} />} />)}
        </Group>
      ) : null}
      <Pressable style={s.btn} onPress={() => onPick(here.id, trail.map(f => f.name).join(' / '))}>
        <Text style={s.btnText}>Simpan ke &quot;{here.name}&quot;</Text>
      </Pressable>
    </Sheet>
  )
}

function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <View style={s.search}>
      <Icon name="search" size={16} color={C.dim} />
      <TextInput style={s.searchInput} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={C.faint} autoCapitalize="none" autoCorrect={false} />
      {value ? <Pressable hitSlop={8} onPress={() => onChange('')}><Icon name="close" size={15} color={C.dim} /></Pressable> : null}
    </View>
  )
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.bg, paddingHorizontal: 8, paddingBottom: 8, borderBottomColor: C.border, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { padding: 7 },
  title: { flex: 1, color: C.text, fontSize: 17, fontWeight: '700' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4, marginRight: 6 },
  pillText: { color: C.ok, fontSize: 12, fontWeight: '600' },
  note: { color: C.dim, fontSize: 14 },
  hint: { color: C.dim, fontSize: 13, lineHeight: 19 },
  err: { color: C.err, fontSize: 14, lineHeight: 20 },
  label: { color: C.dim, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  field: { backgroundColor: C.card, color: C.text, fontSize: 15, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: C.border },
  readOnly: { opacity: 0.7 },
  select: { flexDirection: 'row', alignItems: 'center' },
  rowBox: { gap: 6, padding: 10, borderRadius: 14, backgroundColor: C.panel },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  keyField: { flex: 1, color: C.text, fontSize: 14, fontFamily: mono, paddingVertical: 4 },
  varName: { color: C.faint, fontSize: 12, fontFamily: mono },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  chip: { backgroundColor: C.panel2, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { color: C.text, fontSize: 13 },
  mini: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.panel2, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  miniText: { color: C.text, fontSize: 14, fontWeight: '600' },
  off: { opacity: 0.4 },
  btn: { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginTop: 4 },
  btnText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  revealRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sheetHint: { color: C.dim, fontSize: 15, lineHeight: 21, marginBottom: 12, marginHorizontal: 4 },
  sheetInput: { backgroundColor: C.card, color: C.text, fontSize: 16, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12 },
  card: { alignItems: 'center', gap: 10, padding: 18, borderRadius: 16, backgroundColor: C.panel },
  bigCode: { color: C.text, fontSize: 38, fontWeight: '700', fontFamily: mono, letterSpacing: 2 },
  bar: { alignSelf: 'stretch', height: 4, borderRadius: 2, backgroundColor: C.panel2, overflow: 'hidden' },
  barFill: { height: 4, backgroundColor: C.accent },
  listBox: { borderRadius: 14, backgroundColor: C.panel, overflow: 'hidden' },
  totpRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  pressed: { backgroundColor: C.panel2 },
  totpName: { flex: 1, color: C.text, fontSize: 15 },
  totpCode: { color: C.text, fontSize: 17, fontWeight: '700', fontFamily: mono },
  totpLeft: { color: C.faint, fontSize: 12, width: 26, textAlign: 'right' },
  globalHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 6 },
  globalName: { flex: 1, color: C.text, fontSize: 15, fontWeight: '700' },
  typePill: { color: C.dim, fontSize: 12, backgroundColor: C.panel2, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  globalRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 9 },
  globalKey: { color: C.dim, fontSize: 13, fontFamily: mono, width: 110 },
  globalVal: { flex: 1, color: C.text, fontSize: 14, fontFamily: mono },
  codeBox: { color: C.dim, fontFamily: mono, fontSize: 12, lineHeight: 18, backgroundColor: C.code, borderRadius: 10, padding: 10 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.panel2, borderRadius: 10, paddingHorizontal: 10 },
  searchInput: { flex: 1, color: C.text, fontSize: 15, paddingVertical: 8 },
})
