#!/bin/sh
# Prepara la instalación en este equipo (Mac o Linux; la versión para Windows llega en la etapa 2).
#
#   ./setup.sh               detecta la IP de este equipo en el Wi-Fi
#   ./setup.sh 192.168.1.50  usa esa IP
#
# La primera vez genera las claves del local en deploy/.env. Después solo actualiza las
# direcciones (si cambió la IP): las claves nunca se regeneran, porque hacerlo dejaría la base de
# datos inaccesible o invalidaría el segundo factor de todas las cuentas.
set -eu
cd "$(dirname "$0")"

ip="${1:-}"
if [ -z "$ip" ]; then
  ip="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || true)"
fi
if ! printf '%s' "$ip" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}$'; then
  echo "No se pudo detectar la IP de este equipo. Indícala así: ./setup.sh 192.168.1.50" >&2
  exit 1
fi

sites="https://$ip, https://localhost"
origins="https://$ip,https://localhost"

if [ ! -f .env ]; then
  command -v openssl >/dev/null || { echo "Falta openssl para generar las claves." >&2; exit 1; }
  umask 077
  {
    echo "# Generado por setup.sh el $(date '+%Y-%m-%d %H:%M'). No lo compartas ni lo subas a git."
    echo "# No cambies POSTGRES_PASSWORD ni MFA_ENCRYPTION_KEY: ver .env.example."
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
    echo "MFA_ENCRYPTION_KEY=$(openssl rand -base64 48 | tr -d '\n')"
    echo "LOCAL_IP=$ip"
    echo "SITE_ADDRESSES=$sites"
    echo "WEB_ORIGINS=$origins"
  } > .env
  echo "Listo: claves del local generadas en deploy/.env"
else
  tmp="$(mktemp)"
  grep -v '^LOCAL_IP=\|^SITE_ADDRESSES=\|^WEB_ORIGINS=' .env > "$tmp"
  printf 'LOCAL_IP=%s\nSITE_ADDRESSES=%s\nWEB_ORIGINS=%s\n' "$ip" "$sites" "$origins" >> "$tmp"
  cat "$tmp" > .env
  rm -f "$tmp"
  echo "Direcciones actualizadas en deploy/.env (las claves no se tocaron)."
fi

echo ""
echo "Dirección del sistema:   https://$ip"
echo "Página del certificado:  http://$ip/certificado"
echo ""
echo "Siguiente paso (en esta carpeta):  docker compose up -d --build"
echo "Si el sistema ya estaba corriendo:  docker compose up -d --force-recreate caddy api"
