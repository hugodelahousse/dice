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
node tools/preview.mjs --theme docs/themes/obsidian-gold.json --out shot.png   # needs playwright
```

## Installing in Foundry from a link

`node tools/publish-modules.mjs` builds every theme's module plus the combined party pack (`puck-offs-dice`) into `docs/foundry/` with a manifest URL
(`https://hugodelahousse.github.io/dice/foundry/<module-id>/module.json`) and an install page at
`https://hugodelahousse.github.io/dice/foundry/`. In Foundry: Setup → Add-on Modules → Install Module → paste
the manifest URL. Re-run the script and push to publish updates (versions are date-based).
