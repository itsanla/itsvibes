// Terminal web berada di iframe, jadi pintasan itsvibes tidak sampai ke halaman induknya. Hanya jalan keluar dari terminal yang
// diteruskan (Alt+S dan Alt+angka); Alt+huruf lain, Alt+panah, dan Ctrl+I tetap milik shell. Di WebView Android tidak berlaku.
export function forwardHotkeys() {
  if (window.parent === window) return
  const tell = (m: { alt: boolean } | { code: string }) => window.parent.postMessage({ iv: 'key', ...m }, location.origin)
  addEventListener('keydown', e => {
    if (e.key === 'Alt') return tell({ alt: true })
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !/^(KeyS|Digit\d)$/.test(e.code)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    tell({ code: e.code })
  }, true)
  addEventListener('keyup', e => e.key === 'Alt' && tell({ alt: false }), true)
  addEventListener('blur', () => tell({ alt: false }))
}
