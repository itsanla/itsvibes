# itsvibes

Aplikasi Android untuk mengobrol dengan Claude Code yang berjalan di VPS Bima, dari mana saja.

- Lepas dari akun claude.ai di HP: HP hanya login ke itsvibes, Claude Code di Bima memakai login langganannya sendiri.
- Semua sesi di `~/.claude/projects` terlihat dan bisa dilanjutkan, termasuk sesi lama dari `/resume` dan sesi dari laptop yang tersinkron lewat `bsync claude`.
- Jawaban mengalir langsung, izin tool, pertanyaan pilihan (AskUserQuestion) dan persetujuan rencana dijawab dari HP.
- Beberapa sesi bisa berjalan bersamaan; notifikasi saat selesai, butuh izin, atau error walau aplikasi ditutup.
- Versi web di https://itsvibes.anla.my.id/ (dari browser mana pun, tanpa SSH ke Bima): daftar sesi di kiri, percakapan di kanan, Enter mengirim, Ctrl+V menempel gambar, notifikasi browser.

## Susunan

```
shared/protocol.ts   tipe pesan yang dipakai server dan aplikasi
server/              itsvibes-server (Node 24, TypeScript tanpa build, Agent SDK resmi)
app/                 aplikasi Expo (SDK 58, React Native 0.88, Expo Router)
app/modules/itsvibes-notifier   service Android native untuk notifikasi di latar belakang
deploy/              unit systemd, skrip build APK (build-apk.sh) dan web (build-web.sh)
```

```
HP (itsvibes) ⇄ https/wss itsvibes.anla.my.id (Traefik) ⇄ itsvibes-server 10.0.1.1:6700 ⇄ proses claude (binary resmi)
```

Setiap sesi yang aktif adalah satu proses Claude Code yang dijalankan lewat `@anthropic-ai/claude-agent-sdk` dengan
`pathToClaudeCodeExecutable` ke binary yang terpasang di Bima, jadi CLAUDE.md, memory, MCP, skill, dan settings sama
dengan `claude` di terminal. Sesi yang menganggur 30 menit dihentikan; isinya tetap di JSONL dan dilanjutkan otomatis
saat ada pesan baru.

## Server

```bash
cd server && npm install
npm start                 # jalan di 10.0.1.1:6700 (ITSVIBES_HOST, ITSVIBES_PORT)
itsvibes-pair             # alias di ~/.bashrc Bima: kode pairing 6 digit, berlaku 10 menit
```

Di Bima berjalan sebagai service user `itsvibes.service` (`deploy/itsvibes.service`):

```bash
systemctl --user restart itsvibes
journalctl --user -u itsvibes -f
```

- Perangkat terpasang tercatat di `~/.itsvibes/config/devices.json` (hanya hash token). Hapus entri untuk mencabut.
- Domain dibuat dengan `dns create itsvibes.anla.my.id --port 6700` (record Cloudflare + rute Traefik + Let's Encrypt).
- Uji ujung ke ujung dengan Claude sungguhan (memakai kuota): `test/e2e.ts`, lihat komentar di berkasnya.

## Aplikasi

```bash
cd app && npm install
npm run typecheck && npm run lint
```

APK dibangun GitHub Actions (`.github/workflows/apk.yml`), bukan di Bima: naikkan `version`/`versionCode` di
`app/app.json`, lalu push tag `v<versi>` (atau jalankan workflow APK manual). APK jadi aset di
https://github.com/itsanla/itsvibes/releases. Keystore rilis ada di `~/.itsvibes/config/release.keystore` (sandi di
`signing.env`) dan salinannya di secret repo `ITSVIBES_KEYSTORE_B64`, `ITSVIBES_KEYSTORE_PASSWORD`, `ITSVIBES_KEY_ALIAS`;
update aplikasi harus ditandatangani keystore yang sama, jadi jangan sampai hilang.

## Versi web (desktop)

Web khusus desktop: pola kerjanya desktop memakai web, HP memakai aplikasi Android. Fitur baru dibuat di keduanya. Kode yang sama (Expo,
`expo export -p web`) tetapi antarmukanya terpisah lewat berkas `*.web.tsx` (rute) dan `app/src/web/` (komponen DOM
murni + CSS), sehingga aplikasi Android tidak tersentuh. Logika bersama ada di `src/lib/` (client, protokol, grup tool).

```bash
deploy/build-web.sh      # hasil ke ~/.itsvibes/state/web, langsung tampil tanpa restart service
```

- Tata letak: sidebar sesi (dikelompokkan Perlu jawaban / Berjalan / Hari ini / Kemarin / ..., bisa diseret lebar dan
  disembunyikan), kolom percakapan 820 px, panel Penggunaan di kanan (konteks per kategori + kuota paket).
- Menu mengambang (bukan bottom sheet): model + Upaya dalam satu menu, mode izin, folder kerja sesi baru; Pengaturan dan
  pintasan berupa dialog. Blok tool diperluas di tempat dengan tampilan diff merah/hijau untuk Edit/Write.
- Prompt: setiap ketikan disimpan di browser lalu dicadangkan ke Bima (`~/.itsvibes/state/prompts/`), termasuk tulisan yang
  terhapus sebelum dikirim. Alt+↑/↓ menelusuri prompt terkirim, Alt+Shift+↑ membuka riwayat semua sesi dengan pencarian.
- Navigasi keyboard: Alt+S/F/C/T pindah tab, Alt+1-9 buka sesi sesuai urutan sidebar, Alt+0 masuk ke sidebar, Ctrl+I ke
  kolom ketik. Di dalam terminal hanya Alt+S dan Alt+angka.
- Tombol Hentikan (Esc) hanya menghentikan giliran utama; sub-agent tetap bekerja dan dihentikan satu per satu lewat tombol di dropdown Sub-agent.
- Pintasan: Enter kirim, Shift+Enter baris baru, Esc hentikan, Ctrl+K cari, Ctrl+Shift+O sesi baru, Ctrl+B sidebar,
  Ctrl+\ panel, `/` fokus kolom ketik, `?` bantuan. Ctrl+V atau seret-lepas untuk lampiran gambar.
- Judul tab menampilkan "(N)" untuk permintaan yang menunggu jawaban dan "●" saat Claude bekerja.
- Tab Sesi | Folder di sidebar: pintasan folder tersimpan di Bima (`~/.itsvibes/state/folders.json`, sama di semua
  perangkat), pohon dimuat satu folder per permintaan (`/api/tree`, hanya membaca, di dalam ~, /Data_A/project, /tmp),
  node_modules/.git/isi .gitignore disembunyikan, tanda git status, klik gambar/pdf/Office membuka drawer pratinjau.
  Uji tanpa kuota: `server/test/folders.ts`.
- Di web, item folder bisa diblok (seret kotak, Ctrl/Shift+klik, Ctrl+A) lalu diunduh; folder dan banyak item menjadi ZIP
  (`POST /api/download` memberi tiket berumur 2 menit, maks 20.000 item atau 4 GB, berkas kredensial tidak ikut;
  `server/src/download.ts`, uji `server/test/download.ts`).
- Terminal dan edit berkas (web dan Android memakai halaman yang sama dari `viewer/`: `/terminal.html` xterm.js dan
  `/editor.html` CodeMirror 6, token di fragmen URL; web membukanya di iframe, Android di WebView).
  Terminal: WebSocket `/ws/terminal` + `node-pty` (`server/src/terminal.ts`), shell sungguhan sebagai user server, jadi
  bawaannya MATI dan dinyalakan di Pengaturan (`GET/POST /api/terminal`, `~/.itsvibes/config/terminal.json`). PTY hidup 15
  menit setelah drawer ditutup (isi layar diputar ulang saat dibuka), maksimal 6, tiap pembukaan dicatat di
  `~/.itsvibes/state/terminal.log`. Web: drawer setengah tinggi di halaman Folder dan Kode (Ctrl+`). Android:
  "Buka terminal di sini" di menu pintasan, layar Drive, dan layar Kode, dengan baris tombol Esc/Ctrl/Tab/panah.
  Edit: `PUT /api/file?path=` (JSON `{text, mtime, force?}`) hanya untuk berkas teks yang sudah ada di dalam folder yang
  diizinkan, maks 2 MB, tulis atomik (tmp + rename, izin dipertahankan), `mtime` dari `x-mtime` saat dibaca; berkas
  berubah di server = 409 dan editor menawarkan timpa atau muat ulang. Web: tombol Edit di halaman Kode; Android: ikon
  pensil di sheet berkas dan di layar Kode.
- Token di localStorage (`src/lib/storage.web.ts`); WebSocket mengirim token lewat query karena browser tidak bisa
  memasang header pada WebSocket (server menerima header maupun query).
- Memasangkan browser baru: itsvibes yang sudah terpasang, Pengaturan, "Buat kode pairing untuk perangkat lain"
  (`POST /api/pair-code`), atau `itsvibes-pair` di Bima. Kode berlaku 10 menit.
- Notifikasi browser (`src/lib/notifier.web.ts`): WebSocket `role=notifier` + Notification API, aktif selama tab terbuka.
- Uji tanpa perangkat: Playwright + Chromium (`npm i playwright` di folder sementara) terhadap server uji
  (`ITSVIBES_PORT=6799 ITSVIBES_WEB=<folder build>`), screenshot dibaca langsung.

## Catatan

- Sesi baru yang dibuat dari HP tercatat `entrypoint: sdk-ts`, sehingga menu `/resume` di terminal tidak
  menampilkannya. Sesi tetap bisa dibuka dengan `claude --resume <id>` (menu sesi di aplikasi bisa menyalin perintahnya).
  Sesi lama yang dilanjutkan dari HP tetap tampil di `/resume`.
- Jangan membuka sesi yang sama di terminal dan HP bersamaan. Server menolak melanjutkan sesi yang sedang terbuka di
  terminal Bima; untuk laptop, `bsync claude` akan memisahkannya jadi dua sesi.
- Pemakaian lewat Agent SDK bisa dihitung berbeda dengan pemakaian interaktif oleh Anthropic. Pantau `/usage`.

## Lokasi data

Semua data itsvibes ada di satu folder, `ITSVIBES_HOME` (bawaan `~/.itsvibes`):

- `config/`: rahasia dan pengaturan (`devices.json`, `pair.json`, `accounts.json`, `accounts/<id>/`, `merapi.env`, `creds.json`, `terminal.json`, `browser-profile/`, `release.keystore`, `signing.env`).
- `state/`: keadaan dan hasil build (`web/`, `apk/`, `settings.json`, `models*.json`, `folders.json`, `last.json`, `projects.json`, `terminal.log`, cache sesi).
- `uploads/` (unggahan dari HP) dan `cache/` (pratinjau Office; Chromium dicari juga di `cache/ms-playwright`).

Di luar folder itu hanya yang bukan milik itsvibes: sesi dan login Claude Code di `~/.claude` (supaya sesi tetap bisa dilanjutkan dari terminal) dan binary `~/.local/bin/claude`. Folder ini sengaja tidak di dalam folder kode atau paket npm, supaya tidak tertimpa saat update dan rahasia tidak ikut ter-commit.

Instalasi lama (`~/.config/itsvibes` dan `~/.local/state/itsvibes`) dipindahkan sendiri saat server pertama kali dijalankan setelah pembaruan, lalu lokasi lama menjadi tautan ke folder baru (path absolut lama, misalnya di `signing.env`, tetap berlaku). Kalau pemindahan gagal, semuanya dikembalikan dan server tetap memakai lokasi lama. `ITSVIBES_CONFIG` atau `ITSVIBES_STATE` yang diisi menonaktifkan pemindahan. `~/uploads` lama tidak dipindah karena path-nya tercatat di riwayat sesi; unggahan baru masuk ke `uploads/` di atas.

## Sumber AI

Dipilih dari panel Penggunaan atau Pengaturan, berlaku untuk seluruh server:

- Personal: login Claude Code bawaan (`~/.claude`).
- Produk: login kedua. Sekali saja di server: `CLAUDE_CONFIG_DIR=~/.itsvibes/config/accounts/produk claude auth login`.
- Akun tambahan: `itsvibes auth login --type=claude|grok [--name=id] [--label="Nama"]` (tanpa `--name`: `akun3`, `akun4`, ... untuk Claude; `grok`, `grok2`, ... untuk Grok). Daftarnya di `~/.itsvibes/config/accounts.json`, login di `~/.itsvibes/config/accounts/<id>`. Lihat semua: `itsvibes auth list`; keluarkan: `itsvibes auth remove <id>`. Akun baru muncul di aplikasi tanpa restart server.
- Grok (xAI): yang menjalankan agen tetap Claude Code, sesinya tetap JSONL Claude di `~/.claude`. Tanpa Grok CLI: itsvibes login sendiri ke xAI (device code, `xai.ts`, token di `accounts/<id>/grok-auth.json`, diperpanjang otomatis) dan Claude Code diarahkan ke penerjemah lokal `127.0.0.1:6713` (`grokproxy.ts`, Anthropic Messages ke OpenAI chat completions, dikunci rahasia per proses) yang meneruskan ke proxy chat xAI. Kuota paket (persen pemakaian dan waktu reset, mingguan) dibaca dari `GET /v1/billing?format=credits` di proxy chat xAI (`xaiPlan` di `xai.ts`; bukan API resmi, bentuknya bisa berubah); tanpa tingkat upaya. Identitas klien yang dikirim ke xAI meniru Grok CLI (client id publik dan header `x-grok-*`); kalau xAI menaikkan versi minimum, ubah `ITSVIBES_XAI_CLIENT_VERSION`.
- GPT (ChatGPT): polanya sama dengan Grok, tanpa Codex CLI. itsvibes login sendiri (device code, `openai.ts`, token di `accounts/<id>/gpt-auth.json`) dan Claude Code diarahkan ke `127.0.0.1:6712` (`gptproxy.ts`, Anthropic Messages ke OpenAI Responses). Login kode perangkat harus diaktifkan di pengaturan keamanan ChatGPT.
- Daftar model tidak pernah ditulis di kode. `modelregistry.ts` membacanya dari provider tiap akun: saat akun berubah, saat pemilih model dibuka (daftar lebih tua dari 10 menit), saat provider menolak model, dan tiap jam. Hasil terakhir yang berhasil disimpan di `state/model-registry.json`. Model bawaan = pilihan terakhir pengguna di sumber itu, lalu urutan provider. Model Claude yang belum dikenal Claude Code dipetakan lewat `modelPicker`/`behavesAs` memakai `state/claude-catalog.json`, yang harus dibaca dari proses tanpa pemetaan.
- Tombol "Restart server" di kiri bawah sidebar (web dan Android) memanggil `POST /api/restart` (`restart.ts`), hanya berlaku untuk proses utama `itsvibes.service`.
- Merapi: gateway berformat Anthropic. Key di `~/.itsvibes/config/merapi.env` (`ITSVIBES_MERAPI_KEY=...`, mode 600), tidak pernah di repo.

## Kredensial untuk agen (tab Cred)

Tab Cred di sidebar web menyimpan kredensial (Odoo: URL, DB, USER, PASSWORD; email; token API) per grup di `config/creds.json` (mode 600, `server/src/creds.ts`). Nilainya dikirim dari browser ke Bima saat disimpan; ke arah sebaliknya hanya lewat tombol **Tampilkan** (di bawah). Variabelnya bernama `<GRUP>_<KUNCI>`, misalnya `ODOO_PASSWORD`.

Tombol **Tampilkan** di halaman grup membuka nilai semua grup (bisa disalin) supaya Aan mudah mencari kredensial. Ia meminta password halaman Cred; kalau belum ada, Aan diminta membuatnya (minimal 6 karakter, diketik dua kali). Yang tersimpan hanya hash scrypt di `config/cred-lock.json` (mode 600), dan password diminta lagi tiap kali Tampilkan ditekan. Salah 5 kali berturut-turut menutup pembukaan semenit. Nilai yang terbuka hanya di memori halaman dan ditutup lagi saat halaman Cred ditinggalkan atau Sembunyikan ditekan. API: `GET/POST /api/cred-lock` (status, buat sekali; tidak ada ganti password) dan `POST /api/cred-reveal`. Lupa password: hapus berkas itu di Bima, lalu buat yang baru.

Kartu **Hubungkan Google (OAuth2)** di tab Cred (halaman Cred baru atau grup `google*`, `server/src/googleoauth.ts`) punya dua langkah: unggah berkas client OAuth (`client_secret_*.json`) dari browser, lalu **Hubungkan**. Untuk client jenis **Web application** dengan Authorized redirect URI `https://itsvibes.anla.my.id/google/callback`, Google kembali sendiri ke `/google/callback` (tanpa token itsvibes; dijaga state acak sekali pakai 10 menit + PKCE) lalu ke halaman Cred. Client jenis Desktop hanya bisa kembali ke localhost, jadi halaman menjelaskan hal itu dan memakai cara cadangan: alamat localhost yang gagal terbuka ditempel. Hasilnya jadi grup kredensial biasa (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_EMAIL`), jadi aturan agen sama: hanya nama variabel, nilai lewat `itsvibes cred run`. Alamat Google selalu yang resmi, bukan dari isi berkas. Izin seminimal mungkin: `openid email` dan `spreadsheets` (ubah lewat `ITSVIBES_GOOGLE_SCOPES`); mengunggah client lain membuang login lama. API: `GET /api/google?name=`, `POST /api/google/{client,auth-url,exchange}`.

Tab Cred di sidebar: menu **Settings** di atas (koneksi Google dan spreadsheet), lalu grup dikelompokkan per **jenis** sebagai folder (PAT, MCP, OAuth, SSH, TOTP, Database, Email, JAVAN, atau jenis yang diketik sendiri di formulir; disimpan di `config/cred-meta.json` bersama waktu diubah). **Spreadsheet kredensial** (`server/src/credsync.ts`): di Settings Aan memilih folder Drive tujuan, lalu itsvibes membuat `itsvibes-kredensial` di sana (atau memindahkannya kalau folder diganti), satu sheet per jenis, kolom Grup, Kunci, Variabel, Nilai, Diubah (waktu WIB). Tampilan dibentuk sendiri tiap sinkron: tajuk hijau tua bertulisan putih, filter di tajuk, garis tepi tipis tanpa garis kisi, Variabel dan Nilai monospace, Grup dan Diubah digabung per grup (bukan Tabel bawaan Google Sheets, karena Tabel menolak sel gabung). Struktur bisa diatur dari terminal (termasuk oleh agen, tanpa melihat nilai): `itsvibes cred rename|delete`, `itsvibes cred key add|rename|move|delete` (nilai ikut pindah di dalam server; `key add` membuat kunci kosong yang ditandai "Belum diisi" di tab Cred), dan `itsvibes cred undo|history` (cadangan sebelum tiap perubahan CLI di `config/cred-history/`, 30 terakhir, dijaga hook karena berisi nilai). Server memantau berkas kredensial, jenis, dan tata letak, jadi spreadsheet ikut berubah. Jenis grup bisa juga dipindah lewat `itsvibes cred type <grup...> <jenis>` (tanpa argumen: daftar grup per jenis), termasuk oleh agen; hanya label, nilai dan waktu Diubah tetap. Tata letak (kolom, urutan, judul, lebar, warna, belang per grup, huruf, tinggi baris, gabung sel, filter, garis kisi) ada di `config/cred-layout.json` (`server/src/credlayout.ts`) dan diubah lewat `itsvibes cred layout [set '<json>' | reset]`, termasuk oleh agen (tidak berisi rahasia; agen tetap tidak membuka spreadsheet); server memantau berkasnya dan menyinkron ulang. Nilai ikut ditulis (keputusan Aan, 3 Des), kecuali seed TOTP. **TOTP:** grup berjenis `TOTP` berisi kunci `SEED` (base32 atau alamat `otpauth://totp/...`, boleh dengan `USER`/`PASSWORD`); kartu di halaman grup dan baris folder TOTP di sidebar selalu menampilkan kode berjalan (6 atau 8 digit, hitung mundur, klik menyalin), tanpa Tampilkan dan tanpa password halaman (keputusan Aan, 4 Des). Kodenya dihitung di server (`server/src/totp.ts`, teruji vektor RFC 6238) dan dikirim lewat `GET /api/cred-totp`, yang hanya berisi kode dan batas waktunya: seed tidak pernah keluar dari server (kecuali lewat Tampilkan). Browser mengambil ulang tiap kode habis. Seed di spreadsheet diganti penanda dan tidak pernah ditulis. Agen memakai seed lewat `itsvibes cred run` (`$GRUP_SEED`) di dalam skrip, tanpa mencetaknya. Sinkron otomatis 3 detik setelah grup disimpan atau dihapus, setelah folder dipilih, setelah Google terhubung, dan saat server menyala; isi sheet ditulis ulang utuh, jadi sumbernya tetap Bima. Butuh izin Drive (`drive`), jadi koneksi lama perlu Hubungkan ulang. Status di `config/cred-sync.json`. API: `GET /api/cred-sync`, `GET /api/cred-sync/folders?parent=`, `POST /api/cred-sync/{folder,run}`.
**Impor JSON** (web dan Android): satu berkas menjadi satu folder (jenis) dengan nama berkasnya, berisi banyak grup. Bentuknya `{ "odoo": { "URL": "...", "PASSWORD": "..." }, "email": { ... } }`. Server memeriksa seluruh berkas dulu (`POST /api/cred-bulk/import`, `check: true`, tanpa mengirim nilai balik); satu saja yang salah, atau grup yang sudah ada, berarti tidak ada yang tersimpan. `itsvibes cred undo` membatalkan satu impor utuh.

Agen tidak membaca nilainya. Prompt sistem yang ditambahkan runner (`CRED_PROMPT`) mengajarinya dua perintah:

- `itsvibes cred list`: nama variabel yang ada, tanpa nilai.
- `itsvibes cred run [--use=grup,grup] -- <perintah>`: menjalankan perintah dengan semua variabel sebagai environment. Satu argumen dijalankan lewat shell (`itsvibes cred run 'curl -u "$ODOO_USER:$ODOO_PASSWORD" "$ODOO_URL/..."'`). Keluaran disensor (nilai mentah, JSON, URL, dan base64) sebelum sampai ke agen; nilai yang lebih pendek dari 6 karakter tidak disensor. Exit code perintah diteruskan.

Penjaganya hook `PreToolUse` di runner: alat apa pun yang membuka `creds.json` atau `cred-lock.json` (Bash, Read, Grep, dst.) ditolak, termasuk di mode bypass. Ini penjaga, bukan sandbox: agen berjalan sebagai user yang sama dengan server, jadi jalan memutar yang disengaja masih mungkin. Sesi yang sudah berjalan sebelum fitur ini dipasang belum tahu cara memakainya sampai dimulai ulang.

## Ekstensi TOTP (Brave/Chrome)

`extension/` adalah ekstensi MV3 tanpa build yang menampilkan kode TOTP dari grup Cred berjenis TOTP, tetap jalan offline.
Saat dihubungkan (kode pairing dari Pengaturan + sandi halaman Cred) seed disalin sekali, disimpan di browser terenkripsi
PBKDF2 + AES-GCM dengan sandi Cred, lalu kode dihitung lokal. Tombol Sinkron mengambil ulang seed saat online.
Pasang: unduh `itsvibes-totp-*.zip` dari GitHub Releases (tag `ext-*`), ekstrak, buka `brave://extensions`, nyalakan
Developer mode, Load unpacked ke folder hasil ekstrak.

## Browser bersama

Server menyalakan satu Chromium berjendela di layar virtual Xvfb (`:77`) dengan profil tetap
`~/.itsvibes/config/browser-profile` (cookie dan login bertahan, termasuk cookie sesi karena sesi tab dipulihkan).
Dua pihak memakainya:

- Claude, lewat Playwright MCP (`@playwright/mcp`, `--cdp-endpoint`) yang otomatis terpasang di setiap sesi sebagai server `browser`.
- Aan, lewat halaman `/browser` (WebSocket `/ws/browser`): frame JPEG dari screencast CDP, klik, ketik, scroll, tab, dan kolom alamat.
  Tombol "Browser aktif" di sesi muncul selagi Claude memakainya: di web membuka drawer (bisa ditampilkan menyeluruh), di Android layar penuh.

Port CDP (`9333`) hanya di localhost. Chromium berjalan dengan `--no-sandbox` karena sandbox ditolak sistem (namespace pengguna);
`ITSVIBES_BROWSER=0` mematikan seluruh fitur. Aplikasi Android membuka halaman `/browser` yang sama di WebView layar penuh
(token lewat fragmen `#token=`): geser untuk menggulir, ketuk untuk klik, tombol keyboard untuk mengetik.
