# What made these sets good

Lessons from building the elemental damage sets, the Puck Offs character sets and Fenwick's sets with the user.
Each line is something the user rejected or asked for, and what worked instead. Read it before designing; it is
the fastest way to start where those sets ended rather than where they began.

## The bar

- **Prestige, not cartoon.** "Elegant and sick as fuck dice." Every time a choice leaned playful (rounded fonts,
  sticker emblems, a paper rocket, a firework texture), the user called it cartoony and it went. Aim for a
  collector's premium die: restrained palette, carved numerals, real materials, one striking idea.
- **Made of it, alive.** The sets the user loved (acid, lightning, force, necrotic) are a substance with depth: something
  lives inside, something moves on the skin, something reacts. Flat image textures, even good ones, read as printed
  dice and were rejected every time (magma, stormcloud, fulgurite, leather).
- **Organic, not regular.** Regular repetition reads fake: evenly spaced icicles ("too predictable"), clean flame
  edges ("flames are flickerish"), a storm in a neat casing. Break symmetry, vary scale, flicker.
- **Nothing at the vertices.** Frost spikes, burn marks and glows sitting on corners all looked silly. Put detail on the
  faces and along the edges, heaviest where the eye expects wear, lightest over the numerals.
- **One idea per die.** A Yashid die with both orbiting stones and inner circles was "too busy": the stones moved to the
  d20 only. Nothing orbits outside the dice except on the d20.

## Numerals

- Carved beats outlined. The user removed outlines on almost every set (force, thunder, frost, acid, psychic) and
  asked for indented numerals (necrotic first, then frost, thunder, psychic, Legoless, Yashid): `"engrave"`, no
  `outline`. Outlines came out jaggy or with a white halo in Dice So Nice.
- Relax contrast: "don't worry about the contrast", and it's fine if the die can't be read during the crit. Judge on
  the render; `forge check` only fails truly lost numerals.
- Fonts that passed: Cormorant Garamond (600/700), Cinzel, Cinzel Decorative, Bodoni Moda, Marcellus SC, Gilda Display.
  Rejected as cartoony: the rounded and whimsical faces. Check 6/9 and bold digits.
- Panel dice (radiant): numerals cut out of the panels so the light comes through, light sitting deep in the slot
  with dark space between it and the frame.
- The d10 / d% face is a kite: numerals go in its wide part, never the apex. Look at a d% close-up every time
  (`forge render <t> --dice d%,d10 --closeup 0.6`); the user had to report overflowing percentile numerals three
  times. Faces and the export both fit labels to the kite now (faces.js `roomOnFace`, export-dsn.js `dsnFontScale`).

## Materials

- Glass is for seeing something inside. Force looked better without glass reflections; gold needs real metal
  reflection (environment map), or it reads as yellow plastic.
- Glow is calibrated, not maximal. Firebrand went from "lost all its glow, very dark" (a bug: the glow pass skipped
  multi-material dice; `forge check` now fails a theme whose emissive never reaches the glow pass) to "a tiny bit too
  glowing" (fixed at emissive 0.65 with the matter's own `glow` 0.86). A periodic glow that fires too often, or covers
  whole faces, is noise: slow it, keep it to the edges. A dim halo without bloom looks sad; drop it rather than fake it.
- Frost is a heavy freezer-burn crust of tiny instanced crystals, thickest at the edges. Radiant panels are alabaster,
  not coloured glass. Thunder is a violent, boiling storm with frequent strikes, never a calm cloud, rings or dust.
  Fire is an actual flame: a raymarched, flickering envelope hugging the die (not 50% further out), never sprites.
  Psychic's tendrils are always there and light up as lines as the thought flows, pulsing slowly.
- Real geometry beats paint: cracks became good as V-shaped fissures cut into the mesh, lit from the floor, with no dark
  halos around them. A cord with dangling tails looked bad; it closes under a clasp.
- Smoke and cloud move in world space. Clouds that rotate with the die ("not how smoke works") were removed.

## Effects

- **Scale to the dice.** Damage dice fire on max damage for every die (`quiet: true`, `intensity` ~0.7): noticeable,
  never obnoxious; necrotic's and frost's crits were still "a bit too big". Character d20 crits should go ham: 2–4 s,
  several beats, the biggest thing on the table, and bright enough (radiant's first crit was "too faint").
- **The table camera looks straight down** (Dice So Nice). Beats must read from above: things that rise toward the
  lens, spread across the table, or change the whole die. A comet rising at the camera reads as a point, not a streak.
- **Never hide or drop the dice.** A full-table backdrop must cut out every die; dice must not vanish or pop back
  mid-animation.
- **Fumbles are crafted comedy, not slapstick.** What worked: a fake-out (Firebrand's backfire stokes up like a crit,
  then goes "thup" and calmly blows a smoke ring), a character's acting (the fire-ferret sniffs and sneezes soot),
  a physical failure that heals (Midnight Glass's early break cracks, sooted, then gold runs the cracks), a long silence
  before a dull pop (hangfire). What failed: paper rockets, duds that look like toys, anything that reads as a cartoon.
- **Give the user choices, then rotate.** Build 3 fumbles, let the user compare them live
  (`forge site <t> --fumbles a,b,c`), and ship the ones they like as a list: `"preset": ["backfire", "ferretSneeze"]`
  picks one at random per nat 1.
- **Size effects to each die.** A burst sized for a d20 is a white disc inside a d4: scale or dim interior effects by
  the die's inradius.
- Effect methods are global: every `fx-<kind>.js` is merged onto one class, so name methods and helpers after their kind
  (`_firebrandBackfire`, not `_dud`). `forge test` fails on duplicates.

## Shaders and runtime traps that cost hours

- Points or ribbon vertices that are "off" must collapse in place (zero width), never move to a far fixed point:
  triangles joining them to visible points became bright streaks across the frame (Midnight Glass's "white bars").
- Shader materials need the log-depth chunks; instanced shaders must use `instanceMatrix`; `patch` is a reserved word.
- Modules in the sculpt.js ↔ matter.js cycle may not use each other's exports at top level: wrap templates in
  functions.
- Transparent inner pieces vanish in the transmission pass: draw them after the body without depth test.
- `ForgeStage` turns off depth testing on transparent effect materials unless `userData.fg = true`.

## Working with the user

- Show, don't describe: renders you have looked at, filmstrips, and always a live preview (`forge site`), without
  being asked. The user judges motion, so a still is never enough for an effect.
- When the user reports a Foundry bug the preview didn't show, fix it and then find why the harness missed it and close
  that gap (this is how the glow-pass check, material parity and the d% fit came about).
- Build sets in parallel subagents, one per set in its own worktree. Brief each with every piece of user feedback on
  that kind of set, reset the worktree to the current branch tip first (they are sometimes cut from an older commit),
  and review their filmstrips yourself before showing the user.
- Never copy, download or vendor Dice So Nice's code (AGPL), even for tests: match its observed behaviour.
- When testing in a user's live Foundry, act as a test player and restore everything you changed (user flags,
  client settings, injected modules) before you finish.
