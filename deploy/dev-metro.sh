#!/bin/bash
# Metro untuk APK uji (deploy/build-dev-apk.sh): kode JS di app/ dimuat langsung ke HP dan setiap perubahan
# masuk lewat Fast Refresh, tanpa build. Metro hanya mendengar 127.0.0.1:6702; Traefik (Docker) menjangkaunya
# lewat penerus TCP di 10.0.1.1:6701 (https://dev-itsvibes.anla.my.id). Endpoint yang membuka editor atau
# debugger ditutup di rute Traefik (/data/coolify/proxy/dynamic/proxy-dev-itsvibes-anla-my-id.yaml).
set -euo pipefail
cd /Data_A/project/personal/itsvibes/app
export APP_VARIANT=dev EXPO_PACKAGER_PROXY_URL=https://dev-itsvibes.anla.my.id

node -e '
const net = require("net")
net.createServer(c => {
  const u = net.connect(6702, "127.0.0.1")
  c.pipe(u).pipe(c)
  c.on("error", () => u.destroy())
  u.on("error", () => c.destroy())
}).listen(6701, "10.0.1.1")' &
npx expo start --dev-client --host localhost --port 6702 &
# salah satu mati = service gagal, lalu systemd menyalakan ulang keduanya
wait -n
exit 1
