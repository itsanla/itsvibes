import type { client } from '../lib/client'

type Client = typeof client

// Sesi dan folder yang terakhir dibuka di web, disimpan di Bima (per perangkat, terpisah dari HP).
// Disimpan juga di memori supaya pindah tab Sesi/Folder langsung berpindah halaman tanpa menunggu server.

interface Last { chat?: string; folder?: string }
let last: Last = {}

export const getLast = () => last

export function loadLast(c: Client) {
  c.getLast('web').then(l => {
    last = { ...l, ...last }
  }, () => undefined)
}

export function remember(c: Client, patch: Last) {
  const next: Last = {}
  if (patch.chat && patch.chat !== last.chat) next.chat = patch.chat
  if (patch.folder && patch.folder !== last.folder) next.folder = patch.folder
  if (!next.chat && !next.folder) return
  last = { ...last, ...next }
  c.setLast('web', next).catch(() => undefined)
}
