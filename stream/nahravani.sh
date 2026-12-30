#!/bin/sh
# Obraz neviditelného monitoru zakóduje grafika do H.264 a ffmpeg ho jen naseká na HLS.
OUT=/run/stream/live
mkdir -p "$OUT"
while [ ! -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]; do sleep 1; done
rm -f "$OUT"/*
wf-recorder -y -D -r 30 -c h264_vaapi -d /dev/dri/renderD128 -b 0 -F scale_vaapi=format=nv12:out_range=tv \
    -p b=4500000 -p maxrate=5500000 -p g=60 -p profile=100 -m mpegts -f /dev/fd/3 3>&1 >/dev/null </dev/null |
  ffmpeg -hide_banner -loglevel warning -fflags +genpts+nobuffer -f mpegts -i pipe:0 -c copy -f hls \
    -hls_time 2 -hls_list_size 8 -hls_delete_threshold 4 \
    -hls_flags delete_segments+independent_segments+omit_endlist+temp_file \
    -hls_segment_filename "$OUT/%d.ts" "$OUT/live.m3u8"
