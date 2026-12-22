#!/usr/bin/env bash
# Generates the sample audio used by tests/e2e.py (needs ffmpeg). Usage: bash tests/make_media.sh [outdir]
set -e
OUT=${1:-tests/media}; mkdir -p "$OUT"
ffmpeg -loglevel error -y -f lavfi -i "color=c=0x8b5cf6:s=64x64:d=1" -frames:v 1 "$OUT/cover.png"
ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=440:duration=8" -i "$OUT/cover.png" -map 0 -map 1 -c:a libmp3lame -b:a 128k -c:v png -id3v2_version 3 \
  -metadata title="Like That" -metadata artist="Doja Cat" -metadata album="Test Album" -metadata:s:v title="Album cover" -metadata:s:v comment="Cover (front)" -ac 2 "$OUT/a.mp3"
ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=660:duration=8" -c:a libmp3lame -b:a 128k -id3v2_version 3 -metadata title="APT" -metadata artist="Rosé" -metadata album="Rosie" -ac 2 "$OUT/b.mp3"
ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=330:duration=8" -ac 2 "$OUT/c.wav"
head -c 40000 /dev/urandom > "$OUT/bad.mp3"
printf 'this is not audio' > "$OUT/notes.txt"
# A file with an audio extension whose bytes are a PNG (corrupted/mislabelled)
cp "$OUT/cover.png" "$OUT/fake.wav"
# v4.7 karaoke test mix: centred 1 kHz "voice" + side-only 300 Hz instrument (L = +, R = -) + centred 60 Hz bass
ffmpeg -loglevel error -y -f lavfi -i "aevalsrc=0.3*sin(2*PI*1000*t)+0.3*sin(2*PI*300*t)+0.3*sin(2*PI*60*t)|0.3*sin(2*PI*1000*t)-0.3*sin(2*PI*300*t)+0.3*sin(2*PI*60*t):s=48000:d=12" -c:a pcm_s16le "$OUT/ks.wav"
echo "media written to $OUT"
