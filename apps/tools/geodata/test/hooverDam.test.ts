import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CitySolids } from '@f-light/core/citySolids';
import { emptyCover } from '@f-light/core/cityModels';
import { MeshoptSimplifier } from 'meshoptimizer';
import type { CityPart } from '../src/place/cityTiles.ts';
import { HOOVER_FACE, HOOVER_GROUND, hooverDam } from '../src/place/hooverDam.ts';
import { tileOf } from '../src/place/simCore.ts';
import { facesOf } from '../src/place/solid.ts';
import { cutFan } from '../src/place/terrain.ts';

const HEADING = 46.33 * Math.PI / 180;

test('the Hoover Dam: in one tile, as high as published, and solid from its road down to the river', async () => {
  await MeshoptSimplifier.ready;
  const tile = tileOf(36.015312, -114.738409, 14), parts: CityPart[] = [], city = new CitySolids();
  for (const x of [tile.x - 1, tile.x, tile.x + 1]) for (const y of [tile.y - 1, tile.y, tile.y + 1]) for await (const p of hooverDam({ z: 14, x, y })) parts.push(p);
  assert.ok(parts.length > 0);
  const buildings = parts.map((p) => {
    const { points, ...rest } = facesOf(p.solid, p);
    return { u: 0.5, v: 0.5, tall: Math.max(...points.map((q) => q[1])), facade: 'plain' as const, wall: [0, 0, 0] as const, roof: [0, 0, 0] as const, points: points.flat(), ...rest };
  });
  const faces = buildings.reduce((n, b) => n + b.own, 0);
  assert.ok(faces > 1000 && faces < 3000, `${faces} faces`);
  city.add('t', { cover: emptyCover(), buildings }, { x0: -600, x1: 600, z0: -600, z1: 600 });
  // Seen from the river, 60 m in front of its middle: to the right and up the lake, m.
  const top = (x: number, z: number) => city.topAt(x * Math.cos(HEADING) + (z + 60) * Math.sin(HEADING), (z + 60) * Math.cos(HEADING) - x * Math.sin(HEADING), () => 0, 0);
  // Its road is 1,232 ft over the sea, 375.5 m: 178.5 over the river; the powerhouse's middle roof 40.
  assert.ok(Math.abs(top(0, 146) - 178.5) < 2, `${top(0, 146)}`);
  assert.ok(Math.abs(top(0, 25) - 40) < 2, `${top(0, 25)}`);
  assert.equal(top(0, -100), -Infinity); // the river is open
});

test('the ground under the dam is the river\'s and the lake\'s, never over them by more than the face it stands behind', () => {
  assert.ok(HOOVER_GROUND.every((d) => d.height > 400 || (d.height >= 197 && d.height <= 197 + 139)));
});

test('the rock behind the face is cut in one slope that evens out into the sides', () => {
  const at = (r: number, degrees: number, ground = 400) => { const a = HEADING + degrees * Math.PI / 180; return cutFan(HOOVER_FACE, r * Math.sin(a), r * Math.cos(a), ground); };
  assert.ok(Math.abs(at(92, 0) - (197 + 80)) < 1e-9 && Math.abs(at(96, 0) - (197 + 85.5)) < 1e-9);
  // Along the side it rises without a step larger than the slope itself, and past the blend the ground is the heights'.
  let last = at(92, 42);
  for (let d = 42; d < 56; d += 0.5) { const h = at(92, d); assert.ok(h >= last && h - last < 11, `${d}: ${h}`); last = h; }
  assert.equal(last, 400);
  assert.deepEqual([at(160, 0), at(92, 180), at(30, 0)], [400, 400, 400]);
});

test('the ground at the bypass\'s ends is as high as its road, 463.1 and 464 m over the sea', () => {
  const banks = HOOVER_GROUND.filter((d) => d.height > 400);
  assert.equal(banks.length, 12);
  assert.ok(banks.every((d) => Math.abs(d.height - (d.lat > 36.0125 ? 463.1 : 464)) < 0.4));
});
