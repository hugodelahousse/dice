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
  "edge": "#e9ddff",                     // colour of the rounded edges/corners, or "none" (= background)
  "material": "iridescent",              // plastic|metal|glass|wood|chrome|stone|velvet|resin|frosted|pristine|iridescent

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
    "d20": { "20": { "src": "assets/weasel.svg", "scale": 1.1 } },
    "*":   { "1":  { "src": "assets/fizzle.svg" } }  // "*" = every die type, keyed by label text
  },

  "emissive": { "color": "#ffd27a", "intensity": 0.6 }, // optional: numerals/images glow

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

## Dice So Nice! mapping

| Theme field | Dice So Nice |
| --- | --- |
| foreground, background, outline, edge, material, font, fontScale | `addColorset({...})` |
| texture | `addTexture(id, {source, composite})`, exported as a 256 px PNG |
| numerals + labels | `addDicePreset({labels: [png…]})`, one PNG per face (image mode) |
| emissive | `emissiveMaps` + `emissive` + `emissiveIntensity` on each preset |

The d4 always exports text labels, because Dice So Nice lays out the three numerals per face itself.
