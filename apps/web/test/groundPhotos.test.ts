// A map's own photo that does not come: said once, and asked for again only if its server did not answer.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Scene } from '@babylonjs/core/scene.js';
import type { WorldWater } from '../src/render/worldWater.ts';

// What is missing is listed here, not sent (platform/errors.ts needs the page).
const ERRORS = 'data:text/javascript,export const said = []; export const reportMissing = (what) => { said.push(what); }; export const reportAsyncError = (error) => { said.push(String(error)); }';
registerHooks({ resolve: (id, context, next) => next(id.endsWith('platform/errors') ? ERRORS : /^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : context.parentURL?.includes('/web/src/') && /^\.\.?\/[\w/]+$/.test(id) ? `${id}.ts` : id, context) });
const { said } = await import(ERRORS) as { said: string[] };
const { AGAIN, groundMaterial } = await import('../src/render/groundMaterial.ts');

const settled = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => { setImmediate(r); }); };

test('a photo is asked for again after a while if the server failed, not if it has none, and not once the map is left', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let status = 503, asked = 0;
  t.mock.method(globalThis, 'fetch', () => { asked++; return Promise.resolve(new Response('', { status })); });
  const scene = new Scene(new NullEngine());
  const make = () => groundMaterial(scene, [{ file: 'places/x/far.jpg', half: 100, pixels: 64 }], new Color3(0, 1, 0), 0, { shade() {} } as unknown as WorldWater, false);
  const material = make();
  assert.equal(scene.getWaitingItemsCount(), 1);
  await settled();
  assert.deepEqual([asked, scene.getWaitingItemsCount()], [1, 0]);
  assert.deepEqual(said, ['photo places/x/far.jpg']);
  t.mock.timers.tick(AGAIN);
  assert.equal(scene.getWaitingItemsCount(), 0); // nothing waits for it any more
  await settled();
  assert.deepEqual([asked, said.length], [2, 1]);
  material.dispose();
  t.mock.timers.tick(AGAIN);
  await settled();
  assert.equal(asked, 2);
  status = 404;
  make();
  await settled();
  t.mock.timers.tick(AGAIN);
  await settled();
  assert.equal(asked, 3);
});
