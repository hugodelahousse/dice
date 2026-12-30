# Dice Forge in another web app

The renderer behind the [previewer](https://hugodelahousse.github.io/dice/), as a package: it draws a set's dice in an
element of your page, rolls them (to results you choose, if you like) and plays their effects. No previewer UI, no
Foundry export.

## Install

```bash
npm install three https://github.com/hugodelahousse/dice/releases/latest/download/dice-forge.tgz
```

Every release carries the package. `latest` moves, so pin one by its tag for a build you can repeat:
`…/releases/download/v2026.12.30.956/dice-forge.tgz`. From a checkout, `bun forge pack` makes the same file.

It is also in GitHub's npm registry as `@hugodelahousse/dice-forge`, for npm's version ranges and update tools. GitHub
asks for a token there even for public packages: a classic one with `read:packages`, in the app's `.npmrc`. Installed
under the short name, the imports on this page stay the same:

```bash
# .npmrc
# @hugodelahousse:registry=https://npm.pkg.github.com
# //npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
npm install three dice-forge@npm:@hugodelahousse/dice-forge
```

It needs a bundler that reads package.json's `browser` field (Vite, webpack, esbuild, Parcel…). That field swaps the
three.js files this repo carries (r184) for your app's `three`, so there is one copy, and your scene objects and the
dice's are the same classes. Without it the package still works, on its own copy. It runs in the browser only: import it
from client code.

## Use

```js
import { DiceScene } from 'dice-forge';

const themeUrl = 'https://example.com/dice/aodhan/first-light.json'; // where you serve the theme and its images
const theme = await (await fetch(themeUrl)).json();

const dice = new DiceScene(document.querySelector('#dice'), {   // an element with a size
  onResults: (results) => console.log(results),                 // [{ type, value, group, duality }, …]
});
dice.setDice([
  { type: 'd12', group: 1, duality: 'hope' },
  { type: 'd12', group: 1, duality: 'fear' },
]);
await dice.setTheme(theme, themeUrl);                            // image paths are relative to this absolute URL

dice.roll();                                                     // a throw, left to chance
dice.roll(null, { values: [9, 4] });                             // a throw that lands on these

dice.pause();                                                    // off screen: stop drawing
dice.resume();
dice.dispose();                                                  // for good: stops everything, frees the GPU
```

The sets in this repo are in the package too, under `dice-forge/themes/` (list: `themes/index.json`). Copy the folders
you want to where your app serves static files: a theme names its images by relative path. The format is in
[`themes/SCHEMA.md`](themes/SCHEMA.md).

- **Dice**: `'d4'`, `'d6'`, `'d8'`, `'d10'`, `'d12'`, `'d20'`, `'d100'` (the tens die), or `{ type, group, duality }`.
  Dice read together share a `group`. A d% is a `d100` and a `d10`.
- **Results**: `value` is the face, 1 to the number of faces. On a `d10`, 10 is the 0; on a `d100`, 1–10 are the tens
  and 10 is the 00.
- **Chosen results**: `values` follow the order given to `setDice`, in those same numbers; `null` leaves a die to
  chance. The throw is a real one, simulated to its end before it is shown, so a big pool costs a moment when it starts.
  Its dice can't be caught in the air. Crit, fumble, Hope and Fear effects follow the chosen values.
- **Sound**: browsers only allow it after a click. Call `dice.sounds.enable()` in a click handler; `dice.sounds.volume` is
  0 to 1.

## Options

`new DiceScene(element, options)`, all optional:

| Option | |
| --- | --- |
| `onResults(results)` | called when a roll has landed |
| `interactive: false` | no dragging, tapping or zooming; the page scrolls through the canvas |
| `transparent: true` | a see-through canvas instead of the backdrop (`dice.setBackground('#1d1a24')`) |
| `animate: false` | the pieces inside the dice hold still. `dice.spin = false` stops the resting dice turning |
| `textureSize` | pixels per face: 256 in an element under 700 px, else 384 |
| `loadFont(font)` | see Fonts |
| `assets` | see Files |

### Fonts

A theme's `font.url` is usually a Google Fonts stylesheet, and by default the renderer adds it to the page. Pass
`loadFont` and it never does: the page supplies the font under the same family name, and `font.url` is not requested.

```js
// the page already has the @font-face rules for the families its themes use
new DiceScene(element, { loadFont: () => {} });

// or load them on demand
new DiceScene(element, { loadFont: async ({ family, weight }) => { document.fonts.add(await new FontFace(family, `url(/fonts/${family}.woff2)`, { weight }).load()); } });
```

### Files

The renderer loads an environment map, dice sounds and two models from its own package, by
`new URL('…', import.meta.url)`, which bundlers find by themselves (checked with Vite 8, in development and in a build).
If yours doesn't, or you serve them from elsewhere, say where they are:

```js
import environment from 'dice-forge/env/shanghai_bund_1k.hdr?url';
import sounds from 'dice-forge/audio/dice.wav?url';
import fist from 'dice-forge/models/fist.glb?url';
import ferret from 'dice-forge/models/ferret.glb?url';

new DiceScene(element, { assets: { environment, sounds, fist, ferret } });
```

`assets.emblems` is for the few sets whose effects show an emblem (`effects.*.emblem`): the URL, ending in `/`, of the
folder that `themes/…` paths start from. It defaults to the page's own.

## Your own effects, pieces and materials

Register them once, before a theme uses them. They live beside the built-in ones; a name already taken is an error.

```js
import { registerEffect, registerSculpt, registerMaterial, fxKit } from 'dice-forge';
const { THREE } = fxKit;

// "effects": { "crit": { "preset": "ping", "color": "#8fd" } }
registerEffect('ping', function (pos, c) {        // `this`: the SetPieces helpers, as in docs/js/fx-*.js
  this.shockwave(pos, c.color);
  this.shake(0.1, 0.3);
});

// "sculpt": [{ "kind": "orbit", "size": 1.3 }]
registerSculpt('orbit', (poly, o) => new THREE.Mesh(
  new THREE.TorusGeometry(poly.R * o.size, 0.03),
  new THREE.MeshStandardMaterial({ color: '#ffd27a' }),
), { animated: false });

// "material": "clay"
registerMaterial('clay', { roughness: 0.95, metalness: 0 });
```

They exist in your app only. A set exported to Foundry can use only this repo's own kinds.

## What to rely on

The methods and options on this page, on what `docs/js/embed.js` exports. The rest is internal and may change in any
release. Versions are dates, so they don't say what changed: read the [commits](https://github.com/hugodelahousse/dice/commits/main) before moving a
pinned version. Themes have a format version of their own ([SCHEMA.md](themes/SCHEMA.md)).
