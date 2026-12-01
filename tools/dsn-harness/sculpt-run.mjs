import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const pw = createRequire('/home/user/dice/')('playwright');
// Renders an exported pack's sculpted dice (theme.sculpt) inside Dice So Nice's real DiceScene: its three.js, log depth,
// bloom pipeline and transparent canvas. Setup as in README.md (DSN_WORK holds dsn-src and three), then:
//   node tools/forge.mjs export <id> --out $DSN_WORK/x-<id>.zip && (mkdir -p $DSN_WORK/x-<id> && cd $DSN_WORK/x-<id> && unzip -oq ../x-<id>.zip)
//   DSN_WORK=… node tools/dsn-harness/sculpt-run.mjs <id> <theme file under docs/themes> <out prefix> 500,2500
import { fileURLToPath } from 'node:url';
const S = process.env.DSN_WORK || '/tmp/dsn-harness', HERE = path.dirname(fileURLToPath(import.meta.url));
const map = [['/dsn/', S + '/dsn-src/module/'], ['/modules/dice-so-nice/', S + '/dsn-src/module/'], ['/three/', S + '/three/'], ['/themes/', path.join(HERE, '../../docs/themes/')], ['/x-', S + '/x-'], ['/', HERE + '/']];
const MIME = { '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html', '.webp': 'image/webp', '.png': 'image/png', '.hdr': 'application/octet-stream' };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); const [pre, dir] = map.find(([p]) => u.startsWith(p)); const f = path.join(dir, u.slice(pre.length));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => srv.listen(0, r));
const [, , id, file, out, times] = process.argv;
const rt = fs.readdirSync(`${S}/x-${id}/${id}-dice/scripts`).find((d) => d.startsWith('rt-'));
const b = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 560, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.goto(`http://localhost:${srv.address().port}/sculpt.html?sculpt=${encodeURIComponent(`/x-${id}/${id}-dice/scripts/${rt}/js/sculpt.js`)}&theme=${encodeURIComponent('/themes/' + file)}`);
const ok = await p.waitForFunction(() => window.ready, null, { timeout: 60000 }).then(() => true).catch(() => false); console.log('ready', ok, await p.evaluate(() => JSON.stringify({ errs: window.errs, stage: window.stage, kids: window.dsKids })));
const t0 = Date.now();
for (const t of times.split(',').map(Number)) { await p.waitForTimeout(Math.max(0, t - (Date.now() - t0))); await p.screenshot({ path: `${out}-${t}.png` }); }
console.log(id, 'errors:', [...new Set(errs)].filter((e) => !/GPU stall|ReadPixels/.test(e)).slice(0, 4));
await b.close(); srv.close();
