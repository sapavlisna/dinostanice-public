#!/bin/sh
# Tajný odkaz televize z /etc/dino-stream.env do nginx: /stream/<token>/… vede na /stream/…
# a adresa pro QR kód ve streamu: PUBLIC_HOST odtamtud, jinak jméno z Tailscale, jinak místní síť.
set -e
. /etc/dino-stream.env
TOKEN=${SCENE_URL##*/}
case "$TOKEN" in ''|*[!A-Za-z0-9_-]*) echo "v /etc/dino-stream.env chybí odkaz televize" >&2; exit 1;; esac
umask 077
printf 'rewrite ^/stream/%s(/.*)?$ /stream$1 last;\n' "$TOKEN" > /etc/nginx/dino-token.conf
umask 022
HOST=${PUBLIC_HOST:-$(tailscale status --json 2>/dev/null | sed -n 's/^ *"DNSName": *"\(.*\)\.",*$/\1/p' | head -1)}
PROTO=https
[ -n "$HOST" ] || { HOST=$(hostname -I | cut -d' ' -f1); PROTO=http; }
printf 'proxy_set_header Host %s;\nproxy_set_header X-Forwarded-Proto %s;\n' "$HOST" "$PROTO" > /etc/nginx/dino-host.conf
