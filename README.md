# Dice Forge

A tool for designing custom 3D dice (d4, d6, d8, d10, d12, d20 and percentile) and their animations, built so
an agent can iterate quickly: a CLI that renders with the real renderer, an online previewer to share results,
and a Foundry VTT (Dice So Nice!) exporter so every design is playable at the table.

- **CLI** (`tools/forge.mjs`, `npm run forge -- <command>`): render, compare variants, film effects, check, export
  and share a theme. Run it with no arguments for the full usage.
  ```bash
  node tools/forge.mjs sheet yashid-pearl legoless-moonstone      # variants side by side
  node tools/forge.mjs film fenwick-midnight-glass --effect idle   # the fireworks inside, over time
  node tools/forge.mjs film marxim-oath --effect crit              # a crit set piece
  node tools/forge.mjs check docs/themes/party/marxim.json         # valid? exports? loads in Dice So Nice?
  node tools/forge.mjs link yashid-pearl                           # an online preview link with the theme inside
  ```
  It needs Playwright (`npm i playwright` and `npx playwright install chromium` if it isn't already there).
- **Online previewer** (`docs/`, GitHub Pages: https://hugodelahousse.github.io/dice/): spin, roll, play effects,
  download the Foundry module. It opens themes from the picker, from `forge link` URLs, from `?themeUrl=`, or
  dropped onto the page as a `.json`.
- **Theme format**: [`docs/themes/SCHEMA.md`](docs/themes/SCHEMA.md): colours, materials, fonts, textures, custom
  face art, glow, sculpted pieces (frames, inner light, fireworks), crit and fumble effects.
- **Claude skill**: `.claude/skills/dice-designer` is the design workflow for agents, built on the CLI.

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

- `tools/forge.mjs`: the CLI above. `tools/preview.mjs` is its lower-level screenshot driver (more knobs).
- `tools/test-roundtrip.mjs`: exports every theme, loads each module back through the Dice So Nice compatibility layer.
- `tools/make-og.mjs`: rebuilds the share card (`docs/og-image.png`) from the current themes.
- `tools/build_party_themes.py`, `tools/party_textures.py`: generate the party themes and their textures.
- `tools/make_fist.py`, `tools/make_ferret.py`: sculpt the effect models in `docs/models/`.
- `tools/dsn-harness/`: runs effects inside Dice So Nice's own renderer, outside Foundry.
