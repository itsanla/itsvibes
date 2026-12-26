import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { BackHandler, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { EffortLevel } from '../../../shared/protocol'
import { AttachSheet, useAttachments } from '../components/Attachments'
import { useDraftText } from '../lib/drafts'
import { drawer } from '../lib/drawer'
import Composer from '../components/Composer'
import ModelSheet, { modelLabel } from '../components/ModelSheet'
import { modelsFor } from '../lib/models'
import { recordPrompt } from '../lib/promptHistory'
import { useSendGuard } from '../lib/useSendGuard'
import { useClient } from '../lib/client'
import { COLUMN, useWide } from '../lib/layout'
import { C } from '../lib/theme'
import { liveLine, shortPath } from '../lib/format'
import Icon from '../components/Icon'
import Sheet, { Group, Row } from '../components/Sheet'
import UsageSheet from '../components/UsageSheet'

// Sesi baru dibuat di home Bima (~) kecuali folder kerja dipilih; daftar folder datang dari server
export default function NewSession() {
  const c = useClient()
  const insets = useSafeAreaInsets()
  const wide = useWide()
  const att = useAttachments('new')
  const [text, setText] = useDraftText('new')
  const [model, setModel] = useState<string>()
  const [effort, setEffort] = useState<EffortLevel>()
  const [modelOpen, setModelOpen] = useState(false)
  const [usageOpen, setUsageOpen] = useState(false)
  // ?cwd=: "Buka sesi di sini" dari mode Folder di sidebar
  const params = useLocalSearchParams<{ cwd?: string }>()
  const [cwd, setCwd] = useState<string | undefined>(params.cwd || undefined)
  // layar ini bisa sudah terbuka saat "Buka sesi di sini" dipilih lagi untuk folder lain
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (params.cwd) setCwd(params.cwd)
  }, [params.cwd])
  const [dirs, setDirs] = useState<string[]>([])
  const [pickDir, setPickDir] = useState(false)
  const [q, setQ] = useState('')

  useEffect(() => {
    c.requestModels()
  }, [c])
  // tiap sumber punya daftar model sendiri: ganti sumber kembali ke model bawaannya
  const source = c.settings?.source
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setModel(undefined), [source])
  // back Android membuka sidebar, tidak keluar aplikasi (sama seperti di percakapan)
  useFocusEffect(
    useCallback(() => {
      if (wide) return
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        drawer.open()
        return true
      })
      return () => sub.remove()
    }, [wide]),
  )

  const guard = useSendGuard()
  const canStart = (!!text.trim() || att.items.length > 0) && !guard.sending
  const start = () => {
    if (!canStart) return
    const t = text.trim()
    void guard.run(`${t}|${att.items.map(a => a.uri).join()}|${model}|${effort}|${cwd}`, async ref => {
      const id = await c.send(t, { images: att.items, model, effort, cwd, ref })
      recordPrompt(t)
      setText('')
      att.clear()
      router.replace(`/session/${id}`)
    })
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: C.bg }}>
      {wide ? null : (
        <Stack.Screen
          options={{
            headerLeft: () => (
              <Pressable onPress={() => drawer.open()} hitSlop={12} style={{ marginRight: 16 }}>
                <Icon name="menu" size={24} />
              </Pressable>
            ),
          }}
        />
      )}
      <View style={s.body}>
        <View style={s.top}>
          <Pressable style={s.where} onPress={() => { setQ(''); setPickDir(true); c.cwds().then(setDirs, () => undefined) }}>
            <Icon name="folder" size={16} color={C.dim} />
            <Text style={s.whereText} numberOfLines={1}>Folder kerja: {cwd ? shortPath(cwd) : '~ (home Bima)'}</Text>
          </Pressable>
          {/* sumber AI, autocompact, dan kuota paket, sama dengan chip Penggunaan di web */}
          <Pressable style={s.usage} onPress={() => { c.requestUsage(); setUsageOpen(true) }} hitSlop={6}>
            <Text style={s.usageText} numberOfLines={1}>{liveLine(c.planOf()) || 'Penggunaan'}</Text>
          </Pressable>
        </View>
      </View>
      <View style={[{ paddingBottom: insets.bottom + 10, paddingTop: 6 }, wide && COLUMN]}>
        <Composer
          value={text}
          onChangeText={setText}
          onSend={start}
          sending={guard.sending}
          error={guard.error}
          onDismissError={guard.clearError}
          busy={false}
          canSend={canStart}
          placeholder="Pesan pertama untuk Claude"
          autoFocus
          modelText={modelLabel(model, modelsFor(c.models, c.settings?.source))}
          effort={effort}
          onOpenModel={() => { c.requestModels(); setModelOpen(true) }}
          attachItems={att.items}
          onRemoveAttach={att.remove}
          onAttach={att.ask}
          attachBusy={att.busy}
        />
      </View>

      <Sheet visible={pickDir} onClose={() => setPickDir(false)} title="Folder kerja">
        <TextInput style={s.search} placeholder="Cari folder" placeholderTextColor={C.faint} value={q} onChangeText={setQ} autoCapitalize="none" autoCorrect={false} />
        <Group>
          <Row first last={!dirs.length} title="~ (home Bima)" subtitle="bawaan" selected={!cwd} onPress={() => { setCwd(undefined); setPickDir(false) }} />
          {dirs.filter(d => !q || d.toLowerCase().includes(q.toLowerCase())).slice(0, 80).map((d, i, a) => (
            <Row key={d} last={i === a.length - 1} title={shortPath(d)} selected={cwd === d} onPress={() => { setCwd(d); setPickDir(false) }} />
          ))}
        </Group>
      </Sheet>

      <UsageSheet
        visible={usageOpen}
        onClose={() => setUsageOpen(false)}
        usage={c.usage.get('')}
        loading={c.usageLoading}
        running={false}
        onRefresh={() => c.requestUsage()}
      />
      <AttachSheet visible={att.picker} onClose={att.closePicker} onPick={att.pick} onPhotos={att.addPhotos} remaining={att.remaining} />

      <ModelSheet
        visible={modelOpen}
        onClose={() => setModelOpen(false)}
        source={c.settings?.source}
        models={modelsFor(c.models, c.settings?.source)}
        model={model}
        effort={effort}
        onModel={setModel}
        onEffort={v => setEffort(v === 'default' ? undefined : v)}
      />
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  body: { flex: 1, padding: 16 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  where: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  usage: { backgroundColor: C.card, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, maxWidth: '50%' },
  usageText: { color: C.dim, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  whereText: { color: C.dim, fontSize: 14, flexShrink: 1 },
  search: { backgroundColor: C.card, color: C.text, borderRadius: 10, marginHorizontal: 16, marginBottom: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15 },
})
