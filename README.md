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
<td align="center"><img src="media/sets/fenwick-midnight-glass.webp" width="150" alt="Fenwick, Midnight Glass"><br><sub>Fenwick · Midnight Glass</sub></td>
<td align="center"><img src="media/sets/fenwick-firebrand.webp" width="150" alt="Fenwick, Firebrand"><br><sub>Fenwick · Firebrand</sub></td>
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
<td><img src="media/crits/marxim-oni-bane.webp" width="400" alt="Oni Bane crit: a dawn hammer comes down and the plate floods with light"></td>
</tr>
<tr>
<td><img src="media/crits/legoless-starlit.webp" width="400" alt="Starlit crit: night falls, the moon rises behind the die"></td>
<td><img src="media/crits/fenwick-firebrand.webp" width="400" alt="Firebrand crit: a ferret of living flame bursts out of the coal, runs a ring of fire round it and dives back in"></td>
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

Needs [Bun](https://bun.sh).

```bash
bun install && bunx playwright install chromium   # the CLI renders with the real renderer in headless Chromium
bun forge help                                    # every command; `bun forge help <command>` for its flags
```

Everything is one CLI, `bun forge <command>`: render, compare variants, film effects, make clips, check, measure
frame time, run the round-trip test, serve the previewer, export and publish. Its help is the reference (every
flag, an example, what it prints; `--json` for machine-readable output), so agents can drive it from the help alone.

```bash
bun forge serve                                   # the previewer locally, live reload, on $PORT or 8811
bun forge film marxim-oni-bane --effect crit      # a crit set piece, frame by frame
bun forge test                                    # every theme exported and loaded back in Dice So Nice (~30 s)
```

- **Online previewer** (`docs/`, GitHub Pages: https://hugodelahousse.github.io/dice/): spin, roll, play effects,
  download the Foundry module. It opens themes from the picker, from `forge link` URLs, from `?themeUrl=`, or
  dropped onto the page as a `.json`.
- **Standalone preview** (`bun forge site <theme>`): the same previewer as one self-contained `.html`, with the
  set, its images, fonts, models and this checkout's code inside. It opens from disk with no server or network and
  still exports the Foundry module. `--artifact` builds it for a claude.ai artifact (publish with the `downloads`
  capability).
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

## How close is the preview to Foundry?

`forge check` and `forge test` export each theme, then load the module back into a stand-in for Dice So Nice 6.4.5
(`docs/js/dsn/`). It is written from Dice So Nice's behaviour; no Dice So Nice code is downloaded or run. The stand-in:

- builds the pack's dice with its own `DiceFactory.create`: geometry at Foundry's size for the screen (board
  autoscale), no mesh scale, base material as Dice So Nice makes it, the pack's `processMaterial` callbacks and its
  `DiceFactory.create` wrapper (sculpted pieces), Dice So Nice's shader hook;
- shows the pack's dice at that world size, framed like Dice So Nice's camera;
- swaps materials for the glow pass, as Dice So Nice's selective bloom does;
- runs hooks the way Foundry does (errors logged, async handlers not awaited) and starts effects lazily, after Dice So
  Nice's random 100–850 ms delay;
- compares every die's material with the preview's ("Foundry parity": roughness, metalness, clearcoat, sheen,
  iridescence, transmission, glass thickness and tint distance in die radii, numeral mask, sculpted pieces).

Known differences the stand-in doesn't reproduce: Dice So Nice draws the face labels itself (fonts can differ
slightly) and always adds an embossed normal map; non-glossy Dice So Nice materials use its own texture atlases;
"realistic lighting" off (Phong) and its HDR environment are not modelled; the render loop keeps going after an
effect throws (Foundry's stops, but the error is still reported and fails the check); device pixel ratio is capped
at 1.75.

## Installing in Foundry from a link

The Foundry modules (one per theme, plus the combined party pack `puck-offs-dice`) are published as
[GitHub release](https://github.com/hugodelahousse/dice/releases) assets, not committed:

```bash
bun forge publish             # build into dist/foundry/ (ignored by git)
bun forge publish --release   # …and publish them as a new release (needs gh with push access; CI does this on main)
```

Each module's manifest URL is `https://github.com/hugodelahousse/dice/releases/latest/download/<module-id>.json`, so
Foundry picks up every new release on its own; the install page at https://hugodelahousse.github.io/dice/foundry/
lists them. In Foundry: Setup → Add-on Modules → Install Module → paste the manifest URL. Versions are date-based.

`docs/foundry/<module-id>/module.json` are one-time redirects for installs made before the move to releases:
they point those installs at the release manifests. They can be deleted once everyone has updated.
