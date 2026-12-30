# Dice Forge

A tool for designing custom 3D dice (d4, d6, d8, d10, d12, d20 and percentile) and their animations, built so
an agent can iterate quickly: a CLI that renders with the real renderer, an online previewer to share results,
and a Foundry VTT (Dice So Nice!) exporter so every design is playable at the table.

**Install in Foundry** (Setup → Add-on Modules → Install Module → paste into Manifest URL; new exports require Foundry 14 and Dice So Nice! 7):

| Module | Manifest URL |
| --- | --- |
| Tu quoque fili — Aodhán’s Daggerheart dice | `https://github.com/hugodelahousse/dice/releases/latest/download/tu-quoque-fili-dice.json` |
| Puck offs party pack: every character's sets and the DM's | `https://github.com/hugodelahousse/dice/releases/latest/download/puck-offs-dice.json` |
| Elemental damage dice: fire, cold, acid, lightning, thunder, necrotic, force, radiant, psychic. dnd5e damage rolls (Fireball…) pick them automatically; `/r 6d6[fire]` by hand | `https://github.com/hugodelahousse/dice/releases/latest/download/forge-damage-dice.json` |

For [Aodhán’s duality dice](https://hugodelahousse.github.io/dice/?theme=aodhan-first-light&dice=dual),
install **Tu quoque fili** and enable it in your Daggerheart world. In Dice So Nice, assign **Aodhán — First Light**
to Hope and **Aodhán — First Binding (Fear)** to Fear. Turn on bump mapping for the hammered bronze finish.
The higher die plays its effect. Doubles trigger a single critical across the pair.

In **Dice So Nice → Special Effects**, the result pack follows the set on each die. Disable individual lines or
remove the pack there. When upgrading, check for older crit and fumble lines that would play twice. Forge leaves
your saved lines alone. Remove any obsolete `dice-forge-max-damage` entry.

On a phone, open the HTTPS preview, turn on **Dice → Shake to roll** and allow motion access
if prompted. Shake back and forth twice to start. Shake harder for more speed and spin,
or shake perpendicular to the screen for more bounce. Let the phone rest to settle the roll.
Motion stays on the device, and the switch starts off each time you open the page.

Press **Roll** in the previewer to see each character’s trails and impacts. Firebrand scatters embers,
Gale sheds leaves, and Dunamancy marks impacts with a clock dial. Animated inks sweep across text while
custom face art stays intact. In Foundry, use **Special Effects → Trails and impacts** to disable either
effect. The optional **Wisps** pack adds a separate Dice So Nice trail.

Tap or click a resting die to send a ripple across it. Drag to pick it up. A critical
result leaves a glow that fades over seven seconds. A fumble darkens the die for three.
Use **Crit** and **Fumble** with a d20 in the preview to try both.

Open **Effects & sound** in the preview to adjust trail and impact brightness, result size,
die reactions, ink shimmer and roll volume. These choices stay on your device. In Foundry, look for the
matching controls in the dice pack and label ink settings. Each pack has a rendered d20
thumbnail, rounded or chamfered edges and material-specific collision sounds. Dice So Nice
handles volume and keeps your chosen table surface.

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
- **In another web app**: [`docs/EMBEDDING.md`](docs/EMBEDDING.md): the renderer as a package, attached to every
  release, to roll these sets on your own page.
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
