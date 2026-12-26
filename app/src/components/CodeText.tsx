import { Fragment } from 'react'
import { Text, type TextStyle } from 'react-native'
import type { Line } from '../lib/codeLines'
import { C } from '../lib/theme'

// Warna potongan kode hasil lowlight (kelas hljs-*) untuk Text di HP, palet sama dengan CSS web (styles.ts, tema gelap GitHub).
// Urutan aturan mengikuti CSS: aturan yang lebih bawah menang bila satu potongan punya beberapa kelas.

const RULES: [string[], TextStyle][] = [
  [['keyword', 'selector-tag', 'literal', 'section', 'link'], { color: '#ff7b72' }],
  [['string', 'regexp', 'addition'], { color: '#a5d6ff' }],
  [['built_in', 'type', 'number', 'attr', 'attribute'], { color: '#79c0ff' }],
  [['title', 'name', 'selector-id', 'selector-class'], { color: '#d2a8ff' }],
  [['comment', 'quote', 'meta'], { color: '#8b949e', fontStyle: 'italic' }],
  [['variable', 'template-variable', 'params', 'symbol', 'bullet'], { color: '#ffa657' }],
  [['deletion'], { color: '#ffa198', backgroundColor: '#490202' }],
  [['addition'], { backgroundColor: '#04260f' }],
  [['path'], { color: '#7ee787' }],
  [['lnum'], { color: C.faint }],
  [['bad'], { color: C.err }],
  [['good'], { color: C.ok }],
  [['emphasis'], { fontStyle: 'italic' }],
  [['strong'], { fontWeight: '700' }],
]

const cache = new Map<string, TextStyle | undefined>()

export function tokStyle(cls?: string): TextStyle | undefined {
  if (!cls) return undefined
  if (cache.has(cls)) return cache.get(cls)
  const k = new Set(cls.split(' '))
  let st: TextStyle | undefined
  for (const [names, style] of RULES) if (names.some(n => k.has(`hljs-${n}`))) st = { ...st, ...style }
  // .hljs-title.class_ lebih spesifik daripada .hljs-title
  if (k.has('hljs-title') && k.has('class_')) st = { ...st, color: '#a5d6ff' }
  cache.set(cls, st)
  return st
}

// isi satu baris (tanpa nomor baris)
export function LineText({ line }: { line: Line }) {
  return <>{line.map((t, j) => (t.cls ? <Text key={j} style={tokStyle(t.cls)}>{t.text}</Text> : t.text))}</>
}

// blok kode utuh dalam satu Text, untuk blok kode di chat
export function CodeLinesText({ lines, style }: { lines: Line[]; style?: TextStyle }) {
  return (
    <Text style={style}>
      {lines.map((l, i) => <Fragment key={i}>{i ? '\n' : ''}<LineText line={l} /></Fragment>)}
    </Text>
  )
}
