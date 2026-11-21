#!/usr/bin/env bash
# Gera os PDFs de onboarding em docs/onboarding/ a partir dos HTML desta pasta.
# Requer Google Chrome ou Chromium. Uso: bash scripts/onboarding-pdf/build.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../../docs/onboarding"
mkdir -p "$out"

chrome="${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser || true)}"
if [ -z "$chrome" ]; then
  echo "Chrome/Chromium não encontrado. Defina CHROME=/caminho/do/chrome." >&2
  exit 1
fi

build() {
  local src="$1" dest="$2"
  rm -f "$out/$dest"
  # O Chrome headless às vezes não encerra depois de gravar o PDF; o timeout evita travar o script.
  timeout 30 "$chrome" --headless=new --disable-gpu --no-sandbox \
    --user-data-dir="$(mktemp -d)" --no-pdf-header-footer \
    --print-to-pdf="$out/$dest" "file://$here/$src" >/dev/null 2>&1 || true
  if [ ! -s "$out/$dest" ]; then
    echo "Falha ao gerar $dest" >&2
    exit 1
  fi
  echo "→ docs/onboarding/$dest"
}

build dono-do-sistema.html "ArenaOps - Manual do dono do sistema.pdf"
build dono-da-arena.html "ArenaOps - Guia do dono da arena.pdf"
build gerente.html "ArenaOps - Guia do gerente.pdf"
