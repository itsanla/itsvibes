import JSZip from 'jszip'
import { init } from 'pptx-preview'

// pptx buatan pptxgenjs sering mendaftarkan slideMaster yang tidak ada di dalam zip. PowerPoint mengabaikannya,
// tapi pptx-preview berhenti diam-diam tanpa slide, jadi entri yatim itu dibuang dulu.
async function dropMissingParts(data: ArrayBuffer): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(data)
  const ct = zip.file('[Content_Types].xml')
  if (!ct) return data
  const xml = await ct.async('text')
  const fixed = xml.replace(/<Override\b[^>]*PartName="\/([^"]+)"[^>]*\/>/g, (all, part: string) => (zip.file(part) ? all : ''))
  if (fixed === xml) return data
  zip.file('[Content_Types].xml', fixed)
  return zip.generateAsync({ type: 'arraybuffer' })
}

// semua slide disusun ke bawah (mode list) selebar layar
export async function render(data: ArrayBuffer, box: HTMLElement) {
  box.className = 'pptx'
  const width = Math.max(320, document.documentElement.clientWidth - 16)
  const viewer = init(box, { width, height: Math.round((width * 9) / 16), mode: 'list' })
  await viewer.preview(await dropMissingParts(data))
  if (!viewer.slideCount) throw new Error('slide tidak terbaca oleh penampil')
}
