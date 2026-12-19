#!/usr/bin/env bash
# Arma la página para GitHub Pages en _site/ a partir de public/.
#   scripts/build-pages.sh <dirección https de la API> [ruta base, por defecto /<repo>/]
set -euo pipefail
API_URL="${1:?falta la dirección de la API}"
BASE="${2:-/${GITHUB_REPOSITORY#*/}/}"
VER="$(git rev-parse --short HEAD 2>/dev/null || date +%s)"
API_ORIGIN="$(sed -E 's#^(https://[^/]+).*#\1#' <<<"$API_URL")"

rm -rf _site && cp -r public _site
cd _site
CSP="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://avatars.githubusercontent.com; connect-src 'self' $API_ORIGIN https://*.trycloudflare.com; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; object-src 'none'"

# Rutas absolutas → dentro de la ruta base de Pages; app.js y styles.css con versión.
sed -i -E \
	-e "s#(src|href)=\"/#\1=\"${BASE}#g" \
	-e "s#${BASE}app\.js\"#${BASE}app.js?v=${VER}\"#" \
	-e "s#${BASE}styles\.css\"#${BASE}styles.css?v=${VER}\"#" \
	-e "s#${BASE}icons\.js\"#${BASE}icons.js?v=${VER}\"#" \
	-e "s#${BASE}learn\.js\"#${BASE}learn.js?v=${VER}\"#" \
	-e "s#${BASE}parse\.js\"#${BASE}parse.js?v=${VER}\"#" \
	-e "s#<meta charset=\"utf-8\">#<meta charset=\"utf-8\">\n<meta http-equiv=\"Content-Security-Policy\" content=\"${CSP}\">#I" \
	index.html
grep -q 'Content-Security-Policy' index.html || { echo "no se pudo poner la CSP en index.html" >&2; exit 1; }
sed -i -E "s#\": \"/#\": \"${BASE}#g" manifest.webmanifest
# Íconos, manifiesto y service worker con la versión: cada publicación obliga a todos a bajar lo nuevo.
sed -i -E "s#(href|src)=\"(${BASE}(icons/[^\"?]+|manifest\.webmanifest))\"#\1=\"\2?v=${VER}\"#g" index.html 404.html 2>/dev/null || true
sed -i -E "s#\"src\": \"(${BASE}icons/[^\"?]+)\"#\"src\": \"\1?v=${VER}\"#g" manifest.webmanifest
sed -i -E "s#const VERSION = '(m[cp])-[^']*'#const VERSION = '\1-${VER}'#" sw.js
WEB_SHA="$(git rev-parse HEAD 2>/dev/null || true)"
WEB_DATE="$(git log -1 --format=%cs 2>/dev/null || date +%F)"
printf '{ "api": "%s", "web": "%s", "webFecha": "%s" }\n' "$API_URL" "$WEB_SHA" "$WEB_DATE" > config.json
cp index.html 404.html
touch .nojekyll
echo "Página lista en _site (API: $API_URL, base: $BASE)"
