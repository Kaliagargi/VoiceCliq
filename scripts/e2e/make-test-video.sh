#!/usr/bin/env bash
# Builds a 24-second synthetic "lesson" with an equation slide and a line graph drawn on screen
# and a tone track standing in for narration. Everything is generated locally (no licensing issues).
set -euo pipefail
out="${1:-test-lesson.mp4}"
ffmpeg -v error -y \
  -f lavfi -i "color=c=white:s=640x360:r=15:d=24" \
  -f lavfi -i "sine=frequency=330:duration=24" \
  -filter_complex "[0:v]drawtext=text='Velocity':x=40:y=30:fontsize=36:fontcolor=black:enable='lt(t,12)',\
drawtext=text='v = d / t':x=40:y=120:fontsize=48:fontcolor=navy:enable='between(t,2,12)',\
drawbox=x=60:y=60:w=4:h=260:color=black:t=fill:enable='gte(t,12)',\
drawbox=x=60:y=316:w=520:h=4:color=black:t=fill:enable='gte(t,12)',\
drawtext=text='time (s)':x=480:y=326:fontsize=20:fontcolor=black:enable='gte(t,12)',\
drawtext=text='distance (m)':x=70:y=40:fontsize=20:fontcolor=black:enable='gte(t,12)',\
drawtext=text='/':x=200:y=150:fontsize=200:fontcolor=red:enable='gte(t,13)'[v]" \
  -map "[v]" -map 1:a -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "$out"
echo "$out"
