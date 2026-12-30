---
name: dice-designer
description: Design custom polyhedral dice themes and their animations (crit/fumble set pieces, sculpted pieces like gold frames or fireworks inside the dice) for a character, party or vibe; render them with the Dice Forge CLI (`bun forge`), iterate with the user, give them a live preview (a self-contained page or artifact, no server needed), and ship them to Foundry VTT (Dice So Nice!). Use when the user asks to make, design, theme, animate or preview dice, or wants "dice for <character>".
---

# Dice Designer

You design dice themes for **Dice Forge**, render them with its CLI (`bun forge`, the real renderer in
headless Chromium), and iterate with the user until they love them. A theme is one JSON file plus optional SVG
assets. The exact format is in `docs/themes/SCHEMA.md`, so read it first.

## The bar (read before designing)

Every set the user kept met these; most rejected drafts broke one. The evidence behind each, per element and per
set, is in [references/lessons.md](references/lessons.md): read it before your first design.

- **Prestige, never cartoon.** Collector's premium dice: a restrained palette, carved serif numerals, real materials,
  one striking idea per die. Rounded or whimsical fonts, sticker emblems and toy-like effects get rejected.
- **Made of it, and alive.** A substance with depth (something inside, something moving on the skin, something that
  reacts), not an image texture on a body.
- **Organic, not regular.** Vary spacing, scale and timing; flicker. Keep detail off the vertices and light over
  the numerals.
- **Engraved numerals, no outline** by default. Don't chase contrast ratios; judge legibility on the render.
- **Damage dice quiet, character crits huge.** Fumbles are crafted comedy, never slapstick (see "Effects" below).
- **Show, then ask.** Renders you've read, filmstrips for motion, and always a live preview (step 3).

## The tool

```bash
bun forge list                                  # registered themes
bun forge new <id> --from <theme>               # start from an existing theme (copies, fixes asset paths)
bun forge render <theme> [--dice d20,d12,d6] [--show 20] [--closeup 0.7]   # one image (--effect crit --at 900: one moment)
bun forge sheet <theme> <theme> …               # variants side by side, labelled: show these to the user
bun forge film <theme> --effect crit|fumble|idle [--times 300,800,1500,2500]  # animation as a contact sheet
bun forge clip <theme…> [--effect crit] [--transparent]  # looping animated WebP; several themes tile into one (README media: tools/readme-media.sh)
bun forge check <theme> [<theme> …]             # schema + contrast, export, load back in Dice So Nice, play effects
bun forge perf <theme> … [--profile]            # GPU frame time, idle + crit, vs the 60 fps budget (exits 1 if over)
bun forge site <theme> [--artifact]             # the previewer as ONE self-contained .html (no server): for the user;
                                                #   --artifact: a folder of plain files to publish as a claude.ai artifact
bun forge link <theme>                          # online previewer URL with the theme in it (registered sculpt kinds only)
bun forge export <theme>                        # the Foundry module zip
bun forge kind <name>                           # scaffold a new sculpt kind + its effects module, registered everywhere
bun forge test [<theme> …]                      # every theme: export, load back in Dice So Nice, play effects (~30 s)
bun forge serve                                 # the previewer locally (no cache, live reload), on $PORT or 8811
```
`bun forge help <command>` documents every flag, what it prints and an example; `--json` gives machine-readable
results (check, perf, test, list, and the file paths of render / film / clip). Exit codes: 1 a check failed, 2 bad
usage (the message says what to fix), 3 missing setup (e.g. `bunx playwright install chromium`).

Films run on a stepped clock: each frame shows exactly the moment on its label, even on the slow software renderer
(`--realtime` for the old wall-clock behaviour).
`<theme>` is an id from `docs/themes/index.json` or a path to a theme file. Images go to `./forge-out/` at 2x
(`--scale 1` for quick looks). `--effect idle` films the dice's own animation (sculpted fireworks…).
**Look at every image yourself** (Read the PNG) before showing it.
Each forge call launches a browser (~3 s), so batch: one `check a b c`, one `perf a b c`, one `sheet a b c`, rather
than a loop of single calls.
The renderer is Dice Forge's own, matched to Dice So Nice (camera, lighting, bloom, log depth) for speed. `check` and
`test` load the exported module into a stand-in for Dice So Nice 7 (`docs/js/dsn/`), written from its behaviour
(no Dice So Nice code is downloaded or run): its DiceFactory builds the pack's dice the way Foundry does (world-size
geometry at the board's autoscale, no mesh scale, the pack's `processMaterial` callbacks and `SPAWN`
listener, glow-pass material swap, Foundry hook semantics, lazily started effects). They then compare each die's
material against Dice Forge's own ("Foundry parity": roughness, clearcoat, glass depth in die radii, sculpted
pieces…). A parity failure means players would see something different from the preview: fix the exporter, not the
check. What the stand-in still can't reproduce: Dice So Nice draws the face labels itself (fonts can differ slightly)
and always adds an embossed normal map; non-glossy Dice So Nice materials use its own texture atlases; "realistic
lighting" off (Phong) and its HDR environment aren't modelled; the render loop keeps going after an effect throws
(Foundry's stops, but the error still fails the check); device pixel ratio is capped at 1.75.

## 1. Read the brief → design language

From the user's description, pull out:

| Ingredient | Becomes |
| --- | --- |
| Colours they name (robes, hair, eyes, banner) | `background`, `edge`, sometimes `foreground` |
| Schools, powers, elements, profession | `texture` motifs, `material`, `emissive` glow, font mood |
| Familiar, pet, sigil, signature item | custom **nat-20 image** (`labels.d20."20"`), optionally a nat-1 image |
| Personality (whimsical, grim, regal…) | font choice, contrast, how busy the texture is |

Write a short design brief before you make any files: a 3–5 colour palette with hex codes, a material,
a font, the motifs, and the nat-20/nat-1 ideas. Then make **2–4 clearly different variants** (light vs dark
body, glossy vs matte, quiet vs busy). Don't make four shades of the same idea. The user picks a direction,
and you refine it.

### Palette rules (legibility first)
- Numerals must read, but judge it on the render, not the hex codes: carved (`engrave`), glowing or outlined numerals
  and see-through bodies read fine at low ratios. The user removed outlines on nearly every set (they render jaggy or
  haloed in Dice So Nice), so start with engraved numerals and no `outline`. `forge check` only flags numerals that are
  truly lost (ratio < 1.6 with none of those). On flat, pale, opaque bodies use dark numerals.
- `edge` is usually a slightly lighter or darker step of the body colour. A metallic accent edge reads as "premium".
- Keep textures low-contrast against the body (opacity 0.25–0.6, or `multiply`/`soft-light` composite), so they
  never fight the numerals.
- `glass`/`frosted` bodies look best mid-saturation. `iridescent`/`pristine` suit pale pastels.
  `metal`/`chrome` need mid-tone bodies, otherwise they read as black.

### Fonts (Google Fonts, give the `url`)
Kept on shipped sets: Cormorant Garamond (600/700), Cinzel, Cinzel Decorative, Bodoni Moda, Marcellus SC, Gilda
Display. Arcane/medieval, use sparingly: Uncial Antiqua, IM Fell English SC. Avoid rounded and whimsical faces
(Fredoka and the like): they read as cartoony. Check that 6/9 stay distinguishable (`underline69: true`) and that
the font has bold digits.

## 2. Make the assets (SVG)

Put everything in `docs/themes/<character>/`:
```
docs/themes/<character>/<variant>.json
docs/themes/<character>/assets/*.svg
```
- **Art style for nat-20 / nat-1 images: emblem, not cartoon.** Draw them as refined, single-colour emblems in the
  numeral colour, like a symbol inlaid or engraved on premium dice. Use crisp geometry, tapered rays, rings and
  sparks, with negative-space cuts for detail.
  **Never** use cartoon mascots: no googly eyes, thick black outlines, multi-colour fills or "sticker" looks.
  Don't trace character portraits either, because they carry far too much detail for a die face.
  Abstract motifs that evoke the character (their magic, title, signature item) often beat drawing the character
  or their pet. Fenwick's final nat 20 is a gold chrysanthemum firework, and his nat 1 is a firework shell that never opened.
- Square `viewBox="0 0 256 256"`, centred, inside the middle ~80% (d20 faces are triangles), readable at 60 px.
- **Nat-1 image:** the same motif, failed: fizzled, unopened or cracked. It should be funny or sad, never cartoonish.
- **Show the designs on their own first** (a contact sheet of SVGs on the die colour), 3–6 concepts, and let the
  user pick before putting them on dice. Then present 2–3 matching nat-1 options for the chosen nat 20.
- **Texture**: seamless all-over pattern in a 256×256 viewBox (sparkles, runes, filigree, grain, stars).
  The texture is stretched across each face's bounding square, so avoid a single central motif.
- Hand-write SVG paths. Prefer simple primitives (circle, ellipse, path with a few curves, polygon) over
  complex detail that disappears at dice scale.

### Edges, transparency and effects
- `opacity` (0.15–1) makes the body see-through while numerals stay solid, and the far-side numerals show
  through like resin dice. Keep body colours fairly saturated at low opacity (≤0.5) so the reversed far-side numbers
  don't compete with the front ones; engrave the front numerals rather than outlining them.
- Leave `edge` as `"none"` (a thin rounded edge in the body colour) unless the design really wants a contrasting
  bevel, for example a gold bezel on a metal die. Most dice shouldn't have edge bands.
- Give each theme `crit` and `fumble` effects that match the character (see `SCHEMA.md`). Use `effects.trail`,
  `effects.collision` and `foundry.animatedInk` for character sets. Check a throw with `forge render <id> --roll --at 300`.
- **Crits must feel like an event**, clearly bigger than anything else on the table. Prefer a set piece (`hammer`, `aura`, `flurry`,
  `eclipse`, `coins`) that matches the character's fighting style or magic. Check the sequence with `forge film <theme> --effect crit --times 250,500,900,1500` before showing the user.

### Effects
- **Scale to the kind of dice.** Damage sets fire on max damage on every die, so keep them quiet (`quiet: true`,
  intensity ~0.7): noticeable, never obnoxious. A character's d20 crit goes ham: 2–4 s, several beats.
- **Design for a camera looking straight down** (Dice So Nice's table view). A beat must read from above: spreading
  across the table, rising toward the lens, or changing the whole die. Film with the default camera, not only closeups.
- **Size to the die.** Interior bursts sized for a d20 fill a d4: scale by the die's inradius (`poly.inr`).
- **Fumbles are crafted comedy.** What landed: a fake-out (stokes up like a crit, then "thup", a calm smoke ring),
  the character acting (a ferret sniffs and sneezes soot), a physical failure that heals (glass cracks, then gold
  runs the cracks), a long silence before a dull pop. What failed: paper rockets, toy-like duds, slapstick.
- **Offer choices, ship a rotation.** Build 2–3 candidates and let the user compare them live in one page:
  `bun forge site <theme> --fumbles a,b,c` (or `--crits`). Ship the keepers as a list, `"preset": ["a", "b"]`,
  and one is picked at random per roll, in the previewer and in Foundry.
- **Daggerheart.** A character crit (d20 only, no `role`) also plays on a duality critical (Hope and Fear d12s
  match), once per roll; nothing to add to the theme. Daggerheart has no fumble. Preview it with the pool's
  **Duality** entry (`?dice=dual`); `check` / `test` roll a duality critical in a Daggerheart world. See
  `SCHEMA.md` → "Daggerheart".
- **With Hope / with Fear** (`effects.hope` / `effects.fear`) play on the higher die of nearly every duality roll, so
  they're the smallest effects a set has: on the die itself (the user rejected a ring and a pool on the table),
  ~1.5 s, no dimming or shake, below an elemental max damage. Only sets designed for Daggerheart have them (the
  user doesn't want them retrofitted onto older sets, and there's no default): design them with the set, as its own
  set pieces, tied to its material and palette, readable as Hope (warm, rising) and Fear (cold, sinking). Film with
  `forge film <theme> --effect hope|fear --dice d20,d12,d8,d6 --closeup 0.7` to judge them at table scale.
- **A Daggerheart character set is ONE set** whose Fear (and/or Hope) die has its own look: `"duality": { "fear":
  {…} }` (SCHEMA.md → Daggerheart). The user rejected separate "X — Hope" / "X — Fear" themes. The two looks should
  read as one character. Check it with `forge render <theme> --dice dual`.
- **Hope / Fear that land:** a first pass of coloured light in a die's pattern was "too small" and "boring". What
  worked: the die's own matter reacts (uniforms the set piece drives, not an overlay), plus one physical beat round
  it (a glint and sparks for Hope, shards chipping off and tumbling to the table for Fear). Dark smoke or dust over a
  die smears its face: the user disliked it.

## 3. Preview

1. Work in `docs/themes/<character>/<variant>.json` (or anywhere: `forge` takes paths). Register a theme in
   `docs/themes/index.json` (`"group": "<Character>"`) once it should appear on the site and in releases.
2. `forge sheet` the variants, `forge render --dice d20 --closeup 0.75` the nat 20 (`--show 1` for the nat 1),
   `forge film --effect crit` / `fumble` for each effect, `forge film --effect idle` for animated sculpted pieces.
3. **Look at every image yourself** before you show the user. Check:
   - the numerals are legible on every visible face, and the outline isn't too thin or blobby;
   - the nat-20 image is recognisable and not clipped by the triangle;
   - the texture doesn't swallow the numbers; the material looks as intended (glass not grey, metal not black);
   - effects are big enough, centred on the die, and don't hide the result for long;
   - the palette matches the brief.
   Fix problems and re-render. Don't show the user a render you haven't checked.
4. Show the user the sheets and filmstrips, each with a one-line rationale, **and always a live preview they can
   spin, roll and trigger the crit / fumble in**, without being asked. Ask what they like. Pick the preview by where
   you are, not by habit:
   - **You can publish a claude.ai artifact** (an Artifact tool, e.g. in a claude.ai chat or Claude Code):
     `bun forge site <theme> --artifact` writes a folder (`forge-out/<theme>-artifact/`). Publish its `index.html`
     with every other file in the folder as `files` (same relative paths). The artifact server refuses packed
     archives and you must read every file you didn't write before publishing, so the folder is plain files: this
     checkout's previewer code in `app.js` (unminified, only the kind modules the sets use), three.js and cannon-es
     from jsDelivr, and the themes with their images. The command prints how many lines that is. Budget for reading
     them (one set ≈ 5–7k lines), and pass only the themes you're showing. There's no Foundry export in the artifact:
     the module comes from a release or `bun forge export`. Republish to the same URL after each round, re-reading
     only the files that changed.
   - **You can hand over files** but not publish: `bun forge site <theme>` and give them the .html. It opens by
     double-click, offline, in any modern browser, and its Export button downloads the Foundry module.
   - **The user can reach a server you run** (their own machine, a tailnet): `bun forge serve`, open
     `/?themeUrl=/@abs/<absolute path to the theme>`.
   - `forge link` only when none of those work: it's limited by URL length (big SVGs break it) and runs the public
     site's code, so a theme using a new sculpt kind or new effects from this checkout won't play there.
   `forge site` bundles this checkout's code, so new kinds and effects work in it. Pass several themes
   (`site a b c`) to compare variants in one page; the first is the one it opens on. `--fumbles a,b` / `--crits a,b`
   add one entry per effect candidate.
   Also show a turntable: `bun forge clip <theme>` (an animated WebP; Read it to check it, then show it inline).

## 4. Iterate and ship

- Apply feedback to the JSON/SVG files and re-render only what changed.
- `forge check <theme>` before you call a theme done: it must pass.
- **60 fps is a hard requirement.** `forge perf <theme>` must pass (idle and crit median under 16.7 ms at DPR 2,
  full dice set). Over budget? `--profile` ranks what each piece costs (sculpt kinds, bloom, glass, shadows) by
  ablation; fix the top line. Numbers that jump across every theme at once mean the GPU is busy elsewhere: rerun.
  Press **F** in the previewer (or add `?fps`) for a live meter.
- Register it in `docs/themes/index.json` (and in the party pack's list, `BUNDLES` in `tools/forge/publish.mjs` if it belongs
  there), commit, and push to `main`: the release workflow publishes the Foundry modules and Foundry offers the update.

## Sculpted pieces and see-through bodies

`sculpt` adds 3D pieces to every die, in the previewer and at the table: `wire` (fine metal frame), `rope`
(twisted rope frame), `core` (a glowing light inside; `side: "back"` + `glow: false` tints a see-through body
from inside), `firework` (shells bursting inside on a loop). Glowing insides need a see-through body:
`"surface": { "transmission": 1, "roughness": 0.1, "thickness": 1.2, "attenuationColor": … }`; the numerals stay
solid automatically. Keep frames fine and satin (not chunky, not mirror-bright) or they read as tacky.

### Dice made OF an element
What makes these work (acid, lightning, force): depth and life. Something lives *inside* a glass body (a refracted
volume: bubbles, filaments, a turning core), something moves on its skin, and it reacts (drips, arcs, impacts).
A flat image texture wrapped on an opaque body reads as a printed die, however good the image, even with a glow on
it: users rejected magma, stormcloud and fulgurite takes built that way. Use image textures as a supporting layer
(necrotic's bone under its living rot), never as the idea. Electricity re-forks, it never drifts: no slow-moving
noise for lightning.

Glass caps what it transmits at roughly mid grey (and a tinted body multiplies it down further), so light *inside* a
volume can never look bright on its own: a storm's strikes, a core's flare. Keep the glass clear and let the volume
bring the colour, and add the bright part as an additive layer drawn over the die (light where the view ray passes the source) or on the bloom
layer (lightning's filaments). If a held-on effect (force its uniform on, `forge render`) barely changes the frame,
debug channel by channel (`gl_FragColor = vec4(a, b, c, 1)`) before tuning colours.
"Made of" a storm means violent: a turning, boiling cloud with strikes every fraction of a second, never a calm one,
and no rings or decals on the table (users called them lame).
Frost means a heavy freezer-burn crust: thousands of tiny instanced crystals standing up off the faces, thick at the
edges and thin over the numerals. Spikes at the corners and vertices, and flat fern patterns, both read as fake.
A crit on a "made of" die should come from the die's own light: flood the body, bloom it, and put a `halo` round it.
Hold the peak for about half a second so it registers. Don't use fx3d's `flash()` for this. Its sprite never drops
below about 35% opacity and covers the closeup frame, so a pale flash greys the whole table.

## A new character set, end to end

The sets users loved most (the Puck offs character sets, the Fenwick sets) were made this way:

1. **Research first.** If the user has notes, a campaign wiki or a knowledge base about the character, gather a dossier
   before designing: look (with hex colours from their art), signature magic and its sensory feel, items, familiar,
   best table moments and quotes. Then write 4–8 "made of" directions (material / what lives inside / what moves on the
   skin, crit, fumble, emblems). Pick ones that differ clearly from the character's existing sets.
2. **Scaffold:** `forge kind <name>` creates `docs/js/matter-<name>.js` (the die's build) and `docs/js/fx-<name>.js`
   (its set pieces), registered in matter.js, fx3d.js and the exporter. Make the theme JSON, register it in
   `docs/themes/index.json` (and the party pack list, `BUNDLES` in `tools/forge/publish.mjs`). Several sets can be built in
   parallel this way (one agent per set, each in its own git worktree, touching only its own files). Make sure each
   worktree starts from the commit with the scaffold: worktrees are sometimes cut from an older one.
3. **Build** the die (body, inside, skin), then the crit (2–4 s, several beats, way bigger than a damage-die crit), the
   fumble (funny or sad), and the emblems. Film everything, read every frame.
4. **Ship:** `forge check a b`, `forge perf damage-acid a b` (with a baseline), `bun forge test`, then commit and push.

The builder gets `(poly, o, geometry)`: `poly` = `{ planes, verts, edges, inr, R }` of the die (`planes.length === 20`
is the d20), `o` = the theme's sculpt entry. Return a `THREE.Group` with animated shaders as needed. Forge calls `setAnimated()` for animated kinds. Effect
methods `_foo(pos, c)` in `fx-<name>.js` run when a theme sets `effects.crit.preset: "foo"`. Both modules are in an
import cycle with matter.js / fx3d.js: use their helpers (`fxKit`, matter.js exports) inside functions only.

### What users asked for on these sets (apply from the start)
- **Nothing orbiting outside the dice, except on the d20.** Leaves, stones, moons circling every die are distracting.
  Put the pieces inside the body on the other dice, and keep the orbit for the d20.
- **Pieces inside a see-through body must be visible.** Glass and transparent skins draw in the transparent pass, so an
  inner piece drawn normally disappears. Draw it after the body without depth test (`depthTest: false`,
  `depthWrite: false`, `transparent: true`, renderOrder ~16) at partial opacity or additive.
- **Real geometry beats paint.** Cracks became good only as actual V-shaped fissure walls in the die (split per face so
  cracks over an edge follow both faces), lit from the bottom and brightest at the floor. Painted lines and shader
  "cracks" read flat. Shading around them (scorch, dents) must not leave dark halos.
- **No loose dangly bits.** A cord with hanging tails looked bad; it closes under a clasp instead.
- **Clean glyphs.** Procedural "writing" reads as scribbles: build glyphs from constructed strokes (stem, bar, ring,
  diagonal, dot) on a ruled band. One clean outline, never a double one. A gold edge should be thick enough to read.
- **Deep numerals.** `"engrave": { "depth": 6, "bevel": 0.5 }` gives carved, bevelled numerals. Clearcoat hides the
  engraving, so drop it on engraved sets.
- **The crit must not hide the dice.** A full-table backdrop (night sky, flood) must cut out every die on the table
  (see `tableDice` in fx-legoless.js), and dice must never vanish mid-animation.
- **Only the die body takes clicks.** Add pieces as children of the die group (`sculpt.decorate`), never loose in
  the scene: decorate switches raycasting off on every piece, even ones added later. With Dice So Nice's
  interactivity on, a click that hits any child grabs the die, and three's defaults reach far (a Points cloud is
  hit within 1 world unit, which at Foundry's scale is the whole table), so 18 sets were grabbable from empty
  table. `forge check` / `test` fail if a click 1.5 or more die radii away hits the die.

### Performance rules
- Glass (`transmission`) is the most expensive surface: it re-renders the scene into a buffer. Use it only when you
  can see something inside. A body with nothing inside reads as well with `opacity` and no transmission (force).
- Glow (`emissive`) adds the bloom pass. Glass plus glow is the costliest pair, so use glow only where it carries the
  look (lightning). Glow paints only the dice, never the backdrop.
- Interior raymarches (`volume`) draw only into the glass buffer. Pass `transmissionScale` < 1 for soft interiors
  (default 0.5), and 1 for fine detail like filaments.
- Raymarches: few steps, skip empty space with the polyhedron SDF, and sample the shared `uNoiseTex`, not ALU noise.
- Anything moving like smoke or flame must sample noise in world space (`uWRot`), or it spins with the die.
- Per-pixel loops over every crack, star or glyph add up fast (five 64-step loops per pixel blew the budget on one
  set). Turn such details into geometry, or into one loop shared by all of them.
- `perf` numbers jump when something else uses the GPU (another agent, a browser): always run a baseline alongside
  (`forge perf damage-acid <yours>`) and compare.

## Gotchas
- `labels` keys: per die type use the face value (`"20"`). For `"*"` use the label text (`"1"`, `"00"`).
- The d4 shows three numerals per face and ignores custom label images.
- d100 is the tens die (labels 00–90). Percentile rolls use a d100 + d10 pair.
- `background` may be an array to cycle colours across faces (great for rainbow or gem-mix sets).
- Keep `emissive.intensity` at 0.3–0.8. Higher values wash the numerals out in Dice So Nice's lighting.
- Every `fx-<kind>.js` is merged onto one class, so a method named `_dud` in two kinds silently plays the wrong
  effect. Prefix methods and helpers with the kind (`_firebrandBackfire`); `forge test` fails on duplicates.
- d10 / d% faces are kites: numerals sit in the wide part. Always look at `forge render <t> --dice d%,d10 --closeup 0.6`
  after changing fonts or font scale; percentile numerals overflowing was reported three times.
- Shader vertices that are "off" (unborn sparks, dead ribbon points) must collapse in place with zero size. Parking
  them at a far point stretches the triangles joining them into bright streaks across the screen.
- Gold and other metals need the environment map's reflections, or they read as yellow plastic.
- When the user reports something in Foundry that the preview didn't show, fix it, then find why `check` / `test`
  missed it and close that gap too.
- Testing in the user's live Foundry: act as a test player, and restore every flag, setting and module you changed
  before you finish. Don't commit their world's URL, invite links or tokens.
