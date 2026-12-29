#!/usr/bin/env bash
# Renders public/brand/argus-email.png (near-black glyph, transparent) into the
# opaque Home Screen icons under public/icons/: a light glyph on the 171717
# tile the notice-board PWA used (now apps/ops-hub-web). iOS fills transparent icons with black,
# which hides the dark glyph. Run after changing the brand PNG. Needs ImageMagick.
set -euo pipefail

cd "$(dirname "$0")/.."
source_png=public/brand/argus-email.png
out=public/icons
tile="#"171717
glyph=#fafafa
mkdir -p "$out"

# render <file> <size> <glyph share of the tile, percent>
render() {
  local file=$1 size=$2 share=$3
  local glyph_px=$((size * share / 100))
  convert "$source_png" -trim +repage \
    -fill "$glyph" -colorize 100 \
    -resize "${glyph_px}x${glyph_px}" \
    -background "$tile" -gravity center -extent "${size}x${size}" \
    -alpha remove -alpha off -define png:color-type=2 \
    "$out/$file"
  echo "wrote $out/$file"
}

render apple-touch-icon.png 180 62
render icon-192.png 192 62
render icon-512.png 512 62
# Maskable icons keep their content inside the central 80% safe circle.
render icon-maskable-512.png 512 50
