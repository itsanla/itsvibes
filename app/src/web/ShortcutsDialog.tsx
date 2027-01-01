import { Dialog, setUI } from './ui'

const ROWS: [string[], string][] = [
  [['Enter'], 'Kirim pesan'],
  [['Shift', 'Enter'], 'Baris baru'],
  [['Esc'], 'Hentikan Claude yang sedang bekerja (saat kolom ketik aktif)'],
  [['Alt', '↑'], 'Prompt sebelumnya (Alt+↓ berikutnya)'],
  [['Alt', 'Shift', '↑'], 'Riwayat prompt semua sesi'],
  [['Ctrl', 'I'], 'Ke kolom ketik'],
  [['Alt', 'S'], 'Tab Sesi (F Folder, C Cred, T Terminal)'],
  [['Alt', '1-9'], 'Buka sesi sesuai urutan di sidebar, tahan Alt untuk melihat nomornya'],
  [['Alt', '0'], 'Ke sidebar: ↑↓ atau PgUp/PgDn memilih, Enter membuka, Esc ke kolom ketik'],
  [['Ctrl', 'K'], 'Cari sesi'],
  [['Ctrl', 'Shift', 'O'], 'Sesi baru'],
  [['Ctrl', 'B'], 'Tampilkan atau sembunyikan sidebar'],
  [['Ctrl', '\\'], 'Tampilkan atau sembunyikan panel penggunaan'],
  [['/'], 'Fokus ke kolom ketik'],
  [['Ctrl', 'V'], 'Tempel gambar dari clipboard'],
  [['Ctrl', 'A'], 'Di Folder: pilih semua (juga seret kotak, Ctrl+klik, Shift+klik; Esc batal)'],
  [['?'], 'Bantuan ini'],
]

export default function ShortcutsDialog() {
  return (
    <Dialog title="Pintasan keyboard" onClose={() => setUI({ shortcuts: false })} width={500}>
      <table className="iv-table">
        <tbody>
          {ROWS.map(([keys, what]) => (
            <tr key={what}>
              <td>{keys.map(k => <span key={k} className="iv-key">{k}</span>)}</td>
              <td>{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ color: 'var(--faint)', fontSize: 12 }}>Di Mac, Ctrl diganti Cmd dan Alt adalah Option. Di dalam terminal hanya Alt+S dan Alt+angka yang berlaku.</p>
    </Dialog>
  )
}
