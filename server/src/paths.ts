import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Semua data itsvibes ada di satu folder: ITSVIBES_HOME (bawaan ~/.itsvibes) dengan config/ (rahasia dan pengaturan), state/ (keadaan
// dan hasil build), uploads/, cache/. Folder sesi Claude Code (~/.claude) sengaja tidak ikut: itu milik Claude Code.
// Tanpa dependensi lain, supaya migrate.ts bisa memakainya sebelum config.ts dimuat.

const home = os.homedir()
export const ITSVIBES_HOME = process.env.ITSVIBES_HOME ?? path.join(home, '.itsvibes')
// lokasi sebelum satu folder: ~/.config/itsvibes dan ~/.local/state/itsvibes
export const LEGACY_CONFIG = path.join(home, '.config/itsvibes')
export const LEGACY_STATE = path.join(home, '.local/state/itsvibes')

// ITSVIBES_CONFIG atau ITSVIBES_STATE yang diisi (uji, instalasi khusus) berarti lokasi sudah ditentukan sendiri: tidak ada migrasi
export const PINNED = !!(process.env.ITSVIBES_CONFIG || process.env.ITSVIBES_STATE)
// folder baru belum ada tapi yang lama ada: server belum dijalankan ulang sejak pembaruan, jadi CLI dan skrip tetap memakai yang lama
export const LEGACY_LAYOUT = !PINNED && !fs.existsSync(ITSVIBES_HOME) && (fs.existsSync(LEGACY_CONFIG) || fs.existsSync(LEGACY_STATE))

export const CONFIG_DIR = process.env.ITSVIBES_CONFIG ?? (LEGACY_LAYOUT ? LEGACY_CONFIG : path.join(ITSVIBES_HOME, 'config'))
export const STATE_DIR = process.env.ITSVIBES_STATE ?? (LEGACY_LAYOUT ? LEGACY_STATE : path.join(ITSVIBES_HOME, 'state'))
