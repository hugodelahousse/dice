#!/usr/bin/env node
// Serve the previewer (docs/) locally with caching off, so edits to themes and shaders show on reload.
//   npm run serve                  → http://localhost:8811 (or $PORT / $HOST, e.g. when run behind a proxy)
//   open /?theme=<id>              a registered theme;  /?themeUrl=/@abs/<absolute path to a .json>  any theme file
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docs = path.join(root, 'docs');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary', '.zip': 'application/zip', '.hdr': 'application/octet-stream', '.woff2': 'font/woff2' };

http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  // /@abs/<path>: any file inside the repo (themes being worked on outside docs/, like forge's --themeUrl)
  let f = u.startsWith('/@abs/') ? path.resolve(u.slice(5)) : path.join(docs, path.normalize(u));
  if (!f.startsWith(u.startsWith('/@abs/') ? root : docs)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  // CORS on: a live Foundry page can load a freshly built module from here (see the dice-designer skill)
  res.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
  fs.createReadStream(f).pipe(res);
}).listen(+(process.env.PORT || 8811), process.env.HOST || '127.0.0.1', function () {
  const { address, port } = this.address();
  console.log(`Dice Forge previewer: http://${address.includes(':') ? `[${address}]` : address}:${port}/`);
});
