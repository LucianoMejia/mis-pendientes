#!/usr/bin/env bash
# Sube el ejecutable nuevo al servidor de Pterodactyl o Calagopus (misma API de cliente) y lo reinicia.
# Lo usa el workflow de GitHub. Mismo método que DraftMC.
#
#   deploy/pterodactyl.sh <archivo>
#
# Variables:
#   PTERO_URL       URL del panel, p. ej. https://game.luxurynodes.com
#   PTERO_API_KEY   clave de API de cliente (Cuenta → API Credentials)
#   PTERO_SERVER    identificador corto del servidor (el de la URL del panel: /server/<id>)
#   PTERO_WAIT      segundos que se espera a que el panel lo marque "running" (por defecto 120)
set -euo pipefail

: "${PTERO_URL:?falta PTERO_URL}" "${PTERO_API_KEY:?falta PTERO_API_KEY}" "${PTERO_SERVER:?falta PTERO_SERVER}"
FILE="${1:?uso: pterodactyl.sh <archivo>}"
API="${PTERO_URL%/}/api/client/servers/${PTERO_SERVER}"

api() { # método ruta [json]
	curl -fsS -X "$1" "$API$2" \
		-H "Authorization: Bearer $PTERO_API_KEY" -H "Accept: application/json" -H "Content-Type: application/json" \
		${3:+--data "$3"}
}

# Pterodactyl responde {attributes:{current_state}}; Calagopus, {resources:{state}}.
state() { api GET /resources | jq -r '.attributes.current_state // .resources.state'; }
power() { api POST /power "{\"signal\":\"$1\"}" > /dev/null; }
wait_state() { # estado segundos
	for _ in $(seq "$2"); do
		[ "$(state)" = "$1" ] && return 0
		sleep 1
	done
	return 1
}

echo "Servidor $PTERO_SERVER: $(state)"

# Se sube como "mis-pendientes.new": al arrancar, el egg lo pone en el lugar de "mis-pendientes" y le da permiso de ejecución.
cp "$FILE" mis-pendientes.new
url="$(api GET /files/upload | jq -r '.attributes.url // .url')"
echo "Subiendo el ejecutable…"
curl -fsS -X POST "$url&directory=%2F" -F "files=@mis-pendientes.new" > /dev/null

# Ajustes que maneja el despliegue (GitHub Pages y túnel https). El .env propio del servidor no se toca.
if [ -n "${DEPLOY_ENV:-}" ]; then
	printf '%s\n' "$DEPLOY_ENV" > deploy.env
	url="$(api GET /files/upload | jq -r '.attributes.url // .url')"
	curl -fsS -X POST "$url&directory=%2F" -F "files=@deploy.env" > /dev/null
	echo "Ajustes de despliegue actualizados (deploy.env)"
fi

echo "Reiniciando…"
power restart
WAIT="${PTERO_WAIT:-120}"
sleep 3
if wait_state running "$WAIT"; then echo "Servidor en marcha con la versión nueva"; else echo "::warning::El servidor está en $(state); míralo en el panel"; fi
