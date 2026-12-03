# Lokasi data itsvibes untuk skrip deploy (di-source). Sama dengan server/src/paths.ts:
# ITSVIBES_HOME (bawaan ~/.itsvibes) berisi config/ dan state/; sebelum server dijalankan ulang sejak migrasi, lokasi lama dipakai.
IV_HOME=${ITSVIBES_HOME:-$HOME/.itsvibes}
if [[ -d $IV_HOME ]]; then
  IV_CONFIG=${ITSVIBES_CONFIG:-$IV_HOME/config}; IV_STATE=${ITSVIBES_STATE:-$IV_HOME/state}
else
  IV_CONFIG=${ITSVIBES_CONFIG:-$HOME/.config/itsvibes}; IV_STATE=${ITSVIBES_STATE:-$HOME/.local/state/itsvibes}
fi
