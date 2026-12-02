// forge serve: the previewer (docs/) locally, uncached, with live reload.
import { startServer } from './lib.mjs';

export async function serve({ opt, log }) {
  const port = +(opt.port || process.env.PORT || 8811), hostname = opt.host || process.env.HOST || '127.0.0.1';
  const live = opt.live !== false;
  // restrict: /@abs/ only reaches files inside the repo (the server may be reachable from other machines)
  const s = await startServer({ port, hostname, restrict: true, live });
  if (opt.json) console.log(JSON.stringify({ url: s.url + '/', port: s.port, live }));
  else log(`Dice Forge previewer: ${s.url}/${live ? '  (live reload: pages reload when docs/ changes)' : ''}\n  open /?theme=<id>, or /?themeUrl=/@abs/<absolute path to a theme .json>; Ctrl-C to stop`);
  await new Promise((done) => { process.once('SIGINT', done); process.once('SIGTERM', done); });
  s.stop();
}
