# Dice Forge theme format

A theme is one JSON file. Image paths are resolved relative to the theme file. It maps 1:1 onto a
Dice So Nice! colorset + dice presets when exported.

```jsonc
{
  "formatVersion": 1,                    // optional: the version of this format (see "Format version"); default 1
  "id": "fenwick-firebrand",            // slug, also the exported module id prefix
  "name": "Fenwick — Firebrand",         // "Character — Set": the picker files it under "<group> · Character"
  "description": "One sentence.",
  "category": "Puck offs · Fenwick",     // Dice So Nice colorset category: match the picker's "<group> · Character"
  "author": "optional",
  "foundry": {                            // optional Dice So Nice 7 settings
    "mesh": "chamfered",                  // legacy (default), chamfered or rounded
    "impactSounds": "slate",              // Forge voice or registered Dice So Nice sound set ID
    "animatedInk": { "style": "chrono", "color": "#ffcd67", "speed": 0.9 }
  },

  "foreground": "#ffffff",               // numeral colour
  "background": "#cdb8f0",               // die body colour; an array cycles colours per face value
  "outline": "#4b2f7a",                  // numeral outline colour or "none"
  "outlineWidth": 0.06,                  // outline thickness relative to glyph size (0.03–0.1)
  "edge": "none",                        // "none" (default): thin rounded edge in the body colour.
                                         // a colour: wide bevel band in that colour (e.g. gold bezel)
  "material": "iridescent",              // plastic|metal|glass|wood|chrome|stone|velvet|resin|frosted|pristine|iridescent
  "surface": { "roughness": 0.24, "metalness": 0.92 }, // optional fine-tuning of the material
                                         // (roughness, metalness, clearcoat, clearcoatRoughness, sheen, iridescence)
  "engrave": { "depth": 2.5 },           // optional: numerals and images are carved into the body (bump map);
                                         //   "bevel": 0–1 softens the walls into a bevel (depth 6 + bevel 0.5 = deep
                                         //   carved numerals). Clearcoat hides engraving: leave it off on engraved sets
  "opacity": 0.6,                        // optional body opacity 0.15–1 (numerals stay solid; far faces show
                                         // through). Default 1, or glass 0.55 / frosted 0.8 / resin 0.85.
                                         // A #rrggbbaa background also works (per-face alpha with arrays).

  "font": {
    "family": "Cinzel Decorative",       // any CSS family; Google Fonts need "url"
    "weight": 700,
    "url": "https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@700&display=swap"
  },
  "fontScale": { "d20": 0.95, "d100": 0.9 }, // optional per-die numeral scale (1 = default)
  "underline69": true,                   // underline 6 and 9

  "texture": {                           // optional pattern painted on every face, under the numerals
    "src": "assets/texture.svg",         // or "svg": "<svg …>…</svg>" inline
    "composite": "source-over",          // canvas blend mode (multiply, screen, overlay, soft-light, …)
    "opacity": 0.8
  },

  "labels": {                            // optional custom images that replace numerals
    "d20": { "20": { "src": "assets/logo.svg", "pocket": true } },  // pocket: recessed medallion, art in relief
                                         // (with "engrave"); "behindNumeral": true keeps the numeral on top
    "*":   { "1":  { "src": "assets/fizzle.svg" } }  // "*" = every die type, keyed by label text
                                         // "glow": 0–1 (default 1) = how much of the theme's emissive glow the image gets
                                         // "scale": size against the face's fit (default 1; <1 leaves room round it)
  },

  "emissive": { "color": "#ffd27a", "intensity": 0.6 }, // optional: numerals/images glow
  "gild": { "roughness": 0.22 },         // optional: numerals and images are real polished metal in the foreground
                                         //   colour (reflections, not paint); the body keeps its own material
  "hammered": 0.12,                      // optional: normal strength for shallow hammer marks on the metal

  "effects": {                           // optional particle effects (see below)
    "trail": { "style": "clock", "colors": ["#ffda83", "#bb892d"] },
    "collision": { "style": "clock", "colors": ["#fff6c4", "#e4ad52"] },
    "crit":   { "preset": "firework", "dice": ["d20"], "value": "max", "colors": ["#ffcf5c", "#cdb8ff"] },
    "fumble": { "preset": "fizzle", "dice": ["d20"], "value": "min", "colors": ["#b3abc9", "#857c9e"] }
  },

  "sculpt": [                            // optional: pieces added to every die, in Dice Forge and in Dice So Nice
    { "kind": "rope", "color": "#e9bd62" },             // twisted gold rope along the edges, beads at the corners
    { "kind": "core", "color": "#7fa8ff", "size": 0.5 }, // glowing light inside (size: share of the die; "squash",
                                                        //   "intensity", "faceted" for a cut gem, "side": "back" + "glow": false = tinted backdrop)
    { "kind": "wingVeins", "color": "#692a10" },      // connected veins inside the shell, "thickness" relative to inradius
    { "kind": "firework", "colors": ["#ffb347", "#cdb8ff"] }, // shells bursting inside on a loop ("intensity", "thickness")
    { "kind": "wire", "color": "#c9a866" },            // fine satin metal wire along the edges
    { "kind": "flames", "reach": 0.4 },                 // living flames around the die (clear over the numerals)
    { "kind": "lightning", "color": "#cfe9ff" },        // bolts arcing inside, flickering
    { "kind": "waves", "color": "#cfe6ff" },            // thunder: shockwaves booming out, two beats at a time
    { "kind": "vortex", "colors": ["#7dff9b", "#b27dff"] }, // motes spiralling into a dark heart
    { "kind": "rays", "color": "#ffe6a8" },             // holy rays breathing out of a bright heart
    // dice MADE of an element (docs/js/matter-<kind>.js); pair with a transmissive body for acid and frost:
    { "kind": "acid" },      // caustic ooze: churning sludge and rising bubbles inside, a wobbling liquid skin with drips
                             //   running downhill, fumes, a puddle that spreads while the die rests
                             //   ("colors" [hi, glow, body, deep], "drips" 0–1, "wobble", "bubbles", "fumes")
    { "kind": "frost" },     // glacial ice: fracture planes and trapped air inside, rime from the edges, hoarfrost
                             //   crystals grown unevenly (wind-swept, branching), cold mist and diamond dust ("reach", "crystals", "crystalSize")
    { "kind": "necrotic" },  // dead bone: rot charring the edges, green veins pulsing like a heartbeat, ash and wisps
                             //   ("glow", "glowHot", "reach", "beat" s, "period" s); a bone body + texture underneath
    { "kind": "fire" },      // living flame: fire churning through the body, ragged flickering tongues off the skin, embers
                             //   ("colors" [hot, mid, deep, dark], "tongues", "flames" 0–1)
    { "kind": "arc" },       // storm glass whose edges are live lightning, arcs crawling the faces, bolts leaping off
                             //   corners ("rate" redraws/s, "bolts" frequency, "glow")
    { "kind": "stormcloud" },// a storm the die can barely hold: cloud billowing out past its edges, flashes inside, a
                             //   pressure ripple over the skin and out through the air ("period" s, "ripple", "billow", "cloud")
    { "kind": "force" },     // solid force: a hexagonal lattice rippling on the skin, the die's shape turning inside in
                             //   light ("cells", "period" s between impacts, "core" size)
    // more "made of" kinds, each in its own module (docs/js/matter-<kind>.js; options are read at the top of the builder):
    // "psyche" (psychic), "panels" (radiant: alabaster panels around a core of light), and the character sets "gale"
    // (Elandar), "codex" (Yashid), "oath" (Marxim), "nightveil" (Legoless), "dunamancy" and
    // "fireworkglass" (Fenwick; its crit preset "grandFinale", fumble presets "earlyBreak", "hangfire", "misfire"),
    // "firebrand" (Fenwick; crit "fireFerret", fumbles "backfire", "ferretSneeze", "blowOnCoals").
    // "hades" (temple marble with "vein" and "gold" colours, crit "hadesJudgment", fumble "hadesEscape").
    // "veinWidth" defaults to 1. Lower values give finer, fainter veins while preserving stone grain.
    // New kinds: `bun forge kind <name>` scaffolds and registers one.
  ],                                     // pair glowing insides with a see-through body: "surface": { "transmission": 1, … }
  "stageBackground": "#1d1a24"           // optional: preview backdrop only (not exported)
}
```

## Format version

`formatVersion` is a whole number, and a theme without one is version 1: every theme written before the field existed
stays valid as it is. The version a renderer reads is `THEME_FORMAT` in `docs/js/faces.js`. It refuses a theme from a
newer version with an error, instead of drawing it wrong; it keeps reading all older ones.

The version goes up only for a **breaking change**, one after which a theme and a renderer from either side of it no
longer agree:

- a field is renamed or removed, or its type, unit or meaning changes;
- the default of a field changes, so a theme that leaves it out looks different;
- a sculpt kind, effect preset, material or style is renamed or removed, or an option of one changes meaning;
- paths resolve against something else.

Adding is not breaking: a new optional field, kind, preset, option or material leaves the version alone, and an older
renderer skips what it doesn't know. Neither is retuning how a kind or an effect looks.

## Image guidelines

- SVG, PNG or WebP. Use a square `viewBox` (for example `0 0 256 256`) and keep the subject centred.
  Stay inside the middle ~80%, because d4, d8 and d20 faces are triangles.
- Label images replace the numeral completely. Draw their own outline or contrast, and don't rely on `foreground`.
- Textures are drawn per face and stretched to the face's bounding square. Use seamless, all-over patterns.
  Avoid one central motif, because it ends up behind every numeral.
- For glowing (`emissive`) themes, the glow comes from the numeral/label silhouette and is tinted by `emissive.color`.

## Mesh, thumbnail and sound

Choose `chamfered` for a narrow cut edge or `rounded` for a softer silhouette. Leaving
`foundry.mesh` out keeps the legacy appearance. The preview approximates these profiles
on its own polyhedra. The physics hull stays the same. Each export renders a transparent
d20 picture for each dice pack, including the set’s artwork, finish and sculpt.

Choose `slate`, `oak`, `crystal`, `silver` or `brass` for three short impacts edited from
Joseph Sardin’s [Two dice on wooden table](https://bigsoundbank.com/2-des-sur-table-en-bois-s0581.html) (CC0).
The exporter shares one recording across sets in the same module. Dice So Nice plays
these on die-to-die hits and keeps the player's table surface, volume and mute settings.
The preview uses six separate, softer knocks for table hits. Other IDs pass through to
Dice So Nice, including its built-in `metal`, `wood`, `plastic` and `coin` sets.

## Trails, collisions and animated ink

Press **Roll** to see the motion effects. Each slot takes a style and a palette of hex colors.
Choose `embers`, `fireworks`, `stars`, `wind`, `runes`, `sun`, `gold`, `ward`, `vortex` or `clock`.
The trail samples the die’s path. The collision burst uses the contact point and impact strength.
Glancing hits below 0.4 and repeated hits within 225 ms on one die are skipped.
The exported **Trails and impacts** pack lets players disable either line.

Sets with a trail or critical effect automatically get tap reactions. The ripple uses
the trail palette, falling back to the crit palette or foreground. The first crit and
fumble rules and the set's role determine which visible results leave a glow (seven
seconds) or dim the die (three seconds). Taps preserve the remaining time.

The dice pack exposes sliders for trail opacity, impact opacity, die reactions and result effect size
when present. The ink has its own shimmer slider. All sliders default to 100% of the
authored look. At 0% the corresponding effect is off. These settings apply to Forge
effects only. The preview's **Effects & sound** preferences stay on that device.

Use `foundry.animatedInk` to sweep color and polish over the text. Choose `ember`, `pearl`, `astral`,
`rune`, `gale`, `sun`, `gold` or `chrono` and a six-digit hex color. Speed defaults to 1 and ranges from 0 to 4.
The browser and Foundry share these patterns. To use a built-in or previously registered ink instead,
omit `animatedInk` and set `foundry.labelInk` to the ink ID.

## Particle effects

| Slot | When it plays | Default preset |
| --- | --- | --- |
| `crit` | when a die in `dice` (default `["d20"]`) lands on `value` (`"max"`, `"min"` or a list) | `firework` |
| `fumble` | the same, default value `"min"` | `fizzle` |
| `hope` | Daggerheart: on the higher die of a roll "with Hope" (see below) | none: name one |
| `fear` | Daggerheart: on the higher die of a roll "with Fear" | none: name one |

**Crit set pieces** (scripted scenes with sprites, lights, camera shake and particles, best for `crit`):
`hammer` (a warhammer slams the die; `hammerColor`), `aura` (pillar and dome of holy light with a floor sigil; `auraColor`,
`sigilColor`), `flurry` (a dozen fists strike from all sides, then a final blow; `fistColor`, `count`), `eclipse` (night falls, a starlit rapier
blinks in three times and cuts a six-pointed star over the die, which bursts into falling stars; `moonColor`, `glowColor`), `coins` (a fountain of spinning gold coins; `coinColor`).
Elemental: `fireball` (a bead of flame streaks in and erupts, scorching the table), `lightningStrike` (a forked bolt
strikes, then chain lightning crawls outward; `glowColor`), `thunderclap` (a double boom cracks the tabletop; `crackColor`),
`eldritchBlast` (three beams of force converge, a rift opens; `color`), `divineLight` (light breaks over the die: bloom,
soft wheeling rays, a ring of light, rising motes; `color`). Damage types (`colors`: three of the element's): `acidBurst` (the die boils and bursts: a crown of acid, globs that
splatter and hiss, a corrosive pool), `frostNova` (hoarfrost races across the table, ice spikes burst up and shatter,
diamond dust), `wither` (rot spreads across the table in green veins that beat like a heart, life spirals into the die),
`inferno` (a gout of flame, a ring of fire racing out and burning down), `stormStrike` (a bolt strikes the die, arcs leap
into the table), `thunderBoom` (boom… boom: pressure rings), `forceBurst` (cages in the die's own shape close in, burst outward tumbling, and shatter into shards of hard light).
These take `intensity` (size, 1 = full) and `quiet: true`
(shorter, no screen dimming, little shake) for effects that fire often, such as max damage on every damage die.

Particle presets: `sparks`, `burst`, `firework` (rockets + shells; `shells`, `height`), `fizzle` (smoke puff + dying sparks;
`sparkColors`), `ripple` (expanding ring on the floor), `motes` (slowly rising glitter).
Shared knobs: `colors`, `size` (world units, a die is ~2.4 across), `life` (s), `speed`, `count`, `rate`, `gravity`.
The result slots are `crit` and `fumble`. Any slot can use any preset. For example, a `ripple` crit suits a time mage, and `motes` suit a cleric.
`preset` can also be a list, e.g. `"preset": ["backfire", "ferretSneeze"]`: each time the slot fires, one is picked
at random (in the previewer and in Foundry), so a set's nat 1s don't always play the same joke.

Forge exports result lines in an enabled [Dice So Nice 7 effect pack](https://riccisi.gitlab.io/foundryvtt-dice-so-nice/api/sfx/).
Damage sets use the theme’s role filter. A separate optional Wisps pack adds native trails during throws.
Wisps and built-in inks are available only in Foundry.
Keep the legacy mesh for sculpts fitted to specific edges until you have checked the new shape in Foundry.
Selecting an [ink](https://riccisi.gitlab.io/foundryvtt-dice-so-nice/api/inks/) defaults to text labels.
Custom images and explicit image mode retain their original art, which Dice So Nice cannot ink.

**Daggerheart.** A character crit (a `crit` on the d20 only, in a set without a `role`) also plays on a duality
critical, when the Hope and Fear d12s match. Daggerheart signals that through its own effect trigger
(`daggerheart-duality-trigger` = `critical`, on both dice), so in a Daggerheart world the module's Daggerheart effects pack
puts a line there. It plays the crit of the die's set, once per roll (dice in Daggerheart's own Hope/Fear colours
play nothing: the player picks the set for the Hope and Fear dice roles). `fumble` has no Daggerheart counterpart. In the previewer, the pool's **Duality** entry rolls
a Hope and a Fear d12. `forge check` / `test` also load the module in a Daggerheart world (`?system=daggerheart` on
a pack page) and roll a duality critical, a roll with Hope and a roll with Fear.

Every other duality roll comes up "with Hope" or "with Fear" (Daggerheart marks the higher die `hope` or `fear` on
the same trigger), so those effects play on nearly every roll: keep them on the die itself (nothing on the table),
about 1.5 s, quieter than an elemental die's max damage. Only sets made for Daggerheart have them, as `effects.hope` /
`effects.fear` (any preset, `colors`, `intensity`; no `dice` / `value`: Daggerheart decides when), with set pieces of
their own; other sets play nothing on those outcomes. In Foundry the module's "<title> · Daggerheart" effects pack
(registered only in Daggerheart worlds, on by default, which players can turn off in Dice So Nice's Special Effects)
has one line per outcome, playing the effect of the die's set; dice of other sets play nothing. The lines exist only
when a set in the module has these effects.
`forge film <theme> --effect hope|fear --dice d12` shows them.

A Daggerheart set can also give its Hope and/or Fear die a look of its own: `"duality": { "fear": { … } }` holds the
fields that change on that die (colours, `material`, `surface`, `gild`, `sculpt`, `font`, `name`…; not `id`, `effects`,
`labels`, `texts` or `role`, which stay the set's). A look inherits the set's texture unless it sets `"texture": null`
to remove the pattern. It cannot supply a different texture. It's still one set: in the previewer the Duality pair's
Fear die wears it. The module registers it as a dice set of its own, `<set>-fear` ("<name> — Fear die" unless the look
names it), in every die size (features change the duality dice's size). Daggerheart gives Hope and Fear dice their own
Dice So Nice dice roles, which each player sets in Dice So Nice's settings: the player picks the set for the Hope role
and its Fear die for the Fear role (the README says so). A set could claim a role by default, but that would apply to
every player in the world. Both dice play the set's effects.

## Dice So Nice! mapping

| Theme field | Dice So Nice |
| --- | --- |
| material, surface | `DiceMaterial.setBase` and `setTranslucent` for transmission |
| foreground, background, outline, edge, font, fontScale | `addColorset({...})` |
| texture | `addTexture(id, {source, composite})`, exported as a 256 px PNG |
| numerals + labels | `addDicePreset({labels: [png…]})`, one PNG per face (image mode) |
| emissive | `emissiveMaps` + `emissive` + `emissiveIntensity` on each preset |

The d4 always exports text labels, because Dice So Nice lays out the three numerals per face itself.
