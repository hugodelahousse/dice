# Dice Forge theme format

A theme is one JSON file. Image paths are resolved relative to the theme file. It maps 1:1 onto a
Dice So Nice! colorset + dice presets when exported.

```jsonc
{
  "id": "fenwick-chronoburst",          // slug, also the exported module id prefix
  "name": "Fenwick — Chronoburst",       // shown in the picker and in Dice So Nice settings
  "description": "One sentence.",
  "category": "Fenwick",                 // Dice So Nice colorset category
  "author": "optional",

  "foreground": "#ffffff",               // numeral colour
  "background": "#cdb8f0",               // die body colour; an array cycles colours per face value
  "outline": "#4b2f7a",                  // numeral outline colour or "none"
  "outlineWidth": 0.06,                  // outline thickness relative to glyph size (0.03–0.1)
  "edge": "none",                        // "none" (default): thin rounded edge in the body colour.
                                         // a colour: wide bevel band in that colour (e.g. gold bezel)
  "material": "iridescent",              // plastic|metal|glass|wood|chrome|stone|velvet|resin|frosted|pristine|iridescent
  "surface": { "roughness": 0.24, "metalness": 0.92 }, // optional fine-tuning of the material
                                         // (roughness, metalness, clearcoat, clearcoatRoughness, sheen, iridescence)
  "engrave": { "depth": 2.5 },           // optional: numerals and images are carved into the body (bump map)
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
  },

  "emissive": { "color": "#ffd27a", "intensity": 0.6 }, // optional: numerals/images glow

  "effects": {                           // optional particle effects (see below)
    "trail":  { "preset": "sparks", "colors": ["#ffcf5c", "#ff8fb8"], "rate": 70, "size": 0.2 },
    "impact": { "preset": "burst", "colors": ["#ffcf5c"], "count": 12, "threshold": 7 },
    "crit":   { "preset": "firework", "dice": ["d20"], "value": "max", "colors": ["#ffcf5c", "#cdb8ff"] },
    "fumble": { "preset": "fizzle", "dice": ["d20"], "value": "min", "colors": ["#b3abc9", "#857c9e"] }
  },

  "title": "Vengeance of the Weak",       // optional: shown as a glowing banner when the crit plays
  "stageBackground": "#1d1a24"           // optional: preview backdrop only (not exported)
}
```

## Image guidelines

- SVG, PNG or WebP. Use a square `viewBox` (for example `0 0 256 256`) and keep the subject centred.
  Stay inside the middle ~80%, because d4, d8 and d20 faces are triangles.
- Label images replace the numeral completely. Draw their own outline or contrast, and don't rely on `foreground`.
- Textures are drawn per face and stretched to the face's bounding square. Use seamless, all-over patterns.
  Avoid one central motif, because it ends up behind every numeral.
- For glowing (`emissive`) themes, the glow comes from the numeral/label silhouette and is tinted by `emissive.color`.

## Particle effects

| Slot | When it plays | Default preset |
| --- | --- | --- |
| `trail` | every frame while a die tumbles faster than `minSpeed` (default 4) | `sparks` |
| `impact` | when a die hits the floor, a wall or another die harder than `threshold` (default 6) | `burst` |
| `crit` | when a die in `dice` (default `["d20"]`) lands on `value` (`"max"`, `"min"` or a list) | `firework` |
| `fumble` | the same, default value `"min"` | `fizzle` |

**Crit set pieces** (scripted scenes with sprites, lights, camera shake and particles, best for `crit`):
`hammer` (a warhammer slams the die; `hammerColor`), `aura` (pillar and dome of holy light with a floor sigil; `auraColor`,
`sigilColor`), `flurry` (a dozen fists strike from all sides, then a final blow; `fistColor`, `count`), `eclipse` (the scene
dims, a crescent moon rises, stars fall; `moonColor`, `glowColor`), `coins` (a fountain of spinning gold coins; `coinColor`).

Particle presets: `sparks`, `burst`, `firework` (rockets + shells; `shells`, `height`), `fizzle` (smoke puff + dying sparks;
`sparkColors`), `ripple` (expanding ring on the floor), `motes` (slowly rising glitter).
Shared knobs: `colors`, `size` (world units, a die is ~2.4 across), `life` (s), `speed`, `count`, `rate`, `gravity`.
Any slot can use any preset. For example, a `ripple` crit suits a time mage, and `motes` suit a cleric.

Opacity is exported as the closest Dice So Nice look: the body colour plus its own glass/frosted/resin materials.
Effects are preview-only for now. The Dice So Nice export doesn't include them yet.

## Dice So Nice! mapping

| Theme field | Dice So Nice |
| --- | --- |
| foreground, background, outline, edge, material, font, fontScale | `addColorset({...})` |
| texture | `addTexture(id, {source, composite})`, exported as a 256 px PNG |
| numerals + labels | `addDicePreset({labels: [png…]})`, one PNG per face (image mode) |
| emissive | `emissiveMaps` + `emissive` + `emissiveIntensity` on each preset |

The d4 always exports text labels, because Dice So Nice lays out the three numerals per face itself.
