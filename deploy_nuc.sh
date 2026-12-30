#!/bin/sh
# Nasadí aktuální kód do kontejneru na domácím Proxmoxu: nahraje ho, vymění a restartuje služby.
# V .env: DINO_NUC_HOST=root@<adresa Proxmoxu>, DINO_NUC_CT=<číslo kontejneru>
# Úlovky, archiv, koš a nastavení (data/catch, trash, rejected, config) nechává být.
cd "$(dirname "$0")" || exit 1
from_env() { sed -n "s/^$1=//p" .env 2>/dev/null | tail -1 | tr -d '\r"'; }
NUC=${DINO_NUC_HOST:-$(from_env DINO_NUC_HOST)}
CT=${DINO_NUC_CT:-$(from_env DINO_NUC_CT)}
[ -n "$NUC" ] && [ -n "$CT" ] || { echo "V .env chybí DINO_NUC_HOST nebo DINO_NUC_CT" >&2; exit 1; }
mkdir -p tmp/nuc
tar czf tmp/nuc/app.tar.gz --exclude=__pycache__ --exclude='scenes/*/modely' \
    server.py requirements.txt CREDITS.md dinostanice web scenes tools stream \
    data/linework data/models3d data/models_src data/shapes3d data/templates \
    $(ls -d data/motions 2>/dev/null) || exit 1
scp -q tmp/nuc/app.tar.gz $NUC:/tmp/dinostanice.tar.gz || exit 1
ssh $NUC "pct push $CT /tmp/dinostanice.tar.gz /root/app.tar.gz && rm -f /tmp/dinostanice.tar.gz && pct exec $CT -- sh -c '
set -e
rm -rf /opt/dinostanice.new && mkdir -p /opt/dinostanice.new /opt/dinostanice/data
tar xzf /root/app.tar.gz --no-same-owner -C /opt/dinostanice.new && rm /root/app.tar.gz
[ -d /opt/dinostanice-venv ] || python3 -m venv /opt/dinostanice-venv
/opt/dinostanice-venv/bin/pip install -q --disable-pip-version-check -r /opt/dinostanice.new/requirements.txt
cd /opt/dinostanice.new && /opt/dinostanice-venv/bin/python -m compileall -q server.py dinostanice
cd /opt/dinostanice
for x in server.py requirements.txt CREDITS.md dinostanice web scenes tools \$(cd ../dinostanice.new && ls -d data/*); do
  rm -rf \"./\$x\" && mv \"../dinostanice.new/\$x\" \"./\$x\"
done
rm -rf /opt/stream && mv /opt/dinostanice.new/stream /opt/stream
sed -i "s/\r\$//" /opt/stream/* && chmod 755 /opt/stream/*.sh
mkdir -p /etc/chromium/policies/managed && cp /opt/stream/chromium.json /etc/chromium/policies/managed/dino.json
cp /opt/stream/nginx.conf /etc/nginx/sites-available/default && cp /opt/stream/dino-*.service /etc/systemd/system/
sh /opt/stream/token.sh && nginx -t -q
rm -rf /opt/dinostanice.new
systemctl daemon-reload
systemctl restart dinostanice dino-scena dino-video && systemctl reload nginx
for i in 1 2 3 4 5 6 7 8 9 10; do curl -fs -o /dev/null http://127.0.0.1:8100/api/scenes && echo OK && exit 0; sleep 1; done
journalctl -u dinostanice -n 20 --no-pager; exit 1
'"
