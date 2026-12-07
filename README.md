# Dice Forge

A tool for designing custom 3D dice (d4, d6, d8, d10, d12, d20 and percentile) and their animations, built so
an agent can iterate quickly: a CLI that renders with the real renderer, an online previewer to share results,
and a Foundry VTT (Dice So Nice!) exporter so every design is playable at the table.

**Install in Foundry** (Setup → Add-on Modules → Install Module → paste into Manifest URL; needs Dice So Nice!):

| Module | Manifest URL |
| --- | --- |
| Puck offs party pack: every character's sets and the DM's | `https://github.com/hugodelahousse/dice/releases/latest/download/puck-offs-dice.json` |
| Elemental damage dice: fire, cold, acid, lightning, thunder, necrotic, force, radiant, psychic. dnd5e damage rolls (Fireball…) pick them automatically; `/r 6d6[fire]` by hand | `https://github.com/hugodelahousse/dice/releases/latest/download/forge-damage-dice.json` |

**Favorite dice** (any Dice Forge module): *Module Settings → Favorite dice* saves the dice you have on in Dice So Nice
and swaps between them from there, with `/dice <name>` in chat, a key, or a macro (`DiceForge.favorites.use("Spells")`).
Rules there give particular rolls their own dice: Dexterity checks, saving throws, your Longsword, Fireball, any spell.
Everyone at the table sees those dice; elemental damage dice keep their element.

Every set is a die **made of** something, not a printed texture: a watch movement ticking inside violet glass, a
spellbook with an ember heart, a gust with leaves caught in it, vellum with gold edges, battered holy plate with real
fissures lit from inside, a slice of night sky. **[See them live in the previewer](https://hugodelahousse.github.io/dice/)**:
spin them, roll them, play their crits and fumbles.

<img src="media/sets.webp" width="782" alt="Ten sets: Fenwick's Dunamancy, Midnight Glass and Firebrand, Elandar's Gale, Yashid's Codex and Pearl, Marxim's Oni Bane, Legoless's Starlit and Moonstone, and the DM's Gryphon's Gold">

Each has its own crit and fumble, staged like a cinematic beat:

<img src="media/crits.avif" width="808" alt="Four crits. Dunamancy: time stops, the roll rewinds, gears and gold timelines burst out. Oni Bane: a dawn hammer comes down and the plate floods with light. Starlit: night falls, the moon rises behind the die. Firebrand: a ferret of living flame bursts out of the coal, runs a ring of fire round it and dives back in">

The elemental damage sets crit on a max roll:

<img src="media/damage.webp" width="624" alt="The eight damage sets: acid, frost, fire, lightning, necrotic, force, radiant and psychic">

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
  still exports the Foundry module. `--artifact` writes a folder of plain files for a claude.ai artifact instead:
  only the code the sets use, three.js from a CDN, no Foundry export.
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
bun forge publish             # build into dist/foundry/ (ignored by git)
bun forge publish --release   # …and publish them as a new release (needs gh with push access; CI does this on main)
```

Each module's manifest URL is `https://github.com/hugodelahousse/dice/releases/latest/download/<module-id>.json`, so
Foundry picks up every new release on its own; the install page at https://hugodelahousse.github.io/dice/foundry/
lists them. In Foundry: Setup → Add-on Modules → Install Module → paste the manifest URL. Versions are date-based.

`docs/foundry/<module-id>/module.json` are one-time redirects for installs made before the move to releases:
they point those installs at the release manifests. They can be deleted once everyone has updated.
