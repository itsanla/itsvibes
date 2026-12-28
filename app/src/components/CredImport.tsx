import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { C, mono } from '../lib/theme'
import { IMPORT_EXAMPLE, useCredImport } from '../lib/useCredImport'
import Icon from './Icon'
import Sheet from './Sheet'

// Lembar "Impor JSON" di tab Cred HP, pasangan web/CredImport: pilih berkas, periksa pratinjaunya, lalu simpan jadi satu folder.
export default function CredImport({ visible, folders, onClose, onDone }: { visible: boolean; folders: string[]; onClose: () => void; onDone: (folder: string) => void }) {
  const imp = useCredImport()
  const [copied, setCopied] = useState(false)
  const close = () => {
    imp.reset()
    setCopied(false)
    onClose()
  }
  const pick = async () => {
    const DocumentPicker = await import('expo-document-picker')
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true })
    if (res.canceled) return
    const f = res.assets[0]
    void imp.load(f.name, f.size, async () => (await fetch(f.uri)).text())
  }
  const submit = async () => {
    const folder = await imp.submit(folders)
    if (folder) onDone(folder)
  }
  const exists = folders.some(f => f.toLowerCase() === imp.type.trim().toLowerCase())
  return (
    <Sheet visible={visible} onClose={close} title="Impor JSON">
      <Pressable style={s.drop} disabled={imp.busy} onPress={() => void pick()}>
        {imp.busy ? <ActivityIndicator size="small" color={C.accent} /> : <Icon name={imp.file ? 'file' : 'upload'} size={20} color={C.dim} />}
        <Text style={s.dropText} numberOfLines={1}>{imp.file || 'Pilih berkas .json'}</Text>
      </Pressable>
      {imp.error ? <Text style={s.err}>{imp.error}</Text> : null}
      {imp.preview ? (
        <>
          <Text style={s.label}>Nama folder</Text>
          <TextInput style={s.input} value={imp.type} onChangeText={imp.setType} maxLength={24} autoCorrect={false} placeholder="Nama folder" placeholderTextColor={C.faint} />
          {exists ? <Text style={s.hint}>Folder ini sudah ada, jadi grupnya ditambahkan ke sana.</Text> : null}
          <Text style={s.label}>{imp.preview.groups.length} grup akan dibuat</Text>
          <View style={s.list}>
            {imp.preview.groups.map((g, i) => (
              <View key={g.name} style={[s.item, i > 0 && s.line]}>
                <Text style={s.name}>{g.name}</Text>
                <Text style={s.keys}>{g.fields.map(f => `${f.key}${f.empty ? ' (kosong)' : ''}`).join(', ')}</Text>
              </View>
            ))}
          </View>
          <Pressable style={[s.btn, !imp.ready && s.off]} disabled={!imp.ready} onPress={() => void submit()}>
            <Text style={s.btnText}>Impor {imp.preview.groups.length} grup</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={s.hint}>Satu berkas menjadi satu folder dengan nama berkasnya. Isinya nama grup, lalu kunci dan nilainya:</Text>
          <Text selectable style={s.code}>{IMPORT_EXAMPLE}</Text>
          <Pressable style={s.copy} onPress={() => { void Clipboard.setStringAsync(IMPORT_EXAMPLE); setCopied(true) }}>
            <Icon name={copied ? 'check' : 'copy'} size={16} color={C.text} />
            <Text style={s.copyText}>{copied ? 'Contoh disalin' : 'Salin contoh'}</Text>
          </Pressable>
        </>
      )}
    </Sheet>
  )
}

const s = StyleSheet.create({
  drop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 56, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: C.faint, paddingHorizontal: 14, marginBottom: 12 },
  dropText: { color: C.text, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  err: { color: C.err, fontSize: 14, lineHeight: 20, marginBottom: 12, marginHorizontal: 4 },
  hint: { color: C.dim, fontSize: 14, lineHeight: 20, marginBottom: 10, marginHorizontal: 4 },
  label: { color: C.dim, fontSize: 14, marginBottom: 6, marginLeft: 4 },
  input: { backgroundColor: C.card, color: C.text, fontSize: 16, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12 },
  code: { color: C.dim, fontFamily: mono, fontSize: 12.5, lineHeight: 19, backgroundColor: C.code, borderRadius: 12, padding: 12 },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: C.panel2, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, marginTop: 10 },
  copyText: { color: C.text, fontSize: 14, fontWeight: '600' },
  list: { borderRadius: 14, overflow: 'hidden', backgroundColor: C.card, marginBottom: 14 },
  item: { paddingHorizontal: 14, paddingVertical: 10 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  name: { color: C.text, fontSize: 15, fontWeight: '600' },
  keys: { color: C.dim, fontFamily: mono, fontSize: 12, marginTop: 3 },
  btn: { backgroundColor: C.accent, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  btnText: { color: C.bg, fontWeight: '800', fontSize: 15 },
  off: { opacity: 0.4 },
})
