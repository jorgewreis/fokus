#!/usr/bin/env bash
# Monta o artefato autocontido do law-api + law-web para publicar no VPS sem
# compilar nem instalar dependências lá (o VPS tem 1 vCPU e serve o site da Vara).
#
# Uso: scripts/deploy/build-law-bundle.sh <diretório de saída>
# Variáveis de build do law-web (fixadas no bundle do Next):
#   NEXT_PUBLIC_LAW_API_BASE_URL  ex.: /api (mesma origem, via proxy do nginx)
#   LAW_WEB_FRAME_ANCESTORS       origens que podem embutir o módulo, separadas por espaço
set -euo pipefail

out="${1:?informe o diretório de saída}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

rm -rf -- "$out"
mkdir -p "$out/api" "$out/web"

# API: um único módulo ESM por ponto de entrada; dependências de npm ficam externas.
npx esbuild apps/law-api/src/server.ts --bundle --platform=node --format=esm --target=node22 \
  --packages=external --outfile="$out/api/server.mjs"
npx esbuild apps/law-api/scripts/migrate.ts --bundle --platform=node --format=esm --target=node22 \
  --packages=external --outfile="$out/api/migrate.mjs"
# Carga inicial da Vara (REI-693): roda no servidor com o arquivo preparado; ver deploy/law-dev/carga-inicial.md.
npx esbuild apps/law-api/scripts/initial-load.ts --bundle --platform=node --format=esm --target=node22 \
  --packages=external --outfile="$out/api/initial-load.mjs"
cp -R apps/law-api/database "$out/api/database"

node --input-type=module -e '
  import { readFileSync, writeFileSync } from "node:fs";
  const source = JSON.parse(readFileSync("apps/law-api/package.json", "utf8"));
  const dependencies = Object.fromEntries(Object.entries(source.dependencies).filter(([name]) => !name.startsWith("@fokus/")));
  writeFileSync(process.argv[1], JSON.stringify({ name: "law-api-bundle", private: true, type: "module", dependencies }, null, 2));
' "$out/api/package.json"
(cd "$out/api" && npm install --omit=dev --ignore-scripts --no-audit --no-fund --no-package-lock)
mkdir -p "$out/api/node_modules/@fokus"
cp -R packages/auth "$out/api/node_modules/@fokus/auth"
cp -R packages/contracts "$out/api/node_modules/@fokus/contracts"

# WEB: saída standalone do Next (servidor + dependências rastreadas) e assets estáticos.
LAW_WEB_STANDALONE=true npm run build:law-web
cp -R apps/law-web/.next/standalone/. "$out/web/"
mkdir -p "$out/web/apps/law-web/.next"
cp -R apps/law-web/.next/static "$out/web/apps/law-web/.next/static"
if [ -d apps/law-web/public ]; then cp -R apps/law-web/public "$out/web/apps/law-web/public"; fi

# O cwd do PM2 é a raiz do app standalone. Sem o BUILD_ID (oculto dentro de .next),
# `server.js` sobe e encerra em loop com "Could not find a production build".
test -s "$out/web/apps/law-web/.next/BUILD_ID" || {
  echo "Bundle Law incompleto: falta o BUILD_ID do Next em web/apps/law-web/.next." >&2
  exit 1
}
test -f "$out/web/apps/law-web/server.js" || {
  echo "Bundle Law incompleto: falta web/apps/law-web/server.js." >&2
  exit 1
}

cp deploy/law-dev/ecosystem.config.cjs "$out/ecosystem.config.cjs"
# Em produção a fonte chega como pacote (git archive), sem .git: a versão vem de LAW_RELEASE_SHA.
revision="${LAW_RELEASE_SHA:-$(git rev-parse HEAD)}"
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { echo "Versão da release inválida: informe LAW_RELEASE_SHA (SHA completo)." >&2; exit 1; }
printf '%s\n' "$revision" > "$out/REVISION"
echo "Bundle pronto em $out"
