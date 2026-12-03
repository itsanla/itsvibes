import SSF from 'ssf'
import { clickToFull, fullControls, listenZoom } from './zoom'

// Lembar kerja seperti di Excel: huruf kolom dan nomor baris, garis sel, lebar kolom, tinggi baris, sel gabungan,
// warna isi, huruf, perataan, garis tepi, format angka/tanggal, dan teks yang meluber ke sel kosong di kanannya.
// xlsx dibaca ExcelJS (lengkap dengan gaya), xls (format lama) dibaca SheetJS (nilai, lebar, dan gabungan saja).
const MAX_ROWS = 2000
const MAX_COLS = 200
const DEFAULT_W = 64 // px, lebar kolom bawaan Excel (8,43 karakter)
// sheet kecil tetap digambar dengan kisi kosong secukupnya, seperti layar Excel
const MIN_ROWS = 50
const MIN_COLS = 15
// di HP lembar kerja dibuka sedikit diperkecil supaya lebih banyak kolom terlihat; ctrl + roda atau cubit untuk zoom
const ZOOM_MIN = 0.3
const ZOOM_MAX = 3
const DEFAULT_FONT = "Calibri, Carlito, 'Segoe UI', Arial, sans-serif"

interface Cell { text: string; css: string; right: boolean; wrap: boolean; borderTop?: string; borderLeft?: string; borderBottom?: string; borderRight?: string }
interface Merge { r1: number; c1: number; r2: number; c2: number }
interface Model {
  name: string
  rows: number
  cols: number
  total: number
  colW: number[]
  colHidden: boolean[]
  rowH: (number | undefined)[]
  rowHidden: boolean[]
  merges: Merge[]
  cells: Map<number, Cell>
}
const at = (r: number, c: number) => r * 100_000 + c

export async function render(data: ArrayBuffer, ext: string, root: HTMLElement, full: boolean) {
  const sheets = ext === 'xls' ? await fromXls(data) : await fromXlsx(data)
  if (!sheets.length) throw new Error('tidak ada sheet yang bisa ditampilkan')
  const wrap = document.createElement('div')
  wrap.className = 'xl'
  const style = document.createElement('style')
  const grid = document.createElement('div')
  grid.className = 'grid'
  const note = document.createElement('p')
  note.className = 'note'
  const tabs = document.createElement('div')
  tabs.className = 'tabs'
  tabs.hidden = sheets.length < 2
  const start = innerWidth < 600 ? 0.75 : 1
  let zoom = start
  const table = () => grid.firstElementChild as HTMLElement | null
  const mid = (z: number) => setZoom(z, innerWidth / 2, innerHeight / 2)
  const label = full ? fullControls(f => mid(zoom * f), () => mid(start)) : null
  label?.(zoom)
  const setZoom = (next: number, px: number, py: number) => {
    const nz = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next))
    const rect = grid.getBoundingClientRect()
    const x = px - rect.left
    const y = py - rect.top
    const cx = grid.scrollLeft + x
    const cy = grid.scrollTop + y
    const k = nz / zoom
    zoom = nz
    table()?.style.setProperty('zoom', String(zoom))
    grid.scrollLeft = cx * k - x
    grid.scrollTop = cy * k - y
    label?.(zoom)
  }
  listenZoom((f, x, y) => setZoom(zoom * f, x, y))
  const show = (i: number) => {
    const m = sheets[i]
    const { html, css } = build(m)
    style.textContent = css
    grid.innerHTML = html
    table()?.style.setProperty('zoom', String(zoom))
    grid.scrollTo(0, 0)
    note.textContent = m.total > m.rows ? `Menampilkan ${m.rows.toLocaleString('id-ID')} dari ${m.total.toLocaleString('id-ID')} baris` : ''
    tabs.querySelectorAll('button').forEach((b, j) => b.classList.toggle('on', j === i))
  }
  sheets.forEach((m, i) => {
    const b = document.createElement('button')
    b.textContent = m.name
    b.addEventListener('click', () => show(i))
    tabs.append(b)
  })
  if (!full) clickToFull(grid)
  wrap.append(style, grid, note, tabs)
  root.replaceChildren(wrap)
  show(0)
}

// ---------- tabel HTML ----------

const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch] as string)
const colName = (c: number) => {
  let s = ''
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

function build(m: Model): { html: string; css: string } {
  const classes = new Map<string, string>()
  const cls = (css: string) => {
    let k = classes.get(css)
    if (!k) classes.set(css, (k = `s${classes.size}`))
    return k
  }
  // garis tepi ditulis sebagai tepi kanan/bawah milik sel tetangga, supaya tidak tertimpa garis kisi
  const bottom = new Map<number, string>()
  const right = new Map<number, string>()
  for (const [k, cell] of m.cells) {
    const r = Math.floor(k / 100_000)
    const c = k % 100_000
    if (cell.borderBottom) bottom.set(k, cell.borderBottom)
    if (cell.borderRight) right.set(k, cell.borderRight)
    if (cell.borderTop && r > 0) bottom.set(at(r - 1, c), cell.borderTop)
    if (cell.borderLeft && c > 0) right.set(at(r, c - 1), cell.borderLeft)
  }
  const covered = new Set<number>()
  const span = new Map<number, Merge>()
  for (const g of m.merges) {
    if (g.r1 >= m.rows || g.c1 >= m.cols) continue
    span.set(at(g.r1, g.c1), g)
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (r !== g.r1 || c !== g.c1) covered.add(at(r, c))
  }
  const widthOf = (c: number) => (m.colHidden[c] ? 0 : m.colW[c])
  // lebar tabel ditulis pasti supaya table-layout: fixed memakai lebar kolom, bukan lebar isi yang meluber
  let total = 42
  for (let c = 0; c < m.cols; c++) total += widthOf(c)
  const out: string[] = [`<table style="width:${total}px"><colgroup><col class="rn-col">`]
  for (let c = 0; c < m.cols; c++) out.push(`<col style="width:${widthOf(c)}px${m.colHidden[c] ? ';visibility:collapse' : ''}">`)
  out.push('</colgroup><thead><tr><th class="corner"></th>')
  for (let c = 0; c < m.cols; c++) out.push(`<th>${colName(c)}</th>`)
  out.push('</tr></thead><tbody>')
  for (let r = 0; r < m.rows; r++) {
    const h = m.rowH[r]
    const rs = [h ? `height:${h}px` : '', m.rowHidden[r] ? 'visibility:collapse' : ''].filter(Boolean).join(';')
    out.push(`<tr${rs ? ` style="${rs}"` : ''}><th class="rn">${r + 1}</th>`)
    for (let c = 0; c < m.cols; c++) {
      const k = at(r, c)
      if (covered.has(k)) continue
      const cell = m.cells.get(k)
      const g = span.get(k)
      let css = cell?.css ?? ''
      if (bottom.has(k)) css += `border-bottom:${bottom.get(k)};`
      if (right.has(k)) css += `border-right:${right.get(k)};`
      const attrs = [css ? `class="${cls(css)}"` : '']
      if (g) {
        if (g.c2 > g.c1) attrs.push(`colspan="${Math.min(g.c2, m.cols - 1) - g.c1 + 1}"`)
        if (g.r2 > g.r1) attrs.push(`rowspan="${Math.min(g.r2, m.rows - 1) - g.r1 + 1}"`)
      }
      let text = cell?.text ? esc(cell.text) : ''
      // teks rata kiri tanpa bungkus meluber ke sel kosong di kanannya, seperti di Excel
      if (text && cell && !cell.wrap && !cell.right && !g) {
        let w = widthOf(c)
        for (let n = c + 1; n < m.cols && n < c + 30; n++) {
          const k2 = at(r, n)
          if (m.cells.get(k2)?.text || covered.has(k2) || span.has(k2)) break
          w += widthOf(n)
        }
        if (w > widthOf(c)) {
          attrs.push('data-ov')
          text = `<div class="ov" style="width:${w - 4}px">${text}</div>`
        }
      }
      out.push(`<td ${attrs.filter(Boolean).join(' ')}>${text}</td>`)
    }
    out.push('</tr>')
  }
  out.push('</tbody></table>')
  const css = [...classes].map(([rule, k]) => `.grid .${k}{${rule}}`).join('\n')
  return { html: out.join(''), css }
}

// ---------- xlsx lewat ExcelJS ----------

// palet warna bawaan Excel untuk warna "indexed" (berkas lama)
const INDEXED = '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(' ')

interface XColor { argb?: string; theme?: number; tint?: number; indexed?: number }

// urutan warna tema menurut indeks Excel: lt1, dk1, lt2, dk2, accent1..6, hlink, folHlink
function themeColors(xml: string | undefined): string[] {
  const fallback = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72']
  if (!xml) return fallback
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const scheme = [...doc.getElementsByTagName('*')].find(e => e.localName === 'clrScheme')
  if (!scheme) return fallback
  const get = (name: string, i: number) => {
    const el = [...scheme.children].find(e => e.localName === name)?.firstElementChild
    return el?.getAttribute('lastClr') ?? el?.getAttribute('val') ?? fallback[i]
  }
  const names = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
  return names.map(get)
}

// tint Excel: menggelapkan (negatif) atau memudarkan (positif) kecerahan warna
function tint(hex: string, t: number): string {
  if (!t) return hex
  const rgb = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(...rgb)
  const min = Math.min(...rgb)
  let h = 0
  let s = 0
  let l = (max + min) / 2
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    h = max === rgb[0] ? (rgb[1] - rgb[2]) / d + (rgb[1] < rgb[2] ? 6 : 0) : max === rgb[1] ? (rgb[2] - rgb[0]) / d + 2 : (rgb[0] - rgb[1]) / d + 4
    h /= 6
  }
  l = t < 0 ? l * (1 + t) : l * (1 - t) + t
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const f = (x: number) => {
    x = (x + 1) % 1
    const v = x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p
    return Math.round((s ? v : l) * 255).toString(16).padStart(2, '0')
  }
  return f(h + 1 / 3) + f(h) + f(h - 1 / 3)
}

function color(c: XColor | undefined, theme: string[]): string | undefined {
  if (!c) return undefined
  let hex: string | undefined
  if (c.argb) hex = c.argb.slice(-6)
  else if (c.theme !== undefined) hex = theme[c.theme]
  else if (c.indexed !== undefined) hex = INDEXED[c.indexed]
  return hex ? `#${tint(hex, c.tint ?? 0)}` : undefined
}

const BORDER: Record<string, string> = {
  thin: '1px solid', hair: '1px solid', medium: '2px solid', thick: '3px solid', dotted: '1px dotted', dashed: '1px dashed',
  mediumDashed: '2px dashed', dashDot: '1px dashed', mediumDashDot: '2px dashed', dashDotDot: '1px dotted', mediumDashDotDot: '2px dotted',
  slantDashDot: '2px dashed', double: '3px double',
}

const toSerial = (d: Date) => d.getTime() / 86_400_000 + 25_569

function plain(v: unknown): unknown {
  if (v === null || v === undefined || v instanceof Date || typeof v !== 'object') return v
  const o = v as Record<string, unknown>
  if ('result' in o) return plain(o.result)
  if ('richText' in o) return (o.richText as { text: string }[]).map(r => r.text).join('')
  if ('text' in o) return plain(o.text)
  if ('error' in o) return o.error
  return ''
}

function format(v: unknown, fmt: string | undefined): { text: string; right: boolean } {
  if (v === null || v === undefined || v === '') return { text: '', right: false }
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE', right: false }
  if (v instanceof Date) {
    try {
      return { text: SSF.format(fmt && fmt !== 'General' ? fmt : 'dd/mm/yyyy', toSerial(v)), right: true }
    } catch {
      return { text: v.toISOString().slice(0, 10), right: true }
    }
  }
  if (typeof v === 'number') {
    try {
      return { text: SSF.format(fmt || 'General', v), right: true }
    } catch {
      return { text: String(v), right: true }
    }
  }
  return { text: String(v), right: false }
}

async function fromXlsx(data: ArrayBuffer): Promise<Model[]> {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(data)
  const theme = themeColors((wb as unknown as { _themes?: Record<string, string> })._themes?.theme1)
  const models: Model[] = []
  for (const ws of wb.worksheets) {
    if (ws.state !== 'visible') continue
    const merges: Merge[] = (ws.model.merges ?? []).map(ref => {
      const [a, b] = ref.split(':')
      const p = (x: string) => {
        const m = /^([A-Z]+)(\d+)$/.exec(x) as RegExpExecArray
        return { r: Number(m[2]) - 1, c: [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 }
      }
      const s = p(a)
      const e = p(b ?? a)
      return { r1: s.r, c1: s.c, r2: e.r, c2: e.c }
    })
    let lastRow = 0
    let lastCol = 0
    const cells = new Map<number, Cell>()
    ws.eachRow({ includeEmpty: false }, row => {
      const r = row.number - 1
      row.eachCell({ includeEmpty: true }, cell => {
        const c = Number(cell.col) - 1
        const v = plain(cell.value)
        const { text, right } = format(v, cell.numFmt)
        const st = cell.style ?? {}
        const css: string[] = []
        const f = st.font
        if (f) {
          if (f.bold) css.push('font-weight:700')
          if (f.italic) css.push('font-style:italic')
          const deco = [f.underline ? 'underline' : '', f.strike ? 'line-through' : ''].filter(Boolean).join(' ')
          if (deco) css.push(`text-decoration:${deco}`)
          if (f.size && f.size !== 11) css.push(`font-size:${((f.size * 4) / 3).toFixed(1)}px`)
          const fc = color(f.color as XColor, theme)
          if (fc && fc !== '#000000') css.push(`color:${fc}`)
          if (f.name && !/^(calibri|aptos)/i.test(f.name)) css.push(`font-family:'${f.name.replace(/['\\;{}<>]/g, '')}',${DEFAULT_FONT}`)
        }
        const fill = st.fill as { type?: string; pattern?: string; fgColor?: XColor } | undefined
        if (fill?.type === 'pattern' && fill.pattern && fill.pattern !== 'none') {
          const bg = color(fill.fgColor, theme)
          if (bg) css.push(`background:${bg}`)
        }
        const al = st.alignment
        const wrapText = !!al?.wrapText
        if (al?.horizontal && al.horizontal !== 'general') {
          const h = al.horizontal === 'centerContinuous' ? 'center' : al.horizontal === 'distributed' || al.horizontal === 'fill' ? 'justify' : al.horizontal
          css.push(`text-align:${h}`)
        } else if (right) css.push('text-align:right')
        if (al?.vertical) css.push(`vertical-align:${al.vertical === 'middle' ? 'middle' : al.vertical === 'top' ? 'top' : 'bottom'}`)
        if (wrapText) css.push('white-space:pre-wrap;word-break:break-word')
        if (al?.indent) css.push(`padding-left:${al.indent * 9 + 3}px`)
        const bd = st.border
        const side = (b: { style?: string; color?: XColor } | undefined) => (b?.style ? `${BORDER[b.style] ?? '1px solid'} ${color(b.color, theme) ?? '#000'}` : undefined)
        const isRight = al?.horizontal ? al.horizontal === 'right' || al.horizontal === 'center' : right
        const cellObj: Cell = {
          text, right: isRight, wrap: wrapText, css: css.length ? css.join(';') + ';' : '',
          borderTop: side(bd?.top), borderLeft: side(bd?.left), borderBottom: side(bd?.bottom), borderRight: side(bd?.right),
        }
        if (!text && !cellObj.css && !cellObj.borderTop && !cellObj.borderLeft && !cellObj.borderBottom && !cellObj.borderRight) return
        cells.set(at(r, c), cellObj)
        if (text) {
          lastRow = Math.max(lastRow, r + 1)
          lastCol = Math.max(lastCol, c + 1)
        }
      })
    })
    for (const g of merges) {
      lastRow = Math.max(lastRow, g.r2 + 1)
      lastCol = Math.max(lastCol, g.c2 + 1)
    }
    const total = lastRow
    const rows = Math.max(MIN_ROWS, Math.min(lastRow, MAX_ROWS))
    const cols = Math.max(MIN_COLS, Math.min(lastCol, MAX_COLS))
    // sel bergaya di luar area berisi tidak ikut digambar
    for (const k of cells.keys()) if (Math.floor(k / 100_000) >= rows || k % 100_000 >= cols) cells.delete(k)
    const colW: number[] = []
    const colHidden: boolean[] = []
    for (let c = 0; c < cols; c++) {
      const col = ws.getColumn(c + 1)
      colW.push(col.width ? Math.round(col.width * 7 + 5) : DEFAULT_W)
      colHidden.push(!!col.hidden)
    }
    const rowH: (number | undefined)[] = []
    const rowHidden: boolean[] = []
    for (let r = 0; r < rows; r++) {
      const row = ws.findRow(r + 1)
      rowH.push(row?.height ? Math.round((row.height * 4) / 3) : undefined)
      rowHidden.push(!!row?.hidden)
    }
    models.push({ name: ws.name, rows, cols, total, colW, colHidden, rowH, rowHidden, merges, cells })
  }
  return models
}

// ---------- xls lewat SheetJS: nilai yang sudah diformat, lebar kolom, tinggi baris, gabungan sel ----------

async function fromXls(data: ArrayBuffer): Promise<Model[]> {
  const { read, utils } = await import('xlsx')
  const wb = read(data, { type: 'array', sheetRows: MAX_ROWS + 1, cellNF: true })
  const models: Model[] = []
  wb.SheetNames.forEach((name, i) => {
    if (wb.Workbook?.Sheets?.[i]?.Hidden) return
    const ws = wb.Sheets[name]
    const range = utils.decode_range(ws['!fullref'] ?? ws['!ref'] ?? 'A1')
    const shown = utils.decode_range(ws['!ref'] ?? 'A1')
    const rows = Math.max(MIN_ROWS, Math.min(shown.e.r + 1, MAX_ROWS))
    const cols = Math.max(MIN_COLS, Math.min(shown.e.c + 1, MAX_COLS))
    const cells = new Map<number, Cell>()
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = ws[utils.encode_cell({ r, c })]
        if (!cell || cell.v === undefined) continue
        const right = cell.t === 'n' || cell.t === 'd'
        cells.set(at(r, c), { text: cell.w ?? String(cell.v), right, wrap: false, css: right ? 'text-align:right;' : '' })
      }
    }
    const colInfo = ws['!cols'] ?? []
    const rowInfo = ws['!rows'] ?? []
    models.push({
      name, rows, cols, total: range.e.r + 1,
      colW: Array.from({ length: cols }, (_, c) => colInfo[c]?.wpx ?? (colInfo[c]?.wch ? Math.round(colInfo[c].wch * 7 + 5) : DEFAULT_W)),
      colHidden: Array.from({ length: cols }, (_, c) => !!colInfo[c]?.hidden),
      rowH: Array.from({ length: rows }, (_, r) => rowInfo[r]?.hpx),
      rowHidden: Array.from({ length: rows }, (_, r) => !!rowInfo[r]?.hidden),
      merges: (ws['!merges'] ?? []).map(g => ({ r1: g.s.r, c1: g.s.c, r2: g.e.r, c2: g.e.c })),
      cells,
    })
  })
  return models
}
