#!/bin/sh
# Crea un certificato di prova la prima volta e quando sta per scadere: nel repository non ce ne sono.
# Per usarne uno vero, metti tls.crt e tls.key nel volume «certificati».
set -e
cartella=/etc/nginx/cert

if [ -s "$cartella/tls.key" ] && openssl x509 -checkend 86400 -noout -in "$cartella/tls.crt" >/dev/null 2>&1; then
  exit 0
fi

ospite=${BASE_URL#*://}
ospite=${ospite%%:*}
case "$ospite" in
  *[!0-9.]*) nome="DNS:$ospite" ;;
  *) nome="IP:$ospite" ;;
esac

mkdir -p "$cartella"
openssl req -x509 -nodes -days 825 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 \
  -subj "/CN=$ospite" -addext "subjectAltName=$nome,DNS:localhost" \
  -keyout "$cartella/tls.key" -out "$cartella/tls.crt" 2>/dev/null
chmod 600 "$cartella/tls.key"
echo "Certificato di prova creato per $ospite"
