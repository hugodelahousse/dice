# Dice Forge

A tool for designing custom 3D dice (d4, d6, d8, d10, d12, d20 and percentile) and their animations, built so
an agent can iterate quickly: a CLI that renders with the real renderer, an online previewer to share results,
and a Foundry VTT (Dice So Nice!) exporter so every design is playable at the table.

Every set is a die **made of** something, not a printed texture: a watch movement ticking inside violet glass, a
spellbook with an ember heart, a gust with leaves caught in it, vellum with gold edges, battered holy plate with real
fissures lit from inside, a slice of night sky.

<table>
<tr>
<td align="center"><img src="media/sets/fenwick-dunamancy.webp" width="150" alt="Fenwick, Dunamancy"><br><sub>Fenwick · Dunamancy</sub></td>
<td align="center"><img src="media/sets/fenwick-grimoire.webp" width="150" alt="Fenwick, Pyromancer's Grimoire"><br><sub>Fenwick · Grimoire</sub></td>
<td align="center"><img src="media/sets/fenwick-midnight-glass.webp" width="150" alt="Fenwick, Midnight Glass"><br><sub>Fenwick · Midnight Glass</sub></td>
<td align="center"><img src="media/sets/elandar-gale.webp" width="150" alt="Elandar, Gale"><br><sub>Elandar · Gale</sub></td>
<td align="center"><img src="media/sets/yashid-codex.webp" width="150" alt="Yashid, Codex"><br><sub>Yashid · Codex</sub></td>
</tr>
<tr>
<td align="center"><img src="media/sets/marxim-oni-bane.webp" width="150" alt="Marxim, Oni Bane"><br><sub>Marxim · Oni Bane</sub></td>
<td align="center"><img src="media/sets/legoless-starlit.webp" width="150" alt="Legoless, Starlit"><br><sub>Legoless · Starlit</sub></td>
<td align="center"><img src="media/sets/yashid-pearl.webp" width="150" alt="Yashid, Pearl"><br><sub>Yashid · Pearl</sub></td>
<td align="center"><img src="media/sets/legoless-moonstone.webp" width="150" alt="Legoless, Moonstone"><br><sub>Legoless · Moonstone</sub></td>
<td align="center"><img src="media/sets/baptiste-gryphons-gold.webp" width="150" alt="DM, Gryphon's Gold"><br><sub>DM · Gryphon's Gold</sub></td>
</tr>
</table>

Each has its own crit and fumble, staged like a cinematic beat:

<table>
<tr>
<td><img src="media/crits/fenwick-dunamancy.webp" width="400" alt="Dunamancy crit: time stops, the roll rewinds, gears and gold timelines burst out"></td>
<td><img src="media/crits/fenwick-grimoire.webp" width="400" alt="Grimoire crit: a storm of pages folds into a burning phoenix"></td>
</tr>
<tr>
<td><img src="media/crits/marxim-oni-bane.webp" width="400" alt="Oni Bane crit: a dawn hammer comes down and the plate floods with light"></td>
<td><img src="media/crits/legoless-starlit.webp" width="400" alt="Starlit crit: night falls, the moon rises behind the die"></td>
</tr>
</table>

The elemental damage sets crit on a max roll:

<table>
<tr>
<td align="center"><img src="media/sets/damage-acid.webp" width="150" alt="Acid"><br><sub>Acid</sub></td>
<td align="center"><img src="media/sets/damage-frost.webp" width="150" alt="Frost"><br><sub>Frost</sub></td>
<td align="center"><img src="media/sets/damage-fire.webp" width="150" alt="Fire"><br><sub>Fire</sub></td>
<td align="center"><img src="media/sets/damage-lightning.webp" width="150" alt="Lightning"><br><sub>Lightning</sub></td>
</tr>
<tr>
<td align="center"><img src="media/sets/damage-necrotic.webp" width="150" alt="Necrotic"><br><sub>Necrotic</sub></td>
<td align="center"><img src="media/sets/damage-force.webp" width="150" alt="Force"><br><sub>Force</sub></td>
<td align="center"><img src="media/sets/damage-radiant.webp" width="150" alt="Radiant"><br><sub>Radiant</sub></td>
<td align="center"><img src="media/sets/damage-psychic.webp" width="150" alt="Psychic"><br><sub>Psychic</sub></td>
</tr>
</table>

A full set (d4 to d20 and percentile), here Yashid's codex:

![Yashid's codex set](media/full-set.png)

## Getting started

```bash
npm install && npx playwright install chromium   # the CLI renders in headless Chromium
npm run serve                                    # the previewer at http://localhost:8811 (or $PORT)
node tools/forge.mjs list                        # the registered themes
npm test                                         # every theme exported and loaded back in Dice So Nice (~30 s)
```

- **CLI** (`tools/forge.mjs`, `npm run forge -- <command>`): render, compare variants, film effects, check, export
  and share a theme. Run it with no arguments for the full usage.
  ```bash
  node tools/forge.mjs sheet yashid-pearl legoless-moonstone      # variants side by side
  node tools/forge.mjs film fenwick-midnight-glass --effect idle   # the fireworks inside, over time
  node tools/forge.mjs film marxim-oni-bane --effect crit          # a crit set piece, frame by frame
  node tools/forge.mjs check yashid-codex legoless-starlit         # valid? exports? loads in Dice So Nice?
  node tools/forge.mjs perf damage-acid yashid-codex               # 60 fps on the real GPU (exits 1 over budget)
  node tools/forge.mjs link yashid-pearl                           # an online preview link with the theme inside
  node tools/forge.mjs kind dunamancy                              # scaffold a new "made of" sculpt kind + its effects
  ```
  Films step a virtual clock, so each frame shows exactly the moment on its label. `forge clip` makes a looping
  animated WebP (the images here: `clip <id> --transparent --size 200x200 --closeup 0.34 --fps 10 --duration 4000`
  for the dice, `clip <id> --effect crit --size 400x300 --closeup 1 --fps 12` for the crits). Batch themes into one
  call (`check a b c`): each call starts a browser.
- **Online previewer** (`docs/`, GitHub Pages: https://hugodelahousse.github.io/dice/): spin, roll, play effects,
  download the Foundry module. It opens themes from the picker, from `forge link` URLs, from `?themeUrl=`, or
  dropped onto the page as a `.json`.
- **Theme format**: [`docs/themes/SCHEMA.md`](docs/themes/SCHEMA.md): colours, materials, fonts, textures, custom
  face art, glow, sculpted pieces (frames, inner light, fireworks), crit and fumble effects.
- **Claude skill**: `.claude/skills/dice-designer` is the design workflow for agents, built on the CLI: from research
  on the character to a shipped set, plus the rules users gave on earlier sets. Ask Claude Code for "dice for Fenwick" (any character).

## How a set is built

A theme is one JSON file (`docs/themes/<group>/<set>.json`, format in [SCHEMA.md](docs/themes/SCHEMA.md)) plus SVG
emblems. Sets made of something have their own code: `docs/js/matter-<kind>.js` builds the die (body, what lives
inside, what moves on the skin; drawn with three.js and shipped inside the Foundry module), and `docs/js/fx-<kind>.js`
holds its crit and fumble set pieces. `forge kind <name>` creates both and registers them. Every theme must pass
`forge check` and hold 60 fps in `forge perf` (idle and during the crit, full set at retina resolution).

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
- `tools/test-roundtrip.mjs` (`npm test`): exports every theme, loads each module back through the Dice So Nice
  compatibility layer and plays its effects, several at a time (on the GPU on macOS; `--swiftshader` forces software).
- `tools/serve.mjs` (`npm run serve`): the previewer locally, uncached, on `$PORT` (default 8811).
- `tools/make-og.mjs`: rebuilds the share card (`docs/og-image.png`) from the current themes.
- `tools/build_party_themes.py`, `tools/party_textures.py`: generate the party themes and their textures.
- `tools/make_fist.py`, `tools/make_ferret.py`: sculpt the effect models in `docs/models/`.
- `tools/dsn-harness/`: runs effects inside Dice So Nice's own renderer, outside Foundry.
