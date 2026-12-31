// The map a start is picked on (ui/startMap.ts), with a canvas that notes what is drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import type { GeoPoint } from '@f-light/core/map';
import { tileRect } from '@f-light/core/worldTiles';

const origin = { lat: 37.62, lon: -122.375 }, SIDE = 400;

/** What the last draw put on the canvas, by tile, once all photos are in; has: the photos there are. */
async function drawn(agent: string, scale: number, has: (zoom: number) => boolean) {
  const { code } = transformSync(readFileSync(new URL('../src/ui/startMap.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'cjs' });
  const modules: Record<string, unknown> = {
    '../platform/errors': { reportAsyncError: (e: unknown) => { throw e; } }, '../platform/placeFiles': {},
    '../render/worldFiles': { fetchPhoto: async (name: string) => (has(Number(name.split('/')[0])) ? name : undefined) },
  };
  for (const name of ['map', 'worldTiles', 'worldWater']) modules[`@f-light/core/${name}`] = await import(`@f-light/core/${name}`);
  let now: { name: string; x: number; y: number; w: number }[] = [], options: { willReadFrequently?: boolean } = {};
  const pen = { setTransform() {}, fillRect() { now = []; }, drawImage: (image: { name: string }, x: number, y: number, w: number) => { now.push({ name: image.name, x, y, w }); } };
  const canvas = { clientWidth: SIDE, clientHeight: SIDE, getContext: (_: string, o = {}) => { options = o; return pen; } };
  const module: { exports: { createStartMap?: (...args: unknown[]) => { show(view: object): void } } } = { exports: {} };
  runInNewContext(code, {
    module, require: (id: string) => modules[id], navigator: { userAgent: agent }, window: { devicePixelRatio: 1 }, requestAnimationFrame: (f: () => void) => setTimeout(f, 0),
    createImageBitmap: async (name: string) => ({ name, close() {} }),
  });
  module.exports.createStartMap!(canvas, { origin, structures: [] }, undefined).show({ x: 0, z: 0, scale });
  await wait(300);
  return { now, options };
}

test('each photo lies where its tile is, and none is drawn that finer ones hide', async () => {
  const { now } = await drawn('Chrome', 12, () => true), zooms = new Set(now.map(({ name }) => name.split('/')[0]));
  assert.equal(zooms.size, 1, `zooms drawn: ${[...zooms].join(', ')}`);
  for (const { name, x, y, w } of now) {
    const [z, tx, ty] = name.split('/').map(Number), r = tileRect(origin as GeoPoint, { z, x: tx, y: ty });
    assert.ok(Math.abs(x + 0.25 - (r.x0 / 12 + SIDE / 2)) < 0.01 && Math.abs(y + 0.25 - (SIDE / 2 - r.z1 / 12)) < 0.01 && Math.abs(w - 0.5 - (r.x1 - r.x0) / 12) < 0.01, name);
  }
});

test('a coarser photo stays where the finer ones are not there', async () => {
  const { now } = await drawn('Chrome', 12, (zoom) => zoom <= 10);
  assert.deepEqual([...new Set(now.map(({ name }) => name.split('/')[0]))], ['10']);
});

test('Firefox draws it with the processor: with its GPU, a phone showed photos in the places of others', async () => {
  assert.equal((await drawn('Mozilla/5.0 (Android 13; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0', 12, () => true)).options.willReadFrequently, true);
  assert.equal((await drawn('Chrome', 12, () => true)).options.willReadFrequently, false);
});
