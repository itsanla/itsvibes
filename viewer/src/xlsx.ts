import { read, utils, type WorkSheet } from 'xlsx'

const MAX_ROWS = 2000

// satu tab per sheet; baris dibatasi supaya sheet raksasa tetap cepat terbuka
export function render(data: ArrayBuffer, box: HTMLElement) {
  const wb = read(data, { type: 'array', sheetRows: MAX_ROWS + 1, cellDates: true })
  box.className = 'xlsx'
  const tabs = document.createElement('div')
  tabs.className = 'tabs'
  const note = document.createElement('p')
  note.className = 'note'
  const scroll = document.createElement('div')
  scroll.className = 'sheet'
  box.append(tabs, note, scroll)

  const show = (name: string) => {
    for (const b of tabs.children) b.classList.toggle('on', (b as HTMLElement).dataset.name === name)
    const ws = wb.Sheets[name] as WorkSheet
    // sheet_to_html meloloskan (escape) isi sel; sel gabungan ikut sebagai colspan/rowspan
    scroll.innerHTML = ws['!ref'] ? utils.sheet_to_html(ws, { header: '', footer: '' }) : '<p class="status">Sheet kosong</p>'
    scroll.scrollTo(0, 0)
    const full = ws['!fullref'] ? utils.decode_range(ws['!fullref']).e.r + 1 : 0
    note.textContent = full > MAX_ROWS ? `Menampilkan ${MAX_ROWS.toLocaleString('id-ID')} dari ${full.toLocaleString('id-ID')} baris` : ''
  }
  for (const name of wb.SheetNames) {
    const b = document.createElement('button')
    b.textContent = name
    b.dataset.name = name
    b.onclick = () => show(name)
    tabs.append(b)
  }
  if (wb.SheetNames.length < 2) tabs.hidden = true
  if (wb.SheetNames[0]) show(wb.SheetNames[0])
}
