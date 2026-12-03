#!/usr/bin/env bash
# Regenerates the README's media: the sets as tiled stills and the crits as one animated AVIF, at twice the display
# size for retina screens. Needs cwebp (brew install webp) and ffmpeg with libsvtav1 (brew install ffmpeg).
set -euo pipefail
cd "$(dirname "$0")/.."

sets='--still --captions --transparent --size 150x150 --closeup 0.34 --scale 2'

bun forge clip fenwick-dunamancy fenwick-midnight-glass fenwick-firebrand elandar-gale yashid-codex \
  marxim-oni-bane legoless-starlit yashid-pearl legoless-moonstone baptiste-gryphons-gold \
  --cols 5 $sets --out media/sets.webp

bun forge clip damage-acid damage-frost damage-fire damage-lightning \
  damage-necrotic damage-force damage-radiant damage-psychic \
  --cols 4 $sets --out media/damage.webp

bun forge clip fenwick-dunamancy marxim-oni-bane legoless-starlit fenwick-firebrand \
  --cols 2 --effect crit --size 400x300 --closeup 1 --fps 24 --scale 2 --out media/crits.avif
