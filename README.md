# Dice Forge

Preview, roll and export custom 3D dice: d4, d6, d8, d10, d12, d20 and percentile (d100 + d10).

- **Visualizer** (`docs/`, served by GitHub Pages): three.js + cannon-es, no build step.
  - Fixed camera: drag a die to spin it, pinch or scroll to zoom.
  - **Roll** throws every die in the pool with physics. In roll mode you can also grab a die and flick it.
  - URL parameters: `?theme=<id>`, `?themeUrl=<path to theme json>`, `?dice=d20,d20,d%`, `?mode=roll`, `?ui=0`, `?spin=0`.
- **Export to Foundry VTT – Dice So Nice!**: *Download Dice So Nice! module* produces a ready-to-install
  Foundry module zip (`module.json`, `scripts/dice.js`, PNG labels / emissive maps / texture).
  Unzip it into `Data/modules/`, enable it, then pick the dice preset in Dice So Nice settings.
- **Theme format**: see [`docs/themes/SCHEMA.md`](docs/themes/SCHEMA.md).
- **Claude skill**: `.claude/skills/dice-designer` designs themes from a character description and renders previews.

## Local preview / screenshots

```bash
python3 -m http.server -d docs 8000      # open http://localhost:8000
node tools/preview.mjs --theme docs/themes/party/marxim.json --out shot.png   # needs playwright
```

## Installing in Foundry from a link

The Foundry modules (one per theme, plus the combined party pack `puck-offs-dice`) are published as
[GitHub release](https://github.com/hugodelahousse/dice/releases) assets, not committed:

```bash
node tools/publish-modules.mjs            # build into dist/foundry/ (ignored by git)
node tools/publish-modules.mjs --release  # …and publish them as a new release (needs gh with push access)
```

Each module's manifest URL is `https://github.com/hugodelahousse/dice/releases/latest/download/<module-id>.json`, so
Foundry picks up every new release on its own; the install page at https://hugodelahousse.github.io/dice/foundry/
lists them. In Foundry: Setup → Add-on Modules → Install Module → paste the manifest URL. Versions are date-based.

`docs/foundry/<module-id>/module.json` are one-time redirects for installs made before the move to releases:
they point those installs at the release manifests. They can be deleted once everyone has updated.

## Tools

- `tools/preview.mjs`: screenshots and effect filmstrips with the real renderer.
- `tools/test-roundtrip.mjs`: exports every theme, loads each module back through the Dice So Nice compatibility layer.
- `tools/make-og.mjs`: rebuilds the share card (`docs/og-image.png`) from the current themes.
- `tools/build_party_themes.py`, `tools/party_textures.py`: generate the party themes and their textures.
- `tools/make_fist.py`, `tools/make_ferret.py`: sculpt the effect models in `docs/models/`.
- `tools/dsn-harness/`: runs effects inside Dice So Nice's own renderer, outside Foundry.
