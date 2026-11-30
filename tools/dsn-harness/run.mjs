import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const require = createRequire('/home/user/dice/');
const pw = require('playwright');
const S = process.env.DSN_WORK || '/tmp/dsn-harness'; // DSN_SRC + three + pack live here (see README)
const map = [['/dsn/', (process.env.DSN_SRC || S + '/dsn-src') + '/module/'], ['/modules/dice-so-nice/', (process.env.DSN_SRC || S + '/dsn-src') + '/module/'], ['/three/', process.env.THREE_DIR || S + '/three/'], ['/pack/', S + '/pack/'], ['/', new URL('.', import.meta.url).pathname]];
const MIME = { '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html', '.webp': 'image/webp', '.png': 'image/png', '.hdr': 'application/octet-stream', '.glb': 'model/gltf-binary' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  const [pre, dir] = map.find(([p]) => u.startsWith(p));
  const f = path.join(dir, u.slice(pre.length));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
await new Promise((r) => srv.listen(0, r));
const [, , out, query, times] = process.argv;
const b = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 420 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(`http://localhost:${srv.address().port}/harness.html?${query}`);
await p.waitForFunction(() => window.ready, null, { timeout: 30000 }).catch(e => { console.log('ERRS', errs); throw e; });
await p.waitForTimeout(500);
await p.evaluate(() => window.startFx());
const t0 = Date.now();
for (const t of (times || '600').split(',').map(Number)) { await p.waitForTimeout(Math.max(0, t - (Date.now() - t0))); await p.screenshot({ path: `${out}-${t}.png` }); }
console.log(JSON.stringify(await p.evaluate(()=>window.inspect && window.inspect())));
console.log('errors:', [...new Set(errs)].slice(0, 5));
await b.close(); srv.close();
