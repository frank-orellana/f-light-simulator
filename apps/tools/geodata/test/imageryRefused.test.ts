// A photo its source refuses: asked for once, not again for a while. A failed download is no refusal.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';

const cache = mkdtempSync(join(tmpdir(), 'imagery-refused-'));
process.env.F_LIGHT_BUILD_CACHE = cache;
const { bakeSingleImageryTile } = await import('../src/place/worldImagery.ts');

const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, now: Date.now };
let status = 0, asked = 0, late = 0;
globalThis.fetch = (async () => { asked++; return new Response(null, { status }); }) as typeof fetch;
globalThis.setTimeout = ((f: () => void) => setImmediate(f)) as unknown as typeof setTimeout; // no pauses between tries
Date.now = () => real.now() + late;
beforeEach(() => { asked = late = 0; });
after(() => {
  Object.assign(globalThis, { fetch: real.fetch, setTimeout: real.setTimeout });
  Date.now = real.now;
  rmSync(cache, { recursive: true, force: true });
});
/** A photo of four parts from this source. */
const photo = (id: string, x = 1) => bakeSingleImageryTile({ z: 17, x, y: 1 }, [{ id, url: `http://${id}.test/{z}/{x}/{y}`, maxZoom: 18 }]);

test('a source that is gone (410) is asked once for all its photos, and again after a while', async () => {
  status = 410;
  assert.equal(await photo('gone'), undefined);
  assert.equal(await photo('gone', 2), undefined);
  assert.equal(asked, 1);
  late = 11 * 60_000;
  await photo('gone');
  assert.equal(asked, 2);
});

test('a photo refused (400) is asked for once, others of the source still', async () => {
  status = 400;
  await photo('refuses');
  await photo('refuses');
  assert.equal(asked, 4);
  await photo('refuses', 2);
  assert.equal(asked, 8);
});

test('a failed download is tried three times, and again the next time', async () => {
  status = 503;
  await photo('fails');
  await photo('fails');
  assert.equal(asked, 24);
});
