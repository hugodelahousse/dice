// forge pack: the renderer alone as an installable package (docs/EMBEDDING.md), a .tgz any package manager takes from a
// URL or a path. It holds docs/js/embed.js and what that imports, the files those load, and the themes: no previewer
// page, no Foundry export, no CLI. `forge publish --release` puts it in the same GitHub release as the modules.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { docs, root } from './lib.mjs';

const manifest = () => JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const fromRoot = (f) => path.relative(root, f).split(path.sep).join('/');

/** embed.js and every module it reaches (paths from the repo root), and who imports each file of docs/vendor. */
export function embedModules() {
  const files = new Set(), vendor = new Map(), todo = [path.join(docs, 'js/embed.js')];
  for (let f; (f = todo.pop());) {
    if (files.has(fromRoot(f))) continue;
    files.add(fromRoot(f));
    for (const [, rel] of fs.readFileSync(f, 'utf8').matchAll(/^(?:import|export)\b[^'"()=;]*['"](\.[^'"]+)['"]/gm)) {
      const to = path.resolve(path.dirname(f), rel);
      if (fromRoot(to).startsWith('docs/vendor/') && !fromRoot(f).startsWith('docs/vendor/')) vendor.set(fromRoot(to), fromRoot(f));
      todo.push(to);
    }
  }
  return { files: [...files].sort(), vendor };
}

/** The date-based version of a release (2026.12.30.956) as npm wants versions, three numbers: 2026.1230.956. */
const semver = (version) => { const [y, m, d, time] = version.split('.').map(Number); return `${y}.${m * 100 + d}.${time}`; };

/** Write the package to `file`. version: the release's, see forge publish. */
export function packRenderer(file, version) {
  const stage = path.join(root, 'dist/package');
  fs.rmSync(stage, { recursive: true, force: true });
  const { files } = embedModules();
  for (const f of [...files, 'docs/env', 'docs/models', 'docs/audio', 'docs/themes', 'docs/EMBEDDING.md']) fs.cpSync(path.join(root, f), path.join(stage, 'package', f), { recursive: true });
  const { bin, scripts, devDependencies, ...pkg } = manifest(); // (what only this repo uses)
  fs.writeFileSync(path.join(stage, 'package/package.json'), JSON.stringify({ ...pkg, version: semver(version) }, null, 2) + '\n');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  execFileSync('tar', ['-czf', file, '-C', stage, 'package']);
  fs.rmSync(stage, { recursive: true, force: true });
  return { file, version: semver(version), modules: files.length, bytes: fs.statSync(file).size };
}

/** Date-based: every release is newer than the one before. */
export function releaseVersion(now = new Date()) {
  return `${now.getUTCFullYear()}.${now.getUTCMonth() + 1}.${now.getUTCDate()}.${now.getUTCHours() * 100 + now.getUTCMinutes()}`;
}

export async function pack({ opt, log }) {
  const r = packRenderer(path.resolve(opt.out || path.join(root, 'dist/dice-forge.tgz')), releaseVersion());
  log(r.file);
  log(`dice-forge ${r.version}: ${r.modules} modules, ${(r.bytes / 1048576).toFixed(1)} MB`);
  return r;
}
