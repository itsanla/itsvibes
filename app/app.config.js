// APP_VARIANT=dev: aplikasi uji (development build) yang memuat kode dari Metro di Bima, dipasang
// berdampingan dengan versi rilis karena package-nya berbeda. Lihat deploy/build-dev-apk.sh.
module.exports = ({ config }) =>
  process.env.APP_VARIANT === 'dev'
    ? { ...config, name: 'itsvibes dev', android: { ...config.android, package: 'id.anla.itsvibes.dev' } }
    : config
