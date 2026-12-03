#!/bin/bash
# Membangun versi web itsvibes (Expo web, mode SPA) dan memasangnya untuk itsvibes-server.
# Server membaca berkas dari <ITSVIBES_HOME>/state/web pada setiap permintaan, jadi hasil build baru
# langsung tampil tanpa restart service. Hasilnya ada di luar folder proyek supaya tidak ikut bsync.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)/paths.sh"
APP=/Data_A/project/personal/itsvibes/app
OUT=$IV_STATE
cd "$APP"
rm -rf "$OUT/web.new" "$OUT/web.old"
npx expo export -p web --output-dir "$OUT/web.new"
# mode SPA tidak memakai +html.tsx: sisipkan link manifest (app/public/manifest.json) supaya PWA terpasang dengan scope "/"
sed -i 's|<link rel="icon"|<link rel="manifest" href="/manifest.json"/><link rel="apple-touch-icon" href="/icon-192.png"/><link rel="icon"|' "$OUT/web.new/index.html"
grep -q 'rel="manifest"' "$OUT/web.new/index.html"
# penampil docx/pptx/xlsx (viewer/): /viewer.html, dipakai drawer web dan WebView aplikasi Android
(cd ../viewer && npm ci --no-audit --no-fund --loglevel=error && node build.mjs "$OUT/web.new")
[ -d "$OUT/web" ] && mv "$OUT/web" "$OUT/web.old"
mv "$OUT/web.new" "$OUT/web"
rm -rf "$OUT/web.old"
echo "Web terpasang: $OUT/web ($(du -sh "$OUT/web" | cut -f1)), buka https://itsvibes.anla.my.id/"
