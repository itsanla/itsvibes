#!/bin/bash
# Membangun APK uji itsvibes (development build, package id.anla.itsvibes.dev). Cukup sekali: kode JS
# dimuat dari Metro (deploy/dev-metro.sh) lewat https://dev-itsvibes.anla.my.id, jadi build ulang hanya
# perlu kalau bagian native berubah (library native baru, modules/itsvibes-notifier, app.json).
set -euo pipefail
SRC=/Data_A/project/personal/itsvibes
WORK=$HOME/.cache/itsvibes-build-dev
export ANDROID_HOME=$HOME/Android/Sdk JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export PATH=$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH
export APP_VARIANT=dev

mkdir -p $WORK
rsync -a --delete --exclude /node_modules --exclude /android --exclude /.expo $SRC/app/ $WORK/app/
rsync -a --delete $SRC/shared/ $WORK/shared/
cd $WORK/app
npm install --no-audit --no-fund --loglevel=error
npx expo prebuild --platform android --clean --no-install
cd android
./gradlew assembleDebug --no-daemon -PreactNativeArchitectures=arm64-v8a "$@"

source "$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)/paths.sh"
OUT=$IV_STATE/apk
mkdir -p $OUT
cp app/build/outputs/apk/debug/app-debug.apk $OUT/itsvibes-dev.apk
echo "APK: $OUT/itsvibes-dev.apk ($(du -h $OUT/itsvibes-dev.apk | cut -f1))"
