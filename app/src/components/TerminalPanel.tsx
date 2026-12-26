import { router, useGlobalSearchParams, usePathname } from 'expo-router'
import { useEffect, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { TermSession } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { drawer } from '../lib/drawer'
import { shortPath } from '../lib/format'
import { C } from '../lib/theme'
import Icon from './Icon'
import Sheet, { Group, Row } from './Sheet'

// Tab Terminal di drawer HP (pasangan web/TerminalPanel): daftar sesi terminal bersama web. Tiap sesi = satu shell di Bima yang
// mengingat folder terakhirnya; sesi baru dimulai di ~. Ketuk membuka layar /terminal, tahan untuk ganti nama atau hapus.

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
export const termUrl = (id: string) => `/terminal?id=${encodeURIComponent(id)}` as const

export function openTerm(id: string) {
  drawer.close()
  router.replace(termUrl(id))
}

export default function TerminalPanel() {
  const c = useClient()
  const onTerm = usePathname() === '/terminal'
  const param = useGlobalSearchParams<{ id?: string }>().id
  const active = onTerm ? param : undefined
  const [menu, setMenu] = useState<TermSession | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [draft, setDraft] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    void c.loadTerms()
  }, [c])

  const create = async () => {
    try {
      const t = await c.newTerm()
      if (t) openTerm(t.id)
    } catch (e) {
      c.showToast(errText(e))
    }
  }
  const close = () => {
    setMenu(null)
    setRenaming(false)
    setConfirm(false)
  }
  const rename = async () => {
    const name = draft.trim()
    if (menu && name && name !== menu.name) await c.renameTerm(menu.id, name).catch(e => c.showToast(errText(e)))
    close()
  }
  const remove = async () => {
    if (!menu) return
    const id = menu.id
    close()
    try {
      const rest = await c.deleteTerm(id)
      if (id === active) router.replace(rest[0] ? termUrl(rest[0].id) : '/terminal')
    } catch (e) {
      c.showToast(errText(e))
    }
  }

  const needle = q.trim().toLowerCase()
  const list = (c.terms ?? []).filter(t => !needle || t.name.toLowerCase().includes(needle) || t.cwd.toLowerCase().includes(needle))

  return (
    <View style={{ flex: 1 }}>
      <Pressable style={s.newBtn} onPress={() => void create()}>
        <Icon name="plus" size={18} color={C.bg} />
        <Text style={s.newText}>Terminal baru</Text>
        <Text style={s.newSub}>di ~</Text>
      </Pressable>
      {c.termsErr ? <Text style={s.note}>{c.termsErr}</Text> : !c.terminalEnabled && c.terms ? (
        <Pressable onPress={() => { drawer.close(); router.push('/settings') }}>
          <Text style={s.note}>Terminal dimatikan di server. Nyalakan di Pengaturan.</Text>
        </Pressable>
      ) : null}
      {c.terms === null && !c.termsErr ? <Text style={s.note}>Memuat…</Text> : null}
      <View style={s.search}>
        <Icon name="search" size={16} color={C.dim} />
        <TextInput style={s.searchInput} value={q} onChangeText={setQ} placeholder="Cari terminal atau folder" placeholderTextColor={C.faint} autoCapitalize="none" autoCorrect={false} />
        {q ? <Pressable hitSlop={8} onPress={() => setQ('')} accessibilityLabel="Bersihkan pencarian"><Icon name="close" size={15} color={C.dim} /></Pressable> : null}
      </View>
      <FlatList
        data={list}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={needle && c.terms ? <Text style={s.note}>Tidak ada terminal yang cocok.</Text> : undefined}
        keyExtractor={t => t.id}
        renderItem={({ item: t }) => (
          <Pressable
            style={({ pressed }) => [s.row, (pressed || t.id === active) && s.on]}
            onPress={() => openTerm(t.id)}
            onLongPress={() => { setDraft(t.name); setMenu(t) }}
          >
            <Icon name="terminal" size={20} color={t.id === active ? C.accent : C.dim} />
            <View style={{ flex: 1 }}>
              <Text style={s.name} numberOfLines={1}>{t.name}</Text>
              <Text style={s.sub} numberOfLines={1}>{shortPath(t.cwd)}</Text>
            </View>
            {t.live ? <View style={s.live} /> : null}
            <Pressable hitSlop={10} onPress={() => { setDraft(t.name); setMenu(t) }}>
              <Icon name="dots" size={18} color={C.dim} />
            </Pressable>
          </Pressable>
        )}
      />
      <Sheet visible={!!menu} onClose={close} title={renaming ? 'Ganti nama' : confirm ? 'Hapus terminal?' : menu?.name} onBack={renaming || confirm ? () => { setRenaming(false); setConfirm(false) } : undefined}>
        {renaming ? (
          <>
            <TextInput style={s.input} value={draft} onChangeText={setDraft} autoFocus selectTextOnFocus onSubmitEditing={() => void rename()} placeholderTextColor={C.faint} />
            <Pressable style={s.btn} onPress={() => void rename()}><Text style={s.btnText}>Simpan</Text></Pressable>
          </>
        ) : confirm ? (
          <>
            <Text style={s.warn}>Shell {menu?.name} dihentikan dan dihapus dari daftar. Proses yang masih berjalan di dalamnya ikut berhenti.</Text>
            <Pressable style={[s.btn, { backgroundColor: C.err }]} onPress={() => void remove()}><Text style={s.btnText}>Hapus</Text></Pressable>
          </>
        ) : (
          <Group>
            <Row first title="Buka" subtitle={menu ? shortPath(menu.cwd) : ''} onPress={() => { const t = menu; close(); if (t) openTerm(t.id) }} />
            <Row title="Ganti nama" onPress={() => setRenaming(true)} />
            <Row last title="Hapus" onPress={() => setConfirm(true)} />
          </Group>
        )}
      </Sheet>
    </View>
  )
}

const s = StyleSheet.create({
  newBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginHorizontal: 12, marginBottom: 10, backgroundColor: C.accent, borderRadius: 12, paddingVertical: 11 },
  newText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  newSub: { color: C.bg, opacity: 0.7, fontSize: 13 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginBottom: 6, backgroundColor: C.bg, borderRadius: 10, paddingHorizontal: 10 },
  searchInput: { flex: 1, color: C.text, fontSize: 14, paddingVertical: 8 },
  note: { color: C.dim, fontSize: 13, paddingHorizontal: 16, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 8, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 10 },
  on: { backgroundColor: C.panel2 },
  name: { color: C.text, fontSize: 15 },
  sub: { color: C.faint, fontSize: 12, marginTop: 2 },
  live: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.ok },
  input: { backgroundColor: C.card, color: C.text, fontSize: 16, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12 },
  btn: { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  btnText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  warn: { color: C.dim, fontSize: 15, lineHeight: 21, marginBottom: 14, marginHorizontal: 4 },
})
