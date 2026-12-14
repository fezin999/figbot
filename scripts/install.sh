#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
if (( EUID == 0 )); then
  echo 'Execute como seu usuário, sem sudo.' >&2
  exit 1
fi
for tool in node npm flock; do
  if ! command -v "$tool" >/dev/null; then
    echo "Falta $tool no PATH. Instale Node.js >= 24, npm e util-linux (ex.: no Arch: sudo pacman -S --needed nodejs-lts-krypton npm util-linux)." >&2
    exit 1
  fi
done
if ! node -e 'process.exit(Number(Number(process.versions.node.split(".")[0]) < 24))'; then
  echo 'Selecione o Node.js 24 LTS ou superior no PATH (ex.: no Arch: nodejs-lts-krypton ou nodejs).' >&2
  exit 1
fi
for tool in ffmpeg ffprobe; do
  if ! command -v "$tool" >/dev/null; then
    echo 'Aviso: ffmpeg/ffprobe não encontrado. Figurinhas animadas exigem FFmpeg com libwebp_anim (ex.: no Arch: sudo pacman -S --needed ffmpeg).'
    break
  fi
done
node_path=$(command -v node)
bin="$HOME/.local/bin"
lib="$HOME/.local/lib/figbot"
mkdir -p -- "$bin" "$lib"
exec 9>"$lib/install.lock"
flock -n 9 || { echo 'Outra instalação em andamento.' >&2; exit 1; }
if [[ -e "$bin/figbot" || -L "$bin/figbot" ]]; then
  if [[ -L "$bin/figbot" ]] || ! grep -Fxq '# FigBot user launcher' "$bin/figbot"; then
    echo "Já existe outro executável em $bin/figbot." >&2
    exit 1
  fi
fi
stage=$(mktemp -d "$lib/release-XXXXXXXX")
launcher=$(mktemp "$bin/.figbot-XXXXXXXX")
cleanup() {
  rm -f -- "$launcher"
  if [[ -n "$stage" ]]; then rm -rf -- "$stage"; fi
}
trap cleanup EXIT
printf 'FigBot · %s · %s · %s\n' "$(uname -m)" "$(node --version)" "${SHELL:-shell desconhecido}"
npm ci --no-fund --ignore-scripts
npm run typecheck
npm run lint
npm test
npm run build
cp -R dist package.json package-lock.json "$stage/"
npm ci --prefix "$stage" --omit=dev --no-fund --ignore-scripts
"$node_path" "$stage/dist/main.js" --version
{
  echo '#!/usr/bin/env bash'
  echo '# FigBot user launcher'
  printf 'exec %q %q "$@"\n' "$node_path" "$stage/dist/main.js"
} > "$launcher"
chmod 700 "$launcher"
mv -fT -- "$launcher" "$bin/figbot"
installed="$stage"
stage=''
for old in "$lib"/release-????????; do
  if [[ "$old" != "$installed" && -f "$old/dist/main.js" && -f "$old/package.json" ]] &&
     grep -Eq '"name": *"figbot"' "$old/package.json"; then
    rm -rf -- "$old"
  fi
done
case ":${PATH}:" in
  *":$bin:"*) echo 'Abra figbot e selecione Conexão WhatsApp ou execute figbot login.' ;;
  *) echo "Inclua $bin no PATH ou execute $bin/figbot." ;;
esac
