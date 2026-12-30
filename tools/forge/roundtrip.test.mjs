// `bun test`: the round-trip as one test per theme (same cases as `bun forge test`). Filter with `bun test -t <id>`.
// Cases run concurrently; the session caps open pages at 6 (FORGE_JOBS to change). FORGE_SWIFTSHADER=1: software GL.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readIndex } from './lib.mjs';
import { lintEffectNames, lintEffectSpace, roundtrip } from './checks.mjs';

let rt;
beforeAll(async () => { rt = await roundtrip({ jobs: +(process.env.FORGE_JOBS || 6), swiftshader: !!process.env.FORGE_SWIFTSHADER }); });
afterAll(() => rt?.close());

const expectPass = (r) => {
  expect(r.errors).toEqual([]);
  expect(r.ok).toBe(true);
};
const TIMEOUT = 180_000;

test('effect code uses effect space (SetPieces.local), not world positions', () => expectPass(lintEffectSpace()));
test('effect method names are unique across fx3d.js and fx-*.js', () => expectPass(lintEffectNames()));
test.concurrent('fixture pack (tools/test-packs/dsn-test-pack.zip) loads and plays', async () => expectPass(await rt.fixture()), TIMEOUT);
test.concurrent('the renderer embedded in another page (docs/js/embed.js)', async () => { for (const r of await rt.embed()) expectPass(r); }, TIMEOUT * 2);
for (const { id } of readIndex()) test.concurrent(`${id}: exports, loads back in Dice So Nice, effects play`, async () => expectPass(await rt.theme(id)), TIMEOUT);
