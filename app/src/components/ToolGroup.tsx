import * as Clipboard from 'expo-clipboard'
import { type ReactNode, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useClient } from '../lib/client'
import type { Tool, ToolResult } from '../lib/group'
import { duration } from '../lib/format'
import { useElapsed } from '../lib/useElapsed'
import { imageRead, kindOf, parseEdit, summarize, toolLabel } from '../lib/tools'
import { C, mono } from '../lib/theme'
import { fenceLines } from '../lib/codeLines'
import { commandLines, outputLines } from '../lib/termColors'
import { LinkedLines, LinkedText, useOpenFile } from './FileViewer'
import Icon from './Icon'
import Sheet from './Sheet'

function DiffCount({ t }: { t: Tool }) {
  if (t.added === undefined && t.removed === undefined) return null
  return (
    <View style={s.diff}>
      <Text style={[s.diffText, { backgroundColor: C.addGreen, color: C.ok }]}>+{t.added ?? 0}</Text>
      <Text style={[s.diffText, { backgroundColor: C.delRed, color: C.err }]}>-{t.removed ?? 0}</Text>
    </View>
  )
}

// kotak kode dengan label (perintah, masukan, keluaran, galat) dan tombol salin, seperti CodeBlock di web
function Box({ label, text, err, children }: { label: string; text: string; err?: boolean; children?: ReactNode }) {
  const c = useClient()
  const [done, setDone] = useState(false)
  return (
    <View style={s.box}>
      <View style={s.boxHead}>
        <Text style={s.boxLabel}>{label}</Text>
        <Pressable
          hitSlop={10}
          accessibilityLabel="Salin"
          onPress={() => {
            void Clipboard.setStringAsync(text)
            c.showToast('Disalin')
            setDone(true)
            setTimeout(() => setDone(false), 1500)
          }}
        >
          <Icon name={done ? 'check' : 'copy'} size={16} color={C.dim} />
        </Pressable>
      </View>
      {children ?? <LinkedText text={text} style={[s.code, err && { color: C.err }]} />}
    </View>
  )
}

// Edit/Write: baris lama merah, baris baru hijau; digeser ke samping untuk baris panjang
function DiffBox({ del, add }: { del: string; add: string }) {
  return (
    <Box label="perubahan" text={add}>
      <ScrollView horizontal nestedScrollEnabled>
        <View>
          {del ? del.split('\n').map((l, i) => <Text key={`d${i}`} style={[s.dl, s.dlDel]}>{`- ${l}`}</Text>) : null}
          {add.split('\n').map((l, i) => <Text key={`a${i}`} style={[s.dl, s.dlAdd]}>{`+ ${l}`}</Text>)}
        </View>
      </ScrollView>
    </Box>
  )
}

// perintah atau masukan, lalu keluarannya; diwarnai dan path-nya bisa diketuk
function StepDetail({ t, r, failed, pending }: { t: Tool; r?: ToolResult; failed: boolean; pending: boolean }) {
  const shell = /^(Bash|PowerShell)$/.test(t.name)
  const text = t.detail ?? t.input
  const edit = parseEdit(t)
  const input = useMemo(() => (shell ? commandLines(text) : fenceLines(text, /^\s*[[{]/.test(text) ? 'json' : undefined)), [shell, text])
  const result = failed ? '' : r?.text ?? ''
  const output = useMemo(() => (result ? outputLines(result, shell ? text : toolLabel(t)) : null), [result, shell, text, t])
  return (
    <>
      {edit ? <DiffBox del={edit.del} add={edit.add} /> : <Box label={shell ? 'perintah' : 'masukan'} text={text}><LinkedLines lines={input} style={s.code} /></Box>}
      {r ? <Box label={failed ? 'galat' : 'keluaran'} text={r.text || '(tanpa keluaran)'} err={failed}>{output ? <LinkedLines lines={output} style={s.code} /> : undefined}</Box> : pending ? <Text style={s.wait}>Menunggu keluaran…</Text> : null}
    </>
  )
}

function Step({ t, r, last, running }: { t: Tool; r?: ToolResult; last: boolean; running: boolean }) {
  const [open, setOpen] = useState(false)
  const k = kindOf(t.name)
  const failed = !!r?.isError
  const pending = !r && running
  const image = failed ? null : imageRead(t)
  const openFile = useOpenFile()
  const live = useElapsed(pending ? Date.parse(t.ts) : undefined)
  const took = r ? duration(Date.parse(r.ts) - Date.parse(t.ts)) : live
  return (
    <View style={s.step}>
      <View style={s.rail}>
        <Icon name={k.icon} size={22} color={failed ? C.err : C.dim} />
        {!last ? <View style={s.railLine} /> : null}
      </View>
      <View style={s.stepBody}>
        <Pressable style={s.stepHead} onPress={() => (image ? openFile(image) : setOpen(!open))}>
          <Text style={[s.verb, failed && { color: C.err }]}>{failed ? 'Gagal' : pending ? k.doing : k.done}</Text>
          <Text style={[s.target, k.file && { fontFamily: mono }]} numberOfLines={open ? undefined : 1}>{toolLabel(t)}</Text>
          <DiffCount t={t} />
          {pending ? <ActivityIndicator size="small" color={C.accent} /> : null}
          {took ? <Text style={s.took}>{took}</Text> : null}
        </Pressable>
        {open ? <StepDetail t={t} r={r} failed={failed} pending={pending} /> : null}
      </View>
    </View>
  )
}

// satu baris ringkasan di percakapan; ketuk untuk membuka linimasa langkah di bottom sheet
export default function ToolGroup({ tools, results, running }: { tools: Tool[]; results: Map<string, ToolResult>; running: boolean }) {
  const [open, setOpen] = useState(false)
  const busy = running && tools.some(t => !results.has(t.id))
  const title = summarize(tools)
  return (
    <>
      <Pressable style={s.row} onPress={() => setOpen(true)}>
        {busy ? <ActivityIndicator size="small" color={C.accent} /> : null}
        <Text style={s.rowText} numberOfLines={1}>{title}</Text>
        <Icon name="chevronRight" size={18} color={C.faint} />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={title}>
        {tools.map((t, i) => <Step key={t.id} t={t} r={results.get(t.id)} last={i === tools.length - 1} running={running} />)}
      </Sheet>
    </>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  rowText: { color: C.dim, fontSize: 15, flexShrink: 1 },
  step: { flexDirection: 'row', gap: 12 },
  rail: { alignItems: 'center', width: 26, paddingTop: 2 },
  railLine: { width: 1.5, flex: 1, backgroundColor: C.border, marginVertical: 6, minHeight: 18 },
  stepBody: { flex: 1, paddingBottom: 18 },
  stepHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  verb: { color: C.text, fontSize: 16 },
  target: { color: C.dim, fontSize: 15, flexShrink: 1 },
  took: { color: C.faint, fontSize: 13, marginLeft: 'auto', fontVariant: ['tabular-nums'] },
  diff: { flexDirection: 'row', borderRadius: 6, overflow: 'hidden' },
  diffText: { fontSize: 13, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2 },
  box: { marginTop: 8, backgroundColor: C.code, borderRadius: 8, overflow: 'hidden' },
  boxHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingTop: 7 },
  boxLabel: { color: C.faint, fontSize: 11.5 },
  code: { color: C.dim, fontFamily: mono, fontSize: 12, padding: 10, paddingTop: 6 },
  dl: { fontFamily: mono, fontSize: 12, paddingHorizontal: 10, lineHeight: 18 },
  dlDel: { color: '#ffa198', backgroundColor: C.delRed },
  dlAdd: { color: '#aff5b4', backgroundColor: C.addGreen },
  wait: { color: C.dim, fontSize: 13, marginTop: 8 },
})
