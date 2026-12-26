import { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { EffortLevel } from '../../../shared/protocol'
import { useWide } from '../lib/layout'
import { C } from '../lib/theme'
import type { Attachment } from '../lib/images'
import { AttachButton, AttachPreview } from './Attachments'
import Icon from './Icon'
import { effortLabel } from './ModelSheet'
import Sheet, { Group, Row } from './Sheet'
import { useHeldSend } from '../lib/heldSend'
import { loadPrompts } from '../lib/promptHistory'

// Kolom ketik ala aplikasi Claude: kartu bulat berisi input teks, lalu baris tombol
// (lampirkan, chip model+upaya yang membuka ModelSheet, riwayat prompt, kirim/hentikan).
export default function Composer({
  value, onChangeText, onSend, onStop, sending, error, onDismissError, busy, canSend, placeholder, autoFocus,
  modelText, effort, onOpenModel,
  attachItems, onRemoveAttach, onAttach, attachBusy,
}: {
  value: string
  onChangeText: (t: string) => void
  onSend: () => void
  onStop?: () => void
  sending?: boolean // menunggu server mengonfirmasi menerima pesan
  error?: string | null
  onDismissError?: () => void
  busy: boolean
  canSend: boolean
  placeholder: string
  autoFocus?: boolean
  modelText: string
  effort?: EffortLevel
  onOpenModel: () => void
  attachItems: Attachment[]
  onRemoveAttach: (uri: string) => void
  onAttach: () => void
  attachBusy: boolean
}) {
  const showStop = busy && !!onStop
  const held = useHeldSend({ attachBusy, canSend, busy, onSend })
  const wide = useWide()
  const [history, setHistory] = useState<string[] | null>(null)
  const [draft, setDraft] = useState('') // tulisan yang digantikan prompt dari riwayat, supaya bisa dikembalikan
  const recall = (t: string) => {
    setDraft(value && !history?.includes(value) ? value : '')
    onChangeText(t)
    setHistory(null)
  }
  // browser desktop: Enter mengirim, Shift+Enter baris baru (seperti kebanyakan aplikasi chat)
  const onKeyPress = wide
    ? (e: { nativeEvent: { key: string; shiftKey?: boolean; isComposing?: boolean }; preventDefault: () => void }) => {
        if (e.nativeEvent.key === 'Enter' && !e.nativeEvent.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault()
          held.trySend()
        }
      }
    : undefined
  return (
    <View style={s.card}>
      <AttachPreview items={attachItems} onRemove={onRemoveAttach} />
      {error ? (
        <View style={s.error} accessibilityRole="alert">
          <Text style={s.errorText}>{error}</Text>
          <Pressable hitSlop={10} onPress={onDismissError} accessibilityLabel="Tutup pesan"><Icon name="close" size={16} color={C.err} /></Pressable>
        </View>
      ) : null}
      <TextInput
        style={s.input}
        placeholder={placeholder}
        placeholderTextColor={C.faint}
        value={value}
        // bukan editable={false}: itu menutup keyboard; ketikan selama pengiriman diabaikan supaya tidak ikut terhapus
        onChangeText={t => !sending && onChangeText(t)}
        multiline
        autoFocus={autoFocus}
        onKeyPress={onKeyPress as never}
      />
      <View style={s.row}>
        <AttachButton onPress={onAttach} busy={attachBusy} />
        <Pressable style={s.chip} onPress={onOpenModel} hitSlop={4}>
          <Text style={s.chipText} numberOfLines={1}>
            {modelText}{effort ? `  ${effortLabel(effort)}` : ''}
          </Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable style={s.history} hitSlop={6} onPress={() => setHistory(loadPrompts().reverse())} accessibilityLabel="Riwayat prompt">
          <Icon name="history" size={20} color={C.dim} />
        </Pressable>
        {showStop ? (
          <Pressable style={[s.send, s.stop]} onPress={() => onStop?.()}>
            <Icon name="stop" size={14} color={C.bg} />
          </Pressable>
        ) : (
          <Pressable style={[s.send, !canSend && !attachBusy && !sending && s.sendOff]} disabled={!canSend && !attachBusy} onPress={held.trySend}>
            {held.waiting || sending ? <ActivityIndicator size="small" color={C.bg} /> : <Icon name="send" size={19} color={C.bg} />}
          </Pressable>
        )}
      </View>
      <Sheet visible={!!history} onClose={() => setHistory(null)} title="Riwayat prompt">
        {draft ? (
          <Group><Row first last title="Kembalikan tulisan tadi" subtitle={draft.slice(0, 120)} onPress={() => { onChangeText(draft); setDraft(''); setHistory(null) }} /></Group>
        ) : null}
        {history?.length ? (
          <Group>
            {history.slice(0, 50).map((t, i, all) => <Row key={i} first={i === 0} last={i === all.length - 1} title={<Text style={s.prompt} numberOfLines={3}>{t}</Text>} onPress={() => recall(t)} />)}
          </Group>
        ) : <Text style={s.empty}>Belum ada prompt yang terkirim dari HP ini.</Text>}
      </Sheet>
    </View>
  )
}

const s = StyleSheet.create({
  card: { backgroundColor: C.panel2, borderRadius: 26, marginHorizontal: 10, paddingTop: 10, paddingBottom: 8, paddingHorizontal: 6 },
  input: { color: C.text, fontSize: 16, lineHeight: 21, maxHeight: 150, paddingHorizontal: 10, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  chip: { backgroundColor: C.card, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, maxWidth: 190 },
  chipText: { color: C.text, fontSize: 14, fontWeight: '600' },
  history: { width: 32, height: 34, alignItems: 'center', justifyContent: 'center' },
  error: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: C.delRed, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, marginHorizontal: 4, marginBottom: 8 },
  errorText: { flex: 1, color: C.err, fontSize: 13.5, lineHeight: 19 },
  prompt: { flexShrink: 1, color: C.text, fontSize: 15, lineHeight: 21 },
  empty: { color: C.dim, fontSize: 15, marginHorizontal: 6, marginBottom: 12 },
  send: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.35 },
  stop: { backgroundColor: C.err },
})
