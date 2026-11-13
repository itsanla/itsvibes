import { Stack, router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { EffortLevel } from '../../../shared/protocol'
import { AttachSheet, useAttachments } from '../components/Attachments'
import { useDraftText } from '../lib/drafts'
import { drawer } from '../lib/drawer'
import Composer from '../components/Composer'
import ModelSheet, { modelLabel } from '../components/ModelSheet'
import { modelsFor } from '../lib/models'
import { useClient } from '../lib/client'
import { COLUMN, useWide } from '../lib/layout'
import { C } from '../lib/theme'
import { shortPath } from '../lib/format'
import Icon from '../components/Icon'
import Sheet, { Group, Row } from '../components/Sheet'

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
  const [busy, setBusy] = useState(false)
  const [cwd, setCwd] = useState<string>()
  const [dirs, setDirs] = useState<string[]>([])
  const [pickDir, setPickDir] = useState(false)
  const [q, setQ] = useState('')

  useEffect(() => {
    c.requestModels()
  }, [c])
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

  const canStart = (!!text.trim() || att.items.length > 0) && !busy
  const start = async () => {
    setBusy(true)
    try {
      const id = await c.send(text.trim(), { images: att.items, model, effort, cwd })
      setText('')
      att.clear()
      router.replace(`/session/${id}`)
    } catch (e) {
      c.showToast(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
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
        <Pressable style={s.where} onPress={() => { setQ(''); setPickDir(true); c.cwds().then(setDirs, () => undefined) }}>
          <Icon name="folder" size={16} color={C.dim} />
          <Text style={s.whereText}>Folder kerja: {cwd ? shortPath(cwd) : '~ (home Bima)'}</Text>
        </Pressable>
      </View>
      <View style={[{ paddingBottom: insets.bottom + 10, paddingTop: 6 }, wide && COLUMN]}>
        <Composer
          value={text}
          onChangeText={setText}
          onSend={start}
          busy={false}
          canSend={canStart}
          placeholder="Pesan pertama untuk Claude"
          autoFocus
          modelText={modelLabel(model, c.models)}
          effort={effort}
          onOpenModel={() => { c.requestModels(); setModelOpen(true) }}
          attachItems={att.items}
          onRemoveAttach={att.remove}
          onAttach={att.ask}
          attachBusy={att.busy}
        />
        {busy ? <ActivityIndicator style={{ marginTop: 10 }} color={C.accent} /> : null}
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

      <AttachSheet visible={att.picker} onClose={att.closePicker} onPick={att.pick} />

      <ModelSheet
        visible={modelOpen}
        onClose={() => setModelOpen(false)}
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
  where: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingVertical: 6 },
  whereText: { color: C.dim, fontSize: 14 },
  search: { backgroundColor: C.card, color: C.text, borderRadius: 10, marginHorizontal: 16, marginBottom: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15 },
})
