#!/usr/bin/env bash
# Lee del servidor del panel la dirección https del túnel (data/tunel.txt).
# Espera hasta PTERO_WAIT segundos (por defecto 0) a que exista. Imprime la dirección o nada.
set -uo pipefail
: "${PTERO_URL:?falta PTERO_URL}" "${PTERO_API_KEY:?falta PTERO_API_KEY}" "${PTERO_SERVER:?falta PTERO_SERVER}"
API="${PTERO_URL%/}/api/client/servers/${PTERO_SERVER}"
H=(-H "Authorization: Bearer $PTERO_API_KEY" -H "Accept: application/json")
FILE="%2Fdata%2Ftunel.txt"

read_url() {
	local body
	body="$(curl -fsS "${H[@]}" "$API/files/contents?file=$FILE" 2>/dev/null)" || body=""
	if [ -z "$body" ]; then # Calagopus u otros: enlace firmado de descarga
		local dl
		dl="$(curl -fsS "${H[@]}" "$API/files/download?file=$FILE" 2>/dev/null | jq -r '.attributes.url // .url // empty' 2>/dev/null)"
		[ -n "$dl" ] && body="$(curl -fsS "$dl" 2>/dev/null)"
	fi
	grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' <<<"$body" | head -1
}

end=$(( $(date +%s) + ${PTERO_WAIT:-0} ))
while :; do
	u="$(read_url)"
	if [ -n "$u" ]; then echo "$u"; exit 0; fi
	[ "$(date +%s)" -ge "$end" ] && exit 0
	sleep 5
done
