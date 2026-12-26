import assert from 'node:assert/strict';
import test from 'node:test';
import type { FieldMap } from '../src/map.ts';
import type { Vec3 } from '../src/math.ts';
import { airlinerModel, airlinerSolids, isTaken, paintedMaterial, paintOf } from '../src/model/airliners.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { fieldWorld, touch } from '../src/world.ts';
import { WorldGround } from '../src/worldTiles.ts';

test('a parked airliner is solid while its tile is there, with room under its wings and before them', () => {
  const ground = new WorldGround({ lat: 42.36, lon: -71, elevation: 5 });
  const map: FieldMap = { ...TOWN_AIRFIELD, structures: [], trees: [], bumps: undefined, hills: { from: 1e6, ramp: 1, height: 0 }, water: undefined, terrain: undefined, objects: undefined, world: ground };
  const is = fieldWorld(map), hit = (p: Vec3) => is.touchAt(p, touch()).depth > 0;
  assert.equal(hit([100, 3.5, 200]), false);
  // Its nose to the east, so its right wing is to the south.
  ground.setSolids('t', airlinerSolids({ x: 100, y: 0, z: 200, heading: Math.PI / 2, size: 'narrow' }));
  assert.equal(hit([100, 3.5, 200]), true, 'the fuselage');
  assert.equal(hit([118, 3.3, 200]), true, 'the nose');
  assert.equal(hit([122, 3.3, 200]), false, 'past the nose');
  assert.equal(hit([84, 9, 200]), true, 'the fin');
  // Along the wing, which goes back towards its tip: how far out, how far forward, how high.
  for (const [out, along, y] of [[6, -1, 2.9], [10, -3, 3.3], [17, -6, 3.95]]) {
    assert.equal(hit([100 + along, y, 200 + out]), true, `the right wing, ${out} m out`);
    assert.equal(hit([100 + along, 0.5, 200 + out]), false, 'under it');
    assert.equal(hit([100 + along + 6, y, 200 + out]), false, 'before it');
    assert.equal(hit([100 + along - 6, y, 200 + out]), false, 'behind it');
  }
  ground.setSolids('t', []);
  assert.equal(hit([100, 3.5, 200]), false, 'gone with its tile');
});

test('streamed buildings come and go by their tiles, are stood on, and leave the others solid', () => {
  const ground = new WorldGround({ lat: 42.36, lon: -71, elevation: 5 });
  const map: FieldMap = { ...TOWN_AIRFIELD, structures: [], trees: [], bumps: undefined, hills: { from: 1e6, ramp: 1, height: 0 }, water: undefined, terrain: undefined, objects: undefined, world: ground };
  const is = fieldWorld(map), hit = (p: Vec3) => is.touchAt(p, touch()).depth > 0;
  const house = (x: number, top: number) => ({ kind: 'house' as const, x, z: 0, width: 10, length: 10, bottom: -1, top, surface: 'concrete' as const });
  ground.setSolids('a', [house(100, 6), house(140, 6)]);
  assert.ok(hit([100, 3, 0]) && hit([140, 3, 0]));
  ground.setSolids('b', [house(110.5, 9)]); // in the same cell
  assert.ok(hit([100, 3, 0]) && hit([110, 8, 0]));
  assert.equal(is.heightAt(110, 0), 9);
  assert.equal(is.heightAt(110, 0, 5), 0, 'not on a roof over it');
  ground.setSolids('a', []);
  assert.ok(!hit([100, 3, 0]) && !hit([140, 3, 0]) && hit([110, 8, 0]));
  ground.setSolids('b', [house(110.5, 4)]);
  assert.ok(!hit([110, 8, 0]) && hit([110, 3, 0]), 'another in its place');
});

test('about three of four stands are taken, always the same', () => {
  const gates = Array.from({ length: 400 }, (_, i) => ({ u: 0, v: 0, ref: '', stand: { u: (i % 20) / 20, v: Math.floor(i / 20) / 20, heading: 0, size: 'narrow' as const } }));
  const taken = gates.filter(isTaken).length;
  assert.ok(taken > 260 && taken < 340, `${taken}`);
  assert.equal(isTaken({ u: 0, v: 0, ref: '' }), false);
  const paints = gates.map((g) => paintOf(g.stand));
  assert.ok(new Set(paints).size >= 6, 'in many colours');
  for (const size of ['regional', 'narrow', 'wide'] as const) assert.ok(paintedMaterial(airlinerModel(size)), size);
});
