import { memo, type ReactNode, useMemo } from 'react'
import { Dimensions, type ImageStyle, Pressable, ScrollView, Text, type TextStyle, View, type ViewStyle } from 'react-native'
import { Renderer, useMarkdown } from 'react-native-marked'
import { type Line, fenceLines } from '../lib/codeLines'
import { linkifyMarkdown } from '../lib/filepaths'
import { splitMatch } from '../lib/search'
import { C } from '../lib/theme'
import { CodeLinesText } from './CodeText'
import { InlineImage, useOpenFile } from './FileViewer'

const MARK: TextStyle = { backgroundColor: '#e8a058', color: '#1a1a1a' }
const THEME = { colors: { text: C.text, link: C.link, code: C.code, border: C.border } }
const STYLES = {
  text: { fontSize: 15, lineHeight: 22 },
  paragraph: { paddingVertical: 2, backgroundColor: 'transparent' },
  codespan: { fontSize: 13, backgroundColor: C.code },
  code: { backgroundColor: C.code, borderRadius: 8, padding: 10 },
  table: { borderColor: C.border },
}

// hasil pewarnaan blok kode disimpan sebentar: teks yang sedang streaming di-parse ulang di setiap potongan
const colored = new Map<string, Line[]>()
function colorize(text: string, lang?: string): Line[] {
  const key = `${lang ?? ''}\n${text}`
  let lines = colored.get(key)
  if (!lines) {
    lines = fenceLines(text, lang)
    colored.set(key, lines)
    if (colored.size > 60) colored.delete(colored.keys().next().value!)
  }
  return lines
}

export type Press = { onPress?: () => void; onLongPress?: (text?: string) => void }

// tautan ivfile: (path gambar/PDF) membuka pratinjau; tautan lain tetap lewat perilaku bawaan.
// Teks tidak `selectable`: TextView Android yang bisa dipilih menahan sentuhan dan menggeser layar. Menyalin lewat lembar salin di ChatRow.
class FileRenderer extends Renderer {
  private open: (path: string) => void
  private mark: string
  private press: Press
  private n = 0
  constructor(open: (path: string) => void, mark = '', press: Press = {}) {
    super({ selectable: false })
    this.open = open
    this.mark = mark
    this.press = press
  }
  // key bawaan terus bertambah tiap parse, jadi teks yang sedang streaming dipasang ulang seluruhnya di setiap potongan.
  // Dengan penghitung yang diulang per parse, key elemen yang sama tetap sama.
  reset() {
    this.n = 0
  }
  getKey(): string {
    return `k${this.n++}`
  }
  // kata hasil pencarian lanjutan disorot; teks lain lewat perilaku bawaan
  private marked(text: string, styles?: TextStyle): ReactNode {
    const parts = splitMatch(text, this.mark)
    return <Text key={this.getKey()} style={styles}>{parts.map((p, i) => (i % 2 ? <Text key={i} style={MARK}>{p}</Text> : p))}</Text>
  }
  private hasMark(text: string): boolean {
    return !!this.mark && text.toLowerCase().includes(this.mark.toLowerCase())
  }
  text(text: string | ReactNode[], styles?: TextStyle): ReactNode {
    return typeof text === 'string' && this.hasMark(text) ? this.marked(text, styles) : super.text(text, styles)
  }
  codespan(text: string, styles?: TextStyle): ReactNode {
    return this.hasMark(text) ? this.marked(text, styles) : super.codespan(text, styles)
  }
  // Di Android, view yang jadi responder sentuhan JS menahan semua gerakan di dalamnya. Kalau responder-nya Pressable
  // pesan (di luar ScrollView), blok kode dan tabel tidak bisa digeser. Pressable di dalam ScrollView membuat geser
  // samping tetap milik ScrollView, sementara ketuk dan tekan lama tetap sampai ke pesan.
  private scroller(key: string, body: ReactNode, frame?: ViewStyle, copy?: string): ReactNode {
    const { padding, minWidth: _, ...rest } = frame ?? {}
    return (
      <ScrollView horizontal key={key} style={rest} contentContainerStyle={{ minWidth: '100%' }}>
        <Pressable style={{ padding, flexGrow: 1 }} onPress={this.press.onPress} onLongPress={() => this.press.onLongPress?.(copy)} delayLongPress={350}>
          {body}
        </Pressable>
      </ScrollView>
    )
  }
  // tekan lama di blok kode menyalin isi blok itu saja, tanpa pagar ```
  code(text: string, language?: string, containerStyle?: ViewStyle, textStyle?: TextStyle): ReactNode {
    const body = this.hasMark(text) ? this.marked(text, textStyle) : <CodeLinesText key="t" lines={colorize(text, language)} style={textStyle} />
    return this.scroller(this.getKey(), body, containerStyle, text)
  }
  table(header: ReactNode[][], rows: ReactNode[][][], tableStyle?: ViewStyle, rowStyle?: ViewStyle, cellStyle?: ViewStyle): ReactNode {
    const width = Math.floor(Dimensions.get('window').width * 0.43)
    const border = { borderColor: tableStyle?.borderColor ?? C.border, borderWidth: 0.5 }
    const row = (cells: ReactNode[], i: number) => (
      <View key={i} style={rowStyle}>
        {cells.map((c, j) => <View key={j} style={[{ width }, border, cellStyle]}>{c}</View>)}
      </View>
    )
    return this.scroller(this.getKey(), [row(header, -1), ...rows.map(row)])
  }
  // gambar dari Bima (termasuk buatan GPT) tampil langsung; ketuk untuk pratinjau
  image(uri: string, alt?: string, style?: ImageStyle, title?: string): ReactNode {
    if (!uri.startsWith('ivfile:')) return super.image(uri, alt, style, title)
    return <InlineImage key={this.getKey()} path={uri.slice(7)} />
  }
  link(children: string | ReactNode[], href: string, styles?: TextStyle, title?: string): ReactNode {
    if (!href.startsWith('ivfile:')) return super.link(children, href, styles, title)
    return <Text key={this.getKey()} style={styles} onPress={() => this.open(href.slice(7))}>{children}</Text>
  }
}

// Jawaban Claude ditulis dalam markdown (tabel, blok kode, daftar)
function Markdown({ text, mark, onPress, onLongPress }: { text: string; mark?: string } & Press) {
  const open = useOpenFile()
  const renderer = useMemo(() => new FileRenderer(open, mark, { onPress, onLongPress }), [open, mark, onPress, onLongPress])
  renderer.reset()
  const elements = useMarkdown(linkifyMarkdown(text), { colorScheme: 'dark', renderer, theme: THEME, styles: STYLES })
  return <View>{elements}</View>
}

export default memo(Markdown)
