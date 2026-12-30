#!/bin/sh
# Scéna v Chromiu; když spadne, pustí se znovu.
# ?lite=0: tenhle prohlížeč kreslí vždycky, i když má stanice vynucený stream (jinak by natáčel sám sebe).
TOKEN=${SCENE_URL##*/}
until curl -fs "http://127.0.0.1:8100/api/tv/$TOKEN" | sed 's/.*"s" *: *"\([^"]*\)".*/\1/' | tr -d '\n' > /run/stream/stanice && [ -s /run/stream/stanice ]; do sleep 2; done
while :; do
  rm -rf "$HOME/chrome/Singleton"*
  chromium --user-data-dir="$HOME/chrome" --ozone-platform=wayland --kiosk --lang=cs --no-first-run \
    --disable-background-networking --disable-component-update --disable-sync --disable-extensions \
    --disable-features=Translate,MediaRouter,OptimizationHints --password-store=basic --noerrdialogs \
    --ignore-gpu-blocklist --enable-gpu-rasterization --autoplay-policy=no-user-gesture-required \
    --force-device-scale-factor=1 "$SCENE_URL?lite=0"
  sleep 3
done
