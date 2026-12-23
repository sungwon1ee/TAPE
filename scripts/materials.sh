#!/bin/sh
# Regenerate the checked-in WebPs with libwebp's cwebp. The original scans are CC0.
set -eu
cd "$(dirname "$0")/.."
mkdir -p src/materials
encode() {
  cwebp -quiet -m 6 -sharp_yuv -resize "$3" "$3" -q "$4" "public/materials/$1.jpg" -o "src/materials/$2.webp"
}

encode beige_wall_001-color  wall-color  1024 91
encode beige_wall_001-normal wall-normal 1024 82
encode beige_wall_001-rough  wall-rough  1024 76
encode oak_veneer_01-color   oak-color   2048 87
encode oak_veneer_01-normal  oak-normal  1536 91
encode oak_veneer_01-rough   oak-rough   1024 84
encode oak_veneer_01-color   oak-mobile-color  1536 87
encode oak_veneer_01-normal  oak-mobile-normal 1024 91
encode oak_veneer_01-rough   oak-mobile-rough  1024 76
