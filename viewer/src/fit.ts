// isi yang lebih lebar dari layar (halaman A4) diperkecil agar pas selebar layar; pinch zoom tetap bisa memperbesar
export function fitWidth(el: HTMLElement) {
  el.style.width = 'max-content'
  el.style.minWidth = '100%'
  const apply = () => {
    el.style.zoom = '1'
    const avail = document.documentElement.clientWidth
    if (el.offsetWidth > avail) el.style.zoom = String(avail / el.offsetWidth)
  }
  apply()
  addEventListener('resize', apply)
}
