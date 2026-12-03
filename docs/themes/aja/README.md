# Aja — Fist of the Clouds

A seven-die character set for Aja: a level-one monk and acolyte, half human and half cloud-giant Goliath, with white hair, greige tunics and royal-purple accents.

The ivory/greige resin contains a three-dimensional cloudy marble volume. Purple pigment follows continuous object-space folds across the polished skin; the physical material keeps its lighting and protects the engraved gold numerals with the numeral metalness mask. The interior and skin breathe very slowly. No external orbiting pieces or vertex ornaments are added.

- d4, d6, d8, d10, d00 (`d100` in the engine), d12 and d20 are included.
- The d6's six retains its numeral over a restrained acolyte collar and cloud motif.
- Natural 20: a clenched fist rising from clouds; a spectral monk flurry followed by gold and purple motes.
- Natural 1: a snapped quarterstaff in dissipating mist; a matching staff snaps apart over the die and fades.
- Cinzel 700 numerals, underlined six/nine, recessed bevelled engraving and satin gold inlay.

## Preview and export

```sh
bun forge render aja-fist-of-the-clouds --dice d4,d6,d8,d12,d20,d%
bun forge site aja-fist-of-the-clouds
bun forge export aja-fist-of-the-clouds
```

The standalone HTML opens directly from disk and includes the interactive spin/roll preview, both effects and a Foundry export button. The CLI's `d%` expands to the tens die plus a units d10; the list above avoids adding a duplicate units die for a seven-die photograph.

Extract the exported ZIP into Foundry's `Data/modules/` directory, preserving its `aja-fist-of-the-clouds-dice` folder. Restart Foundry, enable Dice So Nice! and this module in the world, and choose **Aja — Fist of the Clouds** in Dice So Nice's appearance settings. Single-theme exports register d20 result effects by default.

## Validation

```sh
bun forge check aja-fist-of-the-clouds
bun forge perf damage-acid aja-fist-of-the-clouds
bun forge test
```

The full suite passed 27/27 cases, including the exported set and both effects. On an Apple M5 Pro at 2520 × 1575 pixels, Aja measured 3.7 ms idle / 5.5 ms crit median, with p95 4.9 / 6.6 ms against the 16.7 ms limit. The standalone HTML was loaded from disk without page errors, and the ZIP was loaded back for a seven-die render.

Compatibility checks use the repository's Dice So Nice 6.4.5 stand-in, not a live Foundry world. The exporter declares Foundry minimum 12 / verified 14; that declaration is inherited from the repository and is not independent live-world certification. Dice So Nice renders text labels and embossed normals itself, so its font rendering and lighting can differ slightly. See the root README for the harness limitations.
