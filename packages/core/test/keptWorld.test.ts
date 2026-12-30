// Another flight on the same map makes another world of it: what finds its trees and buildings is used again, and answers the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { withTerrain, type FieldMap, type Structure, type Tree } from '../src/map.ts';
import type { Vec3 } from '../src/math.ts';
import type { Terrain } from '../src/terrain.ts';
import { TOWN_AIRFIELD as TEST_FIELD } from '../src/town.ts';
import { fieldWorld, touch, type World } from '../src/world.ts';
import { WorldGround } from '../src/worldTiles.ts';

const terrain: Terrain = { count: 2, chunk: 500, step: 0.01, chunks: Array.from({ length: 4 }, (_, i) => ({ size: 9, heights: Float32Array.from({ length: 81 }, (_, k) => 3 * Math.sin(k + i)) })) };
const houses: Structure[] = Array.from({ length: 200 }, (_, i) => ({ kind: 'house', x: Math.sin(i * 9.1) * 400, z: Math.cos(i * 5.3) * 400, width: 9, length: 12, heading: i, top: 5, ridge: 8, surface: 'concrete' }));
const trees: Tree[] = Array.from({ length: 900 }, (_, i) => ({ x: Math.sin(i * 1.7) * 450, z: Math.cos(i * 2.9) * 450, height: 8 + i % 9 }));
const map = (): FieldMap => withTerrain({ ...TEST_FIELD, origin: { lat: 42, lon: -70, elevation: 0 }, structures: houses, trees: [] }, terrain);
/** What a world answers at many points: in the air, in trees, in houses and under the ground. */
const answers = (world: World) => Array.from({ length: 6000 }, (_, i) => {
  const p: Vec3 = [Math.sin(i * 0.77) * 460, (i % 17) - 2, Math.cos(i * 1.31) * 460], out = touch();
  world.touchAt(p, out);
  return [world.heightAt(p[0], p[2]), out.depth, ...out.normal, out.surface, out.waterDepth];
});
/** The list, and how many times one of its trees is looked at. */
function counted(list: readonly Tree[]) {
  const seen = { reads: 0 };
  return { seen, list: new Proxy(list, { get: (all, key, me) => { if (typeof key === 'string' && /^\d+$/.test(key)) seen.reads++; return Reflect.get(all, key, me) as unknown; } }) };
}
const hits = (list: (string | number)[][], surface: string) => list.filter((a) => a[5] === surface && Number(a[1]) > 0).length;

test('a second world of a map answers as the first, and sorts no tree again', () => {
  const on = map(), { list, seen } = counted(trees), first = answers(fieldWorld(on, list));
  assert.ok(hits(first, 'tree') > 20 && hits(first, 'concrete') > 20 && hits(first, 'grass') > 20);
  seen.reads = 0;
  assert.deepEqual(answers(fieldWorld(on, list)), first);
  assert.equal(seen.reads, 0);
  assert.deepEqual(answers(fieldWorld({ ...on }, trees)), first, 'as one made anew');
});

test('other trees, a race\'s gates and another map are never mixed up', () => {
  const on = map(), all = answers(fieldWorld(on, trees)), bare = answers(fieldWorld(on, []));
  assert.equal(hits(bare, 'tree'), 0);
  assert.equal(hits(bare, 'concrete') > 20, true);
  const gate: Structure = { kind: 'building', x: 0, z: 0, width: 300, length: 300, top: 90, surface: 'concrete' };
  assert.ok(hits(answers(fieldWorld(on, trees, [gate])), 'concrete') > 2 * hits(all, 'concrete'));
  assert.deepEqual(answers(fieldWorld(on, trees)), all, 'the gates are gone again');
  const empty = { ...on, structures: [] };
  assert.equal(hits(answers(fieldWorld(empty, trees)), 'concrete'), 0);
  assert.deepEqual(answers(fieldWorld(on, trees)), all);
});

test('what stands on the streamed world is found by every world of the map, also what comes later', () => {
  const on: FieldMap = { ...map(), structures: [], world: new WorldGround({ lat: 42, lon: -70, elevation: 0 }) }, there: Vec3 = [120, 4, -80], box: Structure = { kind: 'building', x: 120, z: -80, width: 20, length: 20, top: 30, surface: 'concrete' };
  const inside = (world: World) => { const out = touch(); world.touchAt(there, out); return out.surface === 'concrete' && out.depth > 0; };
  const first = fieldWorld(on, []);
  assert.equal(inside(first), false);
  on.world!.setSolids('a', [box]);
  assert.ok(inside(first) && inside(fieldWorld(on, [])));
  on.world!.setSolids('a', []);
  assert.ok(!inside(first) && !inside(fieldWorld(on, [])));
});

test('a map on the streamed world\'s ground alone is worked out each time, as that ground gets finer', () => {
  const { list, seen } = counted(trees), on: FieldMap = { ...map(), terrain: undefined, world: new WorldGround({ lat: 42, lon: -70, elevation: 0 }) };
  fieldWorld(on, list);
  seen.reads = 0;
  fieldWorld(on, list);
  assert.ok(seen.reads >= trees.length);
});

test('a map left behind goes from memory, also for one on the streamed world\'s ground alone', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const left = (() => {
    const on = map();
    fieldWorld(on, trees);
    return new WeakRef(on);
  })();
  const streamed: FieldMap = { ...map(), terrain: undefined, world: new WorldGround({ lat: 42, lon: -70, elevation: 0 }) };
  fieldWorld(streamed, trees);
  await setImmediate(); // a WeakRef holds on until then
  collect();
  assert.equal(left.deref(), undefined);
});
