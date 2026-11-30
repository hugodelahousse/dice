---
name: dice-designer
description: Design custom polyhedral dice themes (d4–d20 + percentile) for a character, party or vibe, render 3D previews with the Dice Forge renderer, iterate with the user, and export them as a Foundry VTT Dice So Nice! module. Use when the user asks to make, design, theme or preview dice, or wants "dice for <character>".
---

# Dice Designer

You design dice themes for the **Dice Forge** renderer in this repo, preview them with the real 3D
renderer, and iterate with the user until they love them. A theme is one JSON file plus optional SVG
assets. The exact format is in `docs/themes/SCHEMA.md`, so read it first.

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
- Numeral vs body contrast ratio **≥ 4.5:1**. On pale bodies use dark numerals or a white numeral with a
  dark `outline` (outlineWidth 0.05–0.08). On dark bodies use light or glowing numerals.
- `edge` is usually a slightly lighter or darker step of the body colour. A metallic accent edge reads as "premium".
- Keep textures low-contrast against the body (opacity 0.25–0.6, or `multiply`/`soft-light` composite), so they
  never fight the numerals.
- `glass`/`frosted` bodies look best mid-saturation. `iridescent`/`pristine` suit pale pastels.
  `metal`/`chrome` need mid-tone bodies, otherwise they read as black.

### Fonts (Google Fonts, give the `url`)
Elegant: Cinzel, Cinzel Decorative, Cormorant Garamond (700), Marcellus. Arcane/medieval: Uncial Antiqua,
MedievalSharp, IM Fell English SC. Whimsical: Fredoka, Grenze Gotisch, Berkshire Swash. Modern/clean: Inter,
Oswald, Rajdhani. Check that 6/9 stay distinguishable (`underline69: true`) and that the font has bold digits.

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
  through like resin dice. Keep body colours fairly saturated at low opacity (≤0.5), and give numerals an outline,
  otherwise the reversed far-side numbers compete with the front ones.
- Leave `edge` as `"none"` (a thin rounded edge in the body colour) unless the design really wants a contrasting
  bevel, for example a gold bezel on a metal die. Most dice shouldn't have edge bands.
- Give each theme `effects` that match the character (see `SCHEMA.md`). Fireworks suit an evocation mage, a
  `ripple` crit suits time magic, and `motes` suit holy or fey characters. Keep trails subtle (rate 30–70, size 0.12–0.2).
  The fumble should be funny or sad, never more impressive than the crit.
- **Crits must feel like an event**, clearly bigger than the trail. Prefer a set piece (`hammer`, `aura`, `flurry`,
  `eclipse`, `coins`) that matches the character's fighting style or magic, and set `"title"` to their in-world title
  (look it up in the campaign, for example with Daria's `get_campaign` / `search_canon`) so it appears as a banner.
  Check the sequence with `--effect crit --frames 250,500,900,1500` before showing the user.

## 3. Register and preview

1. Add each variant to `docs/themes/index.json` with `"group": "<Character>"`.
2. Render previews with the real renderer (it needs Playwright, which is preinstalled in the cloud
   environment). Send the output to the scratchpad:
   ```bash
   # full set line-up
   node tools/preview.mjs --theme docs/themes/<c>/<v>.json --out <scratch>/<v>-set.png --scale 2
   # close-up of the nat 20 (and --show 1 for the nat 1)
   node tools/preview.mjs --theme docs/themes/<c>/<v>.json --dice d20 --width 700 --height 600 --closeup 0.75 --out <scratch>/<v>-d20.png --scale 2
   # effects: --effect crit|fumble|impact|trail, captured --effectWait ms later
   node tools/preview.mjs --theme docs/themes/<c>/<v>.json --effect crit --effectWait 1100 --wait 0 --out <scratch>/<v>-crit.png
   # mid-roll capture (trails + impacts)
   node tools/preview.mjs --theme docs/themes/<c>/<v>.json --mode roll --midroll 500 --wait 0 --out <scratch>/<v>-midroll.png
   # a physics roll (prints results)
   node tools/preview.mjs --theme docs/themes/<c>/<v>.json --mode roll --dice d20,d20,d8,d6 --out <scratch>/<v>-roll.png
   ```
3. **Look at every image yourself** (Read the PNG) before you show the user. Check:
   - the numerals are legible on every visible face, and the outline isn't too thin or blobby;
   - the nat-20 image is recognisable and not clipped by the triangle;
   - the texture doesn't swallow the numbers; the material looks as intended (glass not grey, metal not black);
   - the palette matches the brief.
   Fix problems and re-render. Don't show the user a render you haven't checked.
4. Show the user the line-ups (one image per variant) plus d20 close-ups, each with a one-line rationale.
   Ask what they like: variant, colours, font, nat-20 art. Mix and match from their feedback.

## 4. Iterate and export

- Apply the user's feedback to the JSON/SVG files and re-render only what changed.
- When a theme is final, tell the user they can open it on the Pages site (`?theme=<id>`) and press
  **Download Dice So Nice! module**. You can also produce the zip headlessly. Load the page with
  `?theme=<id>`, click `#btn-export` with Playwright and save the download. Prefer image labels.
- Commit the theme files on the working branch.

## Gotchas
- `labels` keys: per die type use the face value (`"20"`). For `"*"` use the label text (`"1"`, `"00"`).
- The d4 shows three numerals per face and ignores custom label images.
- d100 is the tens die (labels 00–90). Percentile rolls use a d100 + d10 pair.
- `background` may be an array to cycle colours across faces (great for rainbow or gem-mix sets).
- Keep `emissive.intensity` at 0.3–0.8. Higher values wash the numerals out in Dice So Nice's lighting.
