import { useEffect, useState } from 'react'
import { Text } from 'react-native'
import type { EffortLevel, ModelOption, SourceId } from '../../../shared/protocol'
import { useClient } from '../lib/client'
import { EFFORTS, currentModel, effortLabel, isMainModel, modelLabel, needsCredit, noModelsText } from '../lib/models'
import { C } from '../lib/theme'
import Icon from './Icon'
import Sheet, { Group, Row, SectionLabel } from './Sheet'

export { effortLabel, modelLabel }

export default function ModelSheet({ visible, onClose, source, models: list, model, effort, onModel, onEffort }: {
  visible: boolean
  onClose: () => void
  source?: SourceId
  models: ModelOption[]
  model?: string
  effort?: EffortLevel
  onModel: (v: string) => void
  onEffort: (v: EffortLevel | 'default') => void
}) {
  const [page, setPage] = useState<'models' | 'effort'>('models')
  const c = useClient()
  // membuka pemilih model meminta server membaca ulang daftar yang sudah basi
  useEffect(() => {
    if (visible) c.requestModels()
  }, [c, visible])
  const main = list.filter(isMainModel)
  const versions = list.filter(m => !isMainModel(m))
  const current = currentModel(model, list)
  const chosen = list.find(m => m.value === current)
  const levels = chosen?.efforts?.length ? EFFORTS.filter(e => chosen.efforts!.includes(e.value)) : EFFORTS
  const close = () => {
    setPage('models')
    onClose()
  }

  if (page === 'effort') {
    return (
      <Sheet visible={visible} onClose={close} onBack={() => setPage('models')} title="Upaya">
        <Group>
          <Row title="Default" subtitle="Ikut pengaturan Claude Code" selected={!effort} first
            onPress={() => { onEffort('default'); setPage('models') }} />
          {levels.map((e, i) => (
            <Row key={e.value} title={e.label} subtitle={e.hint} selected={effort === e.value} last={i === levels.length - 1}
              onPress={() => { onEffort(e.value); setPage('models') }} />
          ))}
        </Group>
      </Sheet>
    )
  }

  const rows = (items: ModelOption[]) =>
    items.map((m, i) => (
      <Row
        key={m.value}
        title={m.displayName}
        subtitle={m.description || undefined}
        badge={needsCredit(m) ? 'Memerlukan kredit penggunaan' : undefined}
        selected={current === m.value}
        first={i === 0}
        last={i === items.length - 1}
        onPress={() => { onModel(m.value); close() }}
      />
    ))

  return (
    <Sheet visible={visible} onClose={close} title="Pilih model">
      {main.length ? <Group>{rows(main)}</Group> : <Text style={{ color: C.dim, fontSize: 14, padding: 12 }}>{noModelsText(source && c.modelStatus[source]?.error)}</Text>}
      {chosen?.supportsEffort !== false ? (
        <Group>
          <Row
            first last title="Upaya" onPress={() => setPage('effort')}
            right={<Text style={{ color: C.dim, fontSize: 17 }}>{effortLabel(effort) ?? 'Default'}  <Icon name="chevronRight" size={18} color={C.dim} /></Text>}
          />
        </Group>
      ) : null}
      {versions.length ? (
        <>
          <SectionLabel>Versi lain</SectionLabel>
          <Group>{rows(versions)}</Group>
        </>
      ) : null}
    </Sheet>
  )
}
