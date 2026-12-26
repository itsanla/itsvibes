import * as Clipboard from 'expo-clipboard'
import { type ReactNode, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native'
import type { SourceInfo } from '../../../shared/protocol'
import { C, mono } from '../lib/theme'
import { type AccountForm, type LoginType, TYPE_NAME, canLogin, canReadModels, canRemove, formReady, formTitle, loginTitle, stateText, useAccounts } from '../lib/useAccounts'
import Icon from './Icon'
import Sheet, { Group, Row, SectionLabel } from './Sheet'

// Bagian "Akun AI" di Pengaturan HP, pasangan web/AccountsSection: daftar akun, ketuk untuk login ulang, mengubah, atau menghapus.
// Login yang sedang berjalan tetap jalan saat lembarnya ditutup (pengguna berpindah ke browser); dibuka lagi dari baris di bawah daftar.

type Page = { at: 'menu' | 'remove'; id: string } | { at: 'add' } | { at: 'login' } | { at: 'form'; back?: Page }

export default function AccountsSection() {
  const a = useAccounts()
  const [page, setPageState] = useState<Page | null>(null)
  const [copied, setCopied] = useState(false)
  const setPage = (p: Page | null) => {
    a.clearError()
    setCopied(false)
    setPageState(p)
  }
  const { job, form } = a
  const picked = page && 'id' in page ? a.sources.find(s => s.id === page.id) : undefined

  const close = () => {
    // hasil login yang sudah selesai atau gagal tidak perlu ditampilkan lagi
    if (page?.at === 'login' && !a.active) a.closeJob()
    a.setForm(null)
    setPage(null)
  }
  const login = async (type: LoginType, name?: string) => {
    if (await a.login(type, name)) setPage({ at: 'login' })
  }
  const edit = (f: AccountForm, back?: Page) => {
    a.setForm(f)
    setPage({ at: 'form', back })
  }
  const remove = async (id: string) => {
    if (await a.remove(id)) setPage(null)
  }
  const submit = async () => {
    if (await a.submit()) setPage(null)
  }

  const back: Page | undefined = page?.at === 'remove' ? { at: 'menu', id: page.id } : page?.at === 'form' ? page.back : undefined
  const title = page?.at === 'add' ? 'Tambah akun'
    : page?.at === 'login' && job ? `${loginTitle(job.type)}: ${job.label}`
    : page?.at === 'form' && form ? formTitle(form)
    : page?.at === 'remove' ? (page.id === 'merapi' ? 'Hapus key?' : `Hapus ${picked?.label ?? 'akun'}?`)
    : picked?.label

  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>Akun AI</Text>
      <Text style={s.help}>Tambah akun Claude, Grok, atau GPT (ChatGPT), atau sambungkan API lain yang berformat Anthropic. Kredensial disimpan di Bima dan tidak pernah dikirim balik ke layar ini.</Text>
      <View style={s.list}>
        {a.sources.map((x, i) => (
          <Pressable key={x.id} style={({ pressed }) => [s.item, i > 0 && s.line, pressed && { backgroundColor: C.panel2 }]} onPress={() => setPage({ at: 'menu', id: x.id })}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name} numberOfLines={1}>{x.label}</Text>
              <Text style={s.sub} numberOfLines={1}>{[TYPE_NAME[x.type], x.baseUrl, x.model].filter(Boolean).join(' · ')}</Text>
            </View>
            <Text style={[s.state, { color: x.ready ? C.ok : C.warn }]}>{stateText(x)}</Text>
            <Icon name="chevronRight" size={16} color={C.faint} />
          </Pressable>
        ))}
      </View>
      {a.hidden.map(id => (
        <View key={id} style={s.hidden}>
          <Text style={[s.help, { flex: 1 }]}>{id === 'personal' ? 'Personal' : 'Produk'} sudah dihapus dari daftar.</Text>
          <Btn label="Kembalikan" disabled={a.busy} onPress={() => void a.restore(id)} />
        </View>
      ))}
      {job && page?.at !== 'login' ? (
        <Btn label={a.active ? `${loginTitle(job.type)} belum selesai, buka lagi` : `Hasil ${loginTitle(job.type)}`} onPress={() => setPage({ at: 'login' })} />
      ) : null}
      <Btn label="Tambah akun" disabled={a.busy || a.active} onPress={() => setPage({ at: 'add' })} />

      <Sheet
        visible={!!page}
        onClose={close}
        onBack={back ? () => { a.setForm(null); setPage(back) } : undefined}
        title={title}
        right={a.busy ? <ActivityIndicator color={C.accent} /> : undefined}
      >
        {a.error ? <Text style={[s.text, { color: C.err }]}>{a.error}</Text> : null}
        {page?.at === 'menu' && picked ? <Menu x={picked} locked={a.busy || a.active} onLogin={login} onEdit={f => edit(f, page)} onRemove={() => setPage({ at: 'remove', id: picked.id })} /> : null}
        {page?.at === 'add' ? (
          <Group>
            <Row first title="Akun Claude" subtitle="Login di browser, lalu tempel kodenya" onPress={() => !a.busy && void login('claude')} />
            <Row title="Akun Grok" subtitle="Setujui kode di halaman xAI" onPress={() => !a.busy && void login('grok')} />
            <Row title="Akun GPT" subtitle="Setujui kode di halaman OpenAI" onPress={() => !a.busy && void login('gpt')} />
            <Row last title="API lain" subtitle="Alamat dan key API berformat Anthropic" onPress={() => edit({ kind: 'api', label: '', baseUrl: '', model: '', key: '' }, page)} />
          </Group>
        ) : null}
        {page?.at === 'remove' ? (
          <>
            <Text style={s.text}>{page.id === 'merapi' ? 'Key Merapi dihapus dari Bima.' : page.id === 'personal' ? 'Personal dikeluarkan dari daftar. Login Claude Code di terminal Bima tidak tersentuh.' : 'Akun ini dikeluarkan dari daftar dan loginnya dihapus dari Bima. Riwayat sesi tetap ada.'}</Text>
            <Group>
              <Row first title={<Text style={s.danger}>Hapus</Text>} onPress={() => !a.busy && void remove(page.id)} />
              <Row last title="Batal" onPress={() => setPage({ at: 'menu', id: page.id })} />
            </Group>
          </>
        ) : null}
        {page?.at === 'form' && form ? (
          <>
            <Form f={form} busy={a.busy} set={a.setForm} onRead={a.readModels} />
            <Primary label="Simpan" disabled={a.busy || !formReady(form)} onPress={() => void submit()} />
          </>
        ) : null}
        {page?.at === 'login' && job ? (
          <>
            {job.status === 'starting' ? <Text style={s.text}>Menyiapkan alamat login…</Text> : null}
            {(job.status === 'waiting' || job.status === 'checking') && job.url ? (
              job.type === 'claude' ? (
                <>
                  <Text style={s.text}>1. Buka halaman login Claude, masuk dengan akun yang ingin dipakai, lalu setujui.</Text>
                  <Primary label="Buka halaman login" onPress={() => void Linking.openURL(job.url!)} />
                  <Btn label={copied ? 'Alamat disalin' : 'Salin alamat'} onPress={() => { void Clipboard.setStringAsync(job.url!); setCopied(true) }} />
                  <Text style={[s.text, { marginTop: 16 }]}>2. Salin kode yang tampil di halaman itu, tempel di bawah.</Text>
                  <Input value={a.code} onChangeText={a.setCode} placeholder="Tempel kode di sini" editable={job.status !== 'checking'} />
                  <Primary label={job.status === 'checking' ? 'Memeriksa…' : 'Kirim kode'} disabled={a.busy || job.status === 'checking' || !a.code.trim()} onPress={() => void a.sendCode()} />
                </>
              ) : (
                <>
                  <Text style={s.text}>Buka halaman ini, pastikan kodenya sama, lalu setujui. Setelah itu kembali ke aplikasi.</Text>
                  <Pressable onPress={() => { void Clipboard.setStringAsync(job.userCode ?? ''); setCopied(true) }} accessibilityLabel="Salin kode">
                    <Text style={s.code}>{job.userCode}</Text>
                    <Text style={[s.help, { textAlign: 'center', marginBottom: 14 }]}>{copied ? 'Kode disalin' : 'Ketuk kode untuk menyalin'}</Text>
                  </Pressable>
                  <Primary label={job.type === 'gpt' ? 'Buka halaman OpenAI' : 'Buka halaman xAI'} onPress={() => void Linking.openURL(job.url!)} />
                  <Text style={[s.help, { textAlign: 'center', marginTop: 10 }]}>Menunggu persetujuan…</Text>
                </>
              )
            ) : null}
            {job.status === 'done' ? <Text style={s.text}>Selesai. {job.label} sudah ada di pilihan Sumber AI.</Text> : null}
            {job.status === 'error' ? (
              <>
                <Text style={[s.text, { color: C.err }]}>{job.error}</Text>
                <Primary label="Coba lagi" disabled={a.busy} onPress={() => void login(job.type, job.account)} />
              </>
            ) : null}
            <Btn label={a.active ? 'Batalkan login' : 'Tutup'} danger={a.active} onPress={() => { a.closeJob(); setPage(null) }} />
          </>
        ) : null}
      </Sheet>
    </View>
  )
}

function Menu({ x, locked, onLogin, onEdit, onRemove }: { x: SourceInfo; locked: boolean; onLogin: (t: LoginType, id: string) => void; onEdit: (f: AccountForm) => void; onRemove: () => void }) {
  const rows: { title: string; sub?: string; danger?: boolean; go: () => void }[] = []
  if (canLogin(x)) rows.push({ title: x.ready ? 'Login ulang' : 'Login', go: () => !locked && onLogin(x.type as LoginType, x.id) })
  if (x.type === 'api') rows.push({ title: 'Ubah', sub: 'Nama, alamat, key, dan model bawaan', go: () => onEdit({ kind: 'api', id: x.id, label: x.label, baseUrl: x.baseUrl ?? '', model: x.model ?? '', key: '' }) })
  if (x.id === 'merapi') rows.push({ title: x.hasKey ? 'Ganti key' : 'Isi key', go: () => onEdit({ kind: 'key', id: x.id, key: '' }) })
  if (!x.builtin && x.type !== 'api') rows.push({ title: 'Ganti nama', go: () => onEdit({ kind: 'rename', id: x.id, label: x.label }) })
  if (canRemove(x)) rows.push({ title: x.id === 'merapi' ? 'Hapus key' : 'Hapus akun', danger: true, go: onRemove })
  return (
    <>
      <Text style={s.text}>{x.hint}</Text>
      <Group>
        {rows.map((r, i) => (
          <Row key={r.title} first={i === 0} last={i === rows.length - 1} title={r.danger ? <Text style={s.danger}>{r.title}</Text> : r.title} subtitle={r.sub} onPress={r.go} />
        ))}
      </Group>
    </>
  )
}

function Form({ f, busy, set, onRead }: { f: AccountForm; busy: boolean; set: (f: AccountForm) => void; onRead: (f: Extract<AccountForm, { kind: 'api' }>) => void }) {
  if (f.kind === 'key') return <Field label="Key"><Input value={f.key} secureTextEntry autoFocus placeholder="Key Merapi" onChangeText={key => set({ ...f, key })} /></Field>
  if (f.kind === 'rename') return <Field label="Nama tampilan"><Input value={f.label} autoFocus onChangeText={label => set({ ...f, label })} /></Field>
  return (
    <>
      <Field label="Nama tampilan"><Input value={f.label} placeholder="Contoh: Kantor" onChangeText={label => set({ ...f, label })} /></Field>
      <Field label="Alamat API"><Input value={f.baseUrl} keyboardType="url" placeholder="https://api.contoh.com" onChangeText={baseUrl => set({ ...f, baseUrl, list: undefined })} /></Field>
      <Field label="Key"><Input value={f.key} secureTextEntry placeholder={f.id ? 'Kosongkan bila tidak diganti' : 'Key atau token API'} onChangeText={key => set({ ...f, key, list: undefined })} /></Field>
      {f.list?.length ? (
        <>
          <SectionLabel>Model bawaan</SectionLabel>
          <Group>
            {f.list.map((m, i, all) => <Row key={m} first={i === 0} last={i === all.length - 1} title={m} selected={m === f.model} onPress={() => set({ ...f, model: m })} />)}
          </Group>
        </>
      ) : f.list ? (
        <Field label="Model (API ini tidak menyediakan daftar, jadi ketik namanya)"><Input value={f.model} onChangeText={model => set({ ...f, model })} /></Field>
      ) : (
        <>
          {f.model ? <Text style={s.help}>Model bawaan: {f.model}</Text> : null}
          <Btn label="Baca daftar model" disabled={busy || !canReadModels(f)} onPress={() => onRead(f)} />
        </>
      )}
      <Text style={[s.help, { marginVertical: 12 }]}>API harus berbicara format Anthropic Messages (endpoint /v1/messages). Model lain dari daftarnya bisa dipilih di kolom ketik.</Text>
    </>
  )
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <View style={{ marginBottom: 12 }}>
    <Text style={s.label}>{label}</Text>
    {children}
  </View>
)
const Input = (p: TextInputProps) => <TextInput placeholderTextColor={C.faint} autoCapitalize="none" autoCorrect={false} style={s.input} {...p} />

function Btn({ label, onPress, disabled, danger }: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable style={[s.btn, danger && { borderColor: C.err }, disabled && s.off]} disabled={disabled} onPress={onPress}>
      <Text style={[s.btnText, danger && { color: C.err }]}>{label}</Text>
    </Pressable>
  )
}
function Primary({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable style={[s.primary, disabled && s.off]} disabled={disabled} onPress={onPress}>
      <Text style={s.primaryText}>{label}</Text>
    </Pressable>
  )
}

const s = StyleSheet.create({
  section: { backgroundColor: C.panel, borderRadius: 12, padding: 14, gap: 8 },
  sectionTitle: { color: C.accent, fontWeight: '700', fontSize: 13, textTransform: 'uppercase' },
  help: { color: C.dim, fontSize: 13, lineHeight: 19 },
  list: { borderRadius: 12, overflow: 'hidden', backgroundColor: C.card },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  line: { borderTopColor: C.border, borderTopWidth: StyleSheet.hairlineWidth },
  name: { color: C.text, fontSize: 15, fontWeight: '600' },
  sub: { color: C.dim, fontSize: 12.5, marginTop: 2 },
  state: { fontSize: 12.5, fontWeight: '600' },
  hidden: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  text: { color: C.dim, fontSize: 15, lineHeight: 21, marginBottom: 14, marginHorizontal: 4 },
  danger: { color: C.err, fontSize: 17 },
  label: { color: C.dim, fontSize: 14, marginBottom: 6, marginLeft: 4 },
  input: { backgroundColor: C.card, color: C.text, fontSize: 16, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  code: { color: C.text, fontFamily: mono, fontSize: 32, letterSpacing: 4, textAlign: 'center', marginTop: 6, marginBottom: 6 },
  btn: { borderColor: C.link, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, alignItems: 'center', marginTop: 4 },
  btnText: { color: C.link, fontWeight: '700', fontSize: 14 },
  primary: { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginTop: 8, marginBottom: 6 },
  primaryText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  off: { opacity: 0.4 },
})
