import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CityPart } from '../src/place/cityTiles.ts';
import { atSeaHeight } from '../src/place/seaHeights.ts';
import { facesOf, type Solid } from '../src/place/solid.ts';

/** A box from `from` to `to` over its model's height 0, 40 m long and 20 wide. */
const box = (from: number, to: number): Solid => {
  const points = [from, to].flatMap((y) => ([[-20, -10], [20, -10], [20, 10], [-20, 10]] as const).map(([x, z]): [number, number, number] => [x, y, z]));
  return { points, triangles: [[4, 5, 6], [4, 6, 7], ...[0, 1, 2, 3].flatMap((i) => { const j = (i + 1) % 4; return [[i, j, j + 4], [i, j + 4, i + 4]] as [number, number, number][]; })] };
};
const part = (solid: Solid, zero?: number): CityPart => ({ solid, zero, centre: { lat: 38.9, lon: -77, elevation: 0 }, lot: 1, look: () => ({ facade: 'plain', wall: [0, 0, 0] }) });
/** A hill: 50 m high at the middle, a metre more for every two to the east. */
const hill = (_: CityPart, at: readonly (readonly [number, number])[]) => Promise.resolve(at.map(([x]) => 50 + x / 2));
const top = (p: CityPart) => Math.max(...p.solid.points.map(([, y]) => y));

test('a building on a slope has its roof where the model has it, and walls down to the lowest ground', async () => {
  // Its foot is on the lowest ground, 40 m; its roof at 65 m from the sea is 15 over the ground at its middle, not 25.
  const is = await atSeaHeight(part(box(0, 25), 40), hill);
  assert.equal(top(is), 15);
  const faces = facesOf(is.solid, { foot: is.foot });
  assert.ok(Math.min(...faces.points.map((p) => p[1])) <= -10, 'no gap under its low side');
});

test('a stray piece at the height of the sea lifts nothing', async () => {
  const house = box(45, 55), stray = box(0, 0);
  const both: Solid = { points: [...house.points, ...stray.points], triangles: [...house.triangles, ...stray.triangles.slice(0, 2).map((t) => t.map((i) => i + 8) as [number, number, number])] };
  assert.equal(top(await atSeaHeight(part(both, 0), hill)), 5);
});

test('a foot a little over our ground comes down to it, its roof stays', async () => {
  const is = await atSeaHeight(part(box(0, 20), 53), () => Promise.resolve([50, 50]));
  assert.equal(top(is), 23);
  assert.equal(Math.min(...is.solid.points.map(([, y]) => y)), 0);
});

test('where the model and our ground do not fit, a building stands as before: none is lost', async () => {
  for (const zero of [10, 90]) assert.equal(top(await atSeaHeight(part(box(0, 20), zero), hill)), 20);
  assert.equal(top(await atSeaHeight(part(box(0, 20)), hill)), 20);
});
