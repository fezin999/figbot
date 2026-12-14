#!/usr/bin/env bash
set -euo pipefail
umask 077
if (( EUID == 0 )); then echo 'Execute como seu usuário, sem sudo.' >&2; exit 1; fi
if (( $# > 1 )) || [[ -n "${1:-}" && "$1" != --purge ]]; then
  echo 'Uso: scripts/uninstall.sh [--purge]' >&2
  exit 2
fi
bin="$HOME/.local/bin/figbot"
lib="$HOME/.local/lib/figbot"
data="${XDG_DATA_HOME:-$HOME/.local/share}/figbot"
if [[ -d "$lib" ]]; then
  exec 9>"$lib/install.lock"
  flock -n 9 || { echo 'Outra instalação em andamento.' >&2; exit 1; }
fi
if [[ -d "$data" ]]; then
  exec 8>"$data/session.lock"
  flock -n 8 || { echo 'Encerre o FigBot antes de remover.' >&2; exit 1; }
  exec 7>"$data/background.lock"
  flock -n 7 || { echo 'A instalação de remoção de fundo está em curso.' >&2; exit 1; }
fi
if [[ "${1:-}" == --purge ]]; then
  echo 'Isso apaga sessão, configurações, modelo, logs e cache. Para desvincular no WhatsApp, use figbot logout primeiro.'
  read -r -p 'Digite apagar para confirmar: ' confirmation
  [[ "$confirmation" == apagar ]] || exit 1
  for dir in "$data" "${XDG_CONFIG_HOME:-$HOME/.config}/figbot" \
    "${XDG_STATE_HOME:-$HOME/.local/state}/figbot" "${XDG_CACHE_HOME:-$HOME/.cache}/figbot" \
    "${XDG_RUNTIME_DIR:-$HOME/.local/state}/figbot"; do
    [[ "$dir" == /*/figbot && ! -L "$dir" ]] || { echo 'Diretório XDG inválido.' >&2; exit 1; }
    rm -rf -- "$dir"
  done
fi
if [[ -f "$bin" && ! -L "$bin" ]] && grep -Fxq '# FigBot user launcher' "$bin"; then rm -- "$bin"; fi
for release in "$lib"/release-????????; do
  if [[ -f "$release/dist/main.js" && -f "$release/package.json" ]] && grep -Eq '"name": *"figbot"' "$release/package.json"; then
    rm -rf -- "$release"
  fi
done
rm -f -- "$lib/install.lock"
rmdir --ignore-fail-on-non-empty "$lib" 2>/dev/null || true
echo 'FigBot removido.'
