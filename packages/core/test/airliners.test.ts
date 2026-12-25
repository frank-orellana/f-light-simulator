import assert from 'node:assert/strict';
import test from 'node:test';
import type { FieldMap } from '../src/map.ts';
import type { Vec3 } from '../src/math.ts';
import { airlinerModel, airlinerSolids, isTaken, paintedMaterial, paintOf } from '../src/model/airliners.ts';
import { solidBoxes } from '../src/model/solids.ts';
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
  const wing = solidBoxes(airlinerModel('narrow')).filter((b) => b.at[0] > 10);
  assert.ok(wing.length >= 1);
  for (const { at } of wing) {
    assert.equal(hit([100 + at[2], at[1], 200 - at[0]]), true, 'the right wing');
    assert.equal(hit([100 + at[2], 0.5, 200 - at[0]]), false, 'under it');
    assert.equal(hit([100 + at[2] + 8, at[1], 200 - at[0]]), false, 'before it');
  }
  ground.setSolids('t', []);
  assert.equal(hit([100, 3.5, 200]), false, 'gone with its tile');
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
