#!/usr/bin/env bun
// Dice Forge CLI. `bun forge help` lists the commands, `bun forge help <command>` (or `<command> --help`) documents one.
// The COMMANDS table below is the single source of truth: argument parsing, validation and help all come from it.
// Runs on Bun (preferred: `bun forge …`) and on Node 22+ (`node tools/forge.mjs …`).
import { EnvError, UsageError } from './forge/lib.mjs';
import * as views from './forge/views.mjs';
import * as checks from './forge/checks.mjs';
import * as themes from './forge/themes.mjs';
import { serve } from './forge/serve.mjs';
import { publish } from './forge/publish.mjs';
import { pack } from './forge/pack.mjs';
import { site } from './forge/site.mjs';

// ---------- options shared by the image commands ----------
const o = (type, arg, help, def) => ({ type, arg, help, def });
const VIEW = {
  dice: o('list', 'list', 'which dice, comma-separated', 'd4,d6,d8,d10,d12,d20,d%'),
  show: o('number', 'n', 'face value turned toward the camera', 'the highest'),
  closeup: o('number', 'k', 'multiply the camera distance by k (<1 = closer)', '1'),
  size: o('size', 'WxH', 'viewport in CSS pixels', '1100x520'),
  scale: o('number', 'n', 'device pixel ratio (images are size × scale pixels)', '2'),
  transparent: o('bool', null, 'no backdrop: PNG with alpha (for docs). Crits are additive light, so film them without it'),
  glow: o('string', 'mode', '"dsn": draw the glow exactly like Dice So Nice (slower)'),
  try: o('string', 'js', 'JavaScript run in the page once the dice are built, with `scene` (the DiceScene) and `THREE` in scope: try a change without editing the theme'),
  out: o('string', 'file', 'output file', './forge-out/<name>'),
  dir: o('string', 'folder', 'output folder (when --out is not given)', './forge-out'),
};
const pick = (keys, over = {}) => ({ ...Object.fromEntries(keys.map((k) => [k, VIEW[k]])), ...over });

const COMMANDS = {
  render: {
    group: 'design', args: '<theme>', min: 0, max: 1, run: views.render,
    summary: 'one image of a theme\'s dice (or a frame of an effect, or a roll)',
    about: `Renders the theme with the real renderer (headless Chromium, SwiftShader: deterministic pixels) and saves a PNG.
By default the whole set, face up, no spin. --effect shows one exact moment of a crit / fumble (stepped clock).
--roll throws the dice with physics and reports the faces they land on. --pack renders a Dice So Nice module zip instead of a theme.`,
    options: {
      ...VIEW,
      effect: o('enum:crit,fumble,hope,fear', 'kind', 'play this effect and shoot it --at ms in (stepped clock: exact); hope / fear: Daggerheart\'s with Hope / with Fear'),
      at: o('number', 'ms', 'with --effect: ms into the effect (default 900); with --roll: ms into the roll (wall clock) instead of waiting for the dice to settle'),
      roll: o('bool', null, 'roll the dice (physics), wait for them to settle, report the results'),
      pack: o('string', 'zip', 'render this Dice So Nice module zip (as Foundry would load it) instead of <theme>'),
      bg: o('string', 'colour', 'solid backdrop colour, e.g. "#00ff00" for chroma-key cut-outs'),
      noshadow: o('bool', null, 'hide the floor shadow (clean cut-outs)'),
      topdown: o('bool', null, 'camera straight above the table'),
      ui: o('bool', null, 'show the previewer\'s UI panel too'),
    },
    prints: 'the PNG path (with --roll, then a line `results [...]`). --json: { file, theme, results?, pageErrors }',
    examples: ['bun forge render yashid-codex --dice d20 --closeup 0.75 --show 20', 'bun forge render marxim-oni-bane --dice d20 --effect crit --at 1200', 'bun forge render docs/themes/fenwick/dunamancy.json --transparent --out shots/dun.png'],
  },
  sheet: {
    group: 'design', args: '<theme> [<theme> …]', min: 1, run: views.sheet,
    summary: 'several themes side by side in one labelled image (compare variants)',
    about: 'One render per theme (same flags as render), laid out in a grid with each theme\'s name and id under it.',
    options: { ...pick(['dice', 'show', 'closeup', 'size', 'scale', 'transparent', 'glow', 'try', 'out', 'dir']), cols: o('number', 'n', 'columns in the grid', '1') },
    prints: 'the PNG path. --json: { file, themes, pageErrors: { <id>: [...] } }',
    examples: ['bun forge sheet yashid-pearl legoless-moonstone --cols 2'],
  },
  film: {
    group: 'design', args: '<theme>', min: 1, max: 1, run: views.film,
    summary: 'an effect over time, as one contact sheet of labelled frames',
    about: `Plays the crit, the fumble, or the dice's own idle animation (fireworks, gears…) and shoots it at each time in --times.
Time is stepped (a virtual clock drives the app's own tick), so each frame shows exactly the moment on its label,
however slow the software renderer is. --realtime uses the wall clock instead (labels then say when a frame was really taken).`,
    options: {
      effect: o('enum:crit,fumble,hope,fear,idle', 'kind', 'what to play (hope / fear: Daggerheart\'s with Hope / with Fear)', 'crit'),
      times: o('list', 'ms,ms…', 'frame times in ms', 'crit/fumble 250,600,1000,1500,2200,3000; idle 500,2000,4000,6000,8000,10000'),
      step: o('number', 'ms', 'clock tick size', '33'),
      realtime: o('bool', null, 'wall-clock frames instead of the stepped clock'),
      ...pick(['dice', 'closeup', 'size', 'scale', 'show', 'transparent', 'glow', 'try', 'out', 'dir']),
      dice: o('list', 'list', 'which dice', 'd20'), closeup: o('number', 'k', 'camera distance factor', '0.6'), size: o('size', 'WxH', 'one frame\'s viewport', '640x460'),
    },
    prints: 'the PNG path (forge-out/<theme>-<effect>.png). --json: { file, theme, effect, frames: [{ ms, at }], pageErrors }',
    examples: ['bun forge film marxim-oni-bane --effect crit', 'bun forge film fenwick-midnight-glass --effect idle --times 500,1500,3000'],
  },
  clip: {
    group: 'design', args: '<theme> [theme…]', min: 1, max: Infinity, run: views.clip,
    summary: 'a looping animated WebP (shows inline on GitHub): the dice turning, or an effect; several themes tile into one',
    about: `idle (default) turns the dice once round while their own animation plays, so the loop closes; crit / fumble play the
effect. Stepped clock, so the timing is exact. Frames are drawn at --supersample × the size, averaged down (smooth
shadows and edges), encoded by cwebp (or Chromium without it) and muxed into one animated WebP
(alpha kept with --transparent). Several themes are filmed on the same clock and tiled into one clip, --size each,
--cols per row, --captions (the set's name) under each: one image to load, playing in sync. --still takes one
frame instead. An --out ending in .avif encodes with ffmpeg's AV1 instead: several times smaller (frames are coded
against each other), opaque only. The README's media (tools/readme-media.sh), at twice their display size so they
stay sharp on retina screens: the sets as tiled --still images, the crits as one AVIF clip.
With cwebp installed (brew install webp) each frame is encoded by it; keep --alpha-quality at 0.8 or more on
transparent clips: below that cwebp quantizes the alpha channel and soft shadows turn to grain.`,
    options: {
      effect: o('enum:idle,crit,fumble,hope,fear', 'kind', 'what to play', 'idle'),
      fps: o('number', 'n', 'frames per second', '20'),
      duration: o('number', 'ms', 'clip length', 'idle 6000, effects 4000'),
      turn: o('number', 'n', 'full turns of the dice over the clip (0 = hold still)', 'idle 1, effects 0'),
      quality: o('number', '0-1', 'WebP colour quality', '0.85'),
      'alpha-quality': o('number', '0-1', 'WebP transparency quality (with cwebp installed; Chromium keeps it lossless)', '0.8'),
      supersample: o('number', 'n', 'draw at n× the output resolution and average down (1 = off)', '2'),
      still: o('bool', null, 'one frame instead of a clip (a still WebP), taken --duration in', '1500 ms'),
      crf: o('number', 'n', '.avif --out: AV1 quality, lower is better (opaque clips only)', '30'),
      cols: o('number', 'n', 'several themes: tiles per row', 'all in one row'),
      gap: o('number', 'px', 'several themes: space between tiles', '8'),
      captions: o('bool', null, 'several themes: the set\'s name under each tile ("Fenwick · Firebrand"), in a grey that reads on light and dark pages'),
      ...pick(['dice', 'closeup', 'size', 'scale', 'show', 'transparent', 'glow', 'try', 'out', 'dir']),
      dice: o('list', 'list', 'which dice', 'd20'), closeup: o('number', 'k', 'camera distance factor', '0.5'), size: o('size', 'WxH', 'viewport', '360x360'),
    },
    prints: 'the WebP path (forge-out/<theme>-<effect>.webp, or clips-<effect>.webp for several), frame count, pixel size and bytes. --json: { file, themes, effect, frames, bytes, pageErrors }',
    examples: ['bun forge clip damage-acid --transparent --size 150x150 --closeup 0.34 --fps 24 --duration 4000 --scale 2', 'bun forge clip damage-acid damage-frost damage-fire damage-lightning --cols 4 --captions --transparent --size 150x150 --closeup 0.34 --fps 24 --duration 4000 --scale 2', 'bun forge clip fenwick-dunamancy --effect crit --size 400x300 --closeup 1 --fps 24 --scale 2'],
  },
  link: {
    group: 'design', args: '<theme>', min: 1, max: 1, run: themes.link,
    summary: 'an online previewer URL with the whole theme inside (share with a human)',
    about: 'Inlines the theme\'s local assets as data: URLs, deflates it into the URL hash of the public previewer. Nothing is uploaded.',
    options: {},
    prints: 'the URL (warns on stderr when it is over 60 KB). --json: { url, length }',
    examples: ['bun forge link yashid-pearl'],
  },
  site: {
    group: 'design', args: '[<theme> …]', min: 0, run: site,
    summary: 'the whole previewer as ONE self-contained HTML file (no server): open it, attach it, publish it',
    about: `Bundles the previewer (with any new sculpt kinds and effects in docs/js), the themes given (all registered ones when
none) with their images, the models and environment map, and the Foundry export's runtime into one .html file. It
works from disk (file://), as a claude.ai artifact or on any static host: the user can spin, roll, play the crit and
fumble, and download the Dice So Nice module. Use it instead of \`link\` whenever the user can't open a local server,
the theme has its own code, or its link is too long. The first theme is the one the page opens on.`,
    options: {
      title: o('string', 'text', 'page title', '"<theme name> — Dice Forge"'),
      artifact: o('bool', null, 'for a claude.ai artifact: a folder of plain files instead (index.html, app.js with only the kind modules these sets use, unminified; three.js from jsDelivr; the themes and their images; no Foundry export). Publish index.html with the other files as `files`; it prints how many lines there are to read first'),
      'no-export': o('bool', null, 'leave out the Foundry export (a smaller page; the button is hidden)'),
      fumbles: o('list', 'preset,preset…', 'also one entry per fumble preset (the theme with that fumble forced), to compare them in one page'),
      crits: o('list', 'preset,preset…', 'the same for crit presets'),
      out: VIEW.out, dir: VIEW.dir,
    },
    prints: 'the HTML path, then the theme count and size (--artifact: the folder, its files and the lines to read). --json: { file, bytes, themes, defaultTheme } (--artifact: { dir, files, lines, left, themes, defaultTheme })',
    examples: ['bun forge site fenwick-firebrand', 'bun forge site docs/themes/aja/aja.json --out aja.html', 'bun forge site fenwick-firebrand --artifact --fumbles backfire,ferretSneeze,blowOnCoals'],
  },
  new: {
    group: 'design', args: '<id>', min: 1, max: 1, run: themes.newTheme,
    summary: 'start a theme as a copy of another (asset paths fixed up)',
    about: 'Writes docs/themes/<first part of id>/<id>.json (or --dir). It is not in the site\'s picker until you add it to docs/themes/index.json.',
    options: { from: o('string', 'theme', 'theme to copy', 'yashid-illumination'), dir: o('string', 'folder', 'where to write it', 'docs/themes/<first part of id>') },
    prints: 'the new file and the index.json entry to add. --json: { file, from, indexEntry }',
    examples: ['bun forge new fenwick-ember --from fenwick-firebrand'],
  },
  kind: {
    group: 'design', args: '<name>', min: 1, max: 1, run: themes.kind,
    summary: 'scaffold a new sculpt kind (a die "made of" something) and its effects module',
    about: `Creates docs/js/matter-<name>.js (the die's build) and docs/js/fx-<name>.js (its crit / fumble set pieces) and registers
them in matter.js, fx3d.js and export-dsn.js (shipped in the Foundry module). Use it in a theme: "sculpt": [{ "kind": "<name>" }].`,
    options: {},
    prints: 'what was created and registered. --json: { kind, created, registered }',
    examples: ['bun forge kind dunamancy'],
  },
  list: {
    group: 'design', args: '', min: 0, max: 0, run: themes.list,
    summary: 'the themes registered in docs/themes/index.json',
    about: 'One line per theme: id, name, file (relative to docs/themes/).',
    options: {},
    prints: 'id, name and file per line. --json: [{ id, name, group, file }]',
    examples: ['bun forge list', 'bun forge list --json'],
  },
  check: {
    group: 'verify', args: '<theme> [<theme> …]', min: 1, run: checks.check,
    summary: 'validate, export as a Dice So Nice module, load it back, play the effects',
    about: `Static checks (required fields, assets exist, numeral contrast, known sculpt kinds), then an export through the site's own
exporter, loaded back through the Dice So Nice compatibility layer, crit and fumble played; any page error fails it.
Runs on the real GPU on macOS. Pass several themes in one call: they share one browser and run --jobs at a time.`,
    options: { jobs: o('number', 'n', 'themes checked at once', '4'), glow: VIEW.glow, try: VIEW.try, dir: o('string', 'folder', 'where the exported zips go', './forge-out') },
    prints: '✓ or ✗ per theme, with each problem. Exit 1 if any fails. --json: { ok, themes: [{ id, ok, problems, effects, zip }] }',
    examples: ['bun forge check fenwick-dunamancy damage-acid'],
  },
  perf: {
    group: 'verify', args: '<theme> [<theme> …]', min: 1, run: checks.perf,
    summary: 'frame time on the real GPU, idle and during the crit, against the 60 fps budget',
    about: `A laptop-sized window at retina density with a full set of dice: median and p95 frame time idle, then during the crit on
every die at once. Fails (exit 1) when a p95 is over --budget: every theme must hold 60 fps. --profile adds the ms saved
by hiding each kind of piece, the bloom pass, glass transmission and shadows (GPU timer queries are unreliable on
ANGLE/Metal, so cost is measured by switching things off and timing GPU-synced frames). Compare against a baseline
theme in the same call (e.g. damage-acid): numbers vary between machines.`,
    options: {
      budget: o('number', 'ms', 'max p95 frame time', '16.7'), profile: o('bool', null, 'cost of each kind of piece'),
      size: o('size', 'WxH', 'window', '1440x900'), scale: o('number', 'n', 'device pixel ratio', '2'), dice: VIEW.dice, glow: VIEW.glow, try: VIEW.try,
    },
    prints: '✓/✗ per theme with idle and crit median / p95 ms, then the GPU and canvas size. --json: { ok, budget, gpu, px, themes: [{ id, ok, idle, crit, worstP95, pieces?, pageErrors }] }',
    examples: ['bun forge perf damage-acid legoless-starlit', 'bun forge perf fenwick-dunamancy --profile'],
  },
  test: {
    group: 'verify', args: '[<id> …]', min: 0, run: checks.test,
    summary: 'round-trip every registered theme (or the ids given): export, load in Dice So Nice, play effects',
    about: `<id>: a theme id from docs/themes/index.json (\`bun forge list\`); no ids = all of them.
Exports each theme with the previewer's own Export button, loads the zip back through the Dice So Nice
compatibility layer, plays its crit and fumble (screenshots of each), and fails on any page error. Also loads the
hand-written fixture pack (tools/test-packs/dsn-test-pack.zip) and lints effect code for world-space positions.
The id \`embed\` (included when no ids are given) checks the renderer as another web app embeds it: docs/js/embed.js on a
bare page, disposed, paused, rolled to chosen results, with the page's own fonts and effects.
Runs --jobs pages at once, on the GPU on macOS (~30 s for everything). Same cases as \`bun test\`
(tools/forge/roundtrip.test.mjs, which filters with -t <id>).`,
    options: {
      only: o('list', 'id,id…', 'same as listing the themes as arguments'),
      jobs: o('number', 'n', 'pages at once', '6'),
      swiftshader: o('bool', null, 'force the software renderer (what Linux CI has anyway)'),
      out: o('string', 'folder', 'where zips and screenshots go', 'tools/test-packs/out'),
    },
    prints: 'PASS/FAIL per case with its effects and errors, then "N/M passed". Exit 1 if any fails. --json: { ok, passed, total, outDir, results: [{ label, ok, theme, effects, errors, screenshots }] }',
    examples: ['bun forge test', 'bun forge test damage-acid legoless-starlit --json', 'bun forge test embed'],
  },
  export: {
    group: 'ship', args: '<theme>', min: 1, max: 1, run: themes.exportCmd,
    summary: 'the Foundry (Dice So Nice) module zip for one theme',
    about: 'The same export as the previewer\'s Export button: a zip with the module folder inside, ready to unzip into Foundry\'s Data/modules/.',
    options: { out: VIEW.out, dir: VIEW.dir, try: VIEW.try },
    prints: 'the zip path. --json: { file, module, bytes, pageErrors }',
    examples: ['bun forge export yashid-codex --out /tmp/codex.zip'],
  },
  publish: {
    group: 'ship', args: '', min: 0, max: 0, run: publish,
    summary: 'build every module + the combined packs into dist/foundry/ (--release: GitHub release)',
    about: `Builds each registered theme's module and the packs (puck-offs-dice, forge-damage-dice, tu-quoque-fili-dice; their theme lists live in
tools/forge/publish.mjs) into dist/foundry/<id>.zip + <id>.json with a date-based version, and rewrites the install page
docs/foundry/index.html. The renderer's package (see pack) goes along as dice-forge.tgz. --release then publishes them as
a new GitHub release (gh CLI with push access); installs follow releases/latest, so Foundry offers the update. Without --release nothing leaves this machine. CI runs this on push to main.`,
    options: { only: o('list', 'id,id…', 'only these themes (no combined packs)'), release: o('bool', null, 'publish a GitHub release (needs `gh auth login`)') },
    prints: 'a line per module built, then the summary. --json: { version, dir, modules: [{ id, name, bundle, manifest }], release }',
    examples: ['bun forge publish', 'bun forge publish --only damage-acid'],
  },
  pack: {
    group: 'ship', args: '', min: 0, max: 0, run: pack,
    summary: 'the renderer alone as an installable package (dice-forge.tgz) for other web apps',
    about: `docs/js/embed.js with the modules it imports, the files they load and the themes; no previewer, Foundry export or CLI. An app
installs it from the path (npm install ./dice-forge.tgz); see docs/EMBEDDING.md. publish --release adds it to the GitHub release.`,
    options: { out: o('string', 'file', 'output file', 'dist/dice-forge.tgz') },
    prints: 'the .tgz path, then its version and size. --json: { file, version, modules, bytes }',
    examples: ['bun forge pack', 'bun forge pack --out ../my-app/dice-forge.tgz'],
  },
  og: {
    group: 'ship', args: '', min: 0, max: 0, run: views.og,
    summary: 'rebuild the share card docs/og-image.png from the current themes',
    about: 'One d20 per party theme, 20 face up, feathered next to the title, 1200×630. Re-run after changing those themes.',
    options: { out: o('string', 'file', 'output file', 'docs/og-image.png') },
    prints: 'the PNG path. --json: { file }',
    examples: ['bun forge og'],
  },
  serve: {
    group: 'run', args: '', min: 0, max: 0, run: serve,
    summary: 'the previewer locally, uncached, with live reload',
    about: `Serves docs/ (the online previewer) until Ctrl-C. Pages reload when anything under docs/ changes (themes, js, css).
Open /?theme=<id> for a registered theme, or /?themeUrl=/@abs/<absolute path to a .json> for any theme file in the repo.`,
    options: {
      port: o('number', 'n', 'port', '$PORT or 8811'), host: o('string', 'addr', 'address to listen on', '$HOST or 127.0.0.1'),
      live: o('bool', null, 'live reload (on by default; --no-live turns it off)', 'on'),
    },
    prints: 'the URL, then runs until stopped. --json: one line { url, port, live } as soon as it listens',
    examples: ['bun forge serve', 'PORT=9000 bun forge serve --no-live'],
  },
  help: {
    group: 'run', args: '[<command>]', min: 0, max: 1, run: null,
    summary: 'this list, or one command\'s flags, output and examples',
    about: 'Every command also takes --help. `help --json` prints the whole command table (flags, defaults, outputs) as JSON.',
    options: {},
    prints: 'help text. --json: the command table',
    examples: ['bun forge help check', 'bun forge render --help'],
  },
};
const GLOBAL = { json: o('bool', null, 'machine-readable: one JSON document on stdout, human text on stderr'), help: o('bool', null, 'this help') };

// ---------- help ----------
const optLine = (k, s) => {
  const flag = s.type === 'bool' ? `--${k}` : `--${k} <${s.arg || s.type.replace(/^enum:/, '').replace(/,/g, '|')}>`;
  const choices = s.type.startsWith('enum:') ? ` (${s.type.slice(5).split(',').join(' | ')})` : '';
  return `  ${flag.padEnd(24)} ${s.help}${choices}${s.def ? ` [default: ${s.def}]` : ''}`;
};
function helpAll() {
  const groups = { design: 'design', verify: 'verify', ship: 'ship', run: 'run' };
  const lines = [
    'Dice Forge: design 3D dice themes and their animations, render them with the real renderer (headless Chromium),',
    'check them, and ship them to Foundry VTT (Dice So Nice!).',
    '',
    'usage: bun forge <command> [arguments] [--flags]        (also: bun run forge …, node tools/forge.mjs …)',
  ];
  for (const [g, title] of Object.entries(groups)) {
    lines.push('', title);
    for (const [name, c] of Object.entries(COMMANDS)) if (c.group === g) lines.push(`  ${(name + ' ' + c.args).padEnd(30)} ${c.summary}`);
  }
  lines.push('',
    '<theme> is an id from docs/themes/index.json (`bun forge list`) or a path to a theme .json file.',
    'Every command takes --help and --json (one JSON document on stdout; human text goes to stderr).',
    'Images, zips and clips go to ./forge-out/ unless --out / --dir say otherwise.',
    'Each call starts a browser (~3 s): batch themes into one call (`check a b c`, `perf a b`, `sheet a b`).',
    '',
    'exit codes: 0 ok · 1 a check failed (check, perf, test) · 2 bad usage (the message says what to fix)',
    '            3 missing setup (browser, port in use) · 4 unexpected error (renderer crash, timeout)',
    '',
    'bun forge help <command> for its flags, output and examples.');
  return lines.join('\n');
}
function helpOne(name) {
  const c = COMMANDS[name];
  const lines = [`bun forge ${name}${c.args ? ' ' + c.args : ''}${Object.keys(c.options).length ? ' [flags]' : ''}`, '', c.summary + '.', '', c.about];
  if (/<theme>/.test(c.args)) lines.push('', '<theme>: an id from docs/themes/index.json (`bun forge list`) or a path to a theme .json file.');
  lines.push('', 'flags');
  for (const [k, s] of Object.entries(c.options)) lines.push(optLine(k, s));
  for (const [k, s] of Object.entries(GLOBAL)) lines.push(optLine(k, s));
  lines.push('', 'prints', '  ' + c.prints, '', c.examples.length > 1 ? 'examples' : 'example', ...c.examples.map((e) => '  ' + e));
  return lines.join('\n');
}

// ---------- arguments ----------
function parse(name, argv) {
  const spec = { ...COMMANDS[name].options, ...GLOBAL };
  const pos = [], opt = {};
  const bad = (msg) => { throw new UsageError(`${name}: ${msg}`, `see \`bun forge help ${name}\``); };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { opt.help = true; continue; }
    if (!a.startsWith('--') || a === '--') { pos.push(a); continue; }
    let [k, v] = a.slice(2).split(/=(.*)/s);
    let neg = false;
    if (!spec[k] && k.startsWith('no-') && spec[k.slice(3)]?.type === 'bool') { k = k.slice(3); neg = true; }
    const s = spec[k];
    if (!s) {
      const near = Object.keys(spec).find((x) => x.startsWith(k.slice(0, 3)));
      bad(`unknown flag --${k}${near ? ` (did you mean --${near}?)` : ''}`);
    }
    if (s.type === 'bool') {
      if (v != null) bad(`--${k} takes no value`);
      opt[k] = !neg; continue;
    }
    if (v == null) {
      if (i + 1 >= argv.length || (argv[i + 1].startsWith('--') && s.type !== 'string')) bad(`--${k} needs a value <${s.arg || s.type}>`);
      v = argv[++i];
    }
    if (s.type === 'number' && !Number.isFinite(+v)) bad(`--${k} must be a number, got "${v}"`);
    if (s.type === 'size' && !/^\d+x\d+$/.test(v)) bad(`--${k} must look like 1100x520, got "${v}"`);
    if (s.type.startsWith('enum:') && !s.type.slice(5).split(',').includes(v)) bad(`--${k} must be one of ${s.type.slice(5).split(',').join(', ')}; got "${v}"`);
    opt[k] = v;
  }
  const { min = 0, max = Infinity } = COMMANDS[name];
  if (!opt.help && pos.length < min) bad(`missing ${COMMANDS[name].args}`);
  if (pos.length > max) bad(`unexpected argument${pos.length - max > 1 ? 's' : ''}: ${pos.slice(max).join(' ')}${max ? '' : ' (this command takes none)'}`);
  return { pos, opt };
}

// ---------- main ----------
const [first, ...rest] = process.argv.slice(2);
const wantsJson = process.argv.includes('--json');
const emit = (x) => console.log(JSON.stringify(x, null, 2));
let code = 0;
try {
  if (!first || first === '--help' || first === '-h') { console.log(helpAll()); }
  else if (first === 'help' || first === '--json') {
    const { pos, opt } = parse('help', first === 'help' ? rest : process.argv.slice(2));
    if (pos[0] && !COMMANDS[pos[0]]) throw new UsageError(`no command "${pos[0]}"`, 'run `bun forge help` for the list');
    if (opt.json) emit(Object.fromEntries(Object.entries(pos[0] ? { [pos[0]]: COMMANDS[pos[0]] } : COMMANDS).map(([n, { run, group, min, max, ...c }]) => [n, { ...c, options: { ...c.options, ...GLOBAL } }])));
    else console.log(pos[0] ? helpOne(pos[0]) : helpAll());
  } else if (!COMMANDS[first]) {
    const near = Object.keys(COMMANDS).filter((n) => n[0] === first[0]);
    throw new UsageError(`no command "${first}"${near.length ? ` (did you mean ${near.join(' or ')}?)` : ''}`, 'run `bun forge help` for the list');
  } else {
    const { pos, opt } = parse(first, rest);
    if (opt.help) console.log(helpOne(first));
    else {
      const log = opt.json ? (...a) => console.error(...a) : (...a) => console.log(...a);
      const result = await COMMANDS[first].run({ pos, opt, log });
      if (result && typeof result === 'object' && 'exitCode' in result) { code = result.exitCode; delete result.exitCode; }
      if (opt.json && result !== undefined) emit(result);
    }
  }
} catch (e) {
  const known = e instanceof UsageError || e instanceof EnvError;
  code = known ? e.exit : 4;
  const message = known ? e.message : e?.message?.split('\n')[0] || String(e);
  console.error(`forge: ${message}${e.hint ? `\n  → ${e.hint}` : ''}`);
  if (!known && process.env.FORGE_DEBUG) console.error(e.stack);
  else if (!known) console.error('  (FORGE_DEBUG=1 for the stack trace)');
  if (wantsJson) emit({ ok: false, error: message, hint: e.hint ?? null, exitCode: code });
}
process.exitCode = code; // not process.exit(): let a long --json document finish writing to a pipe
