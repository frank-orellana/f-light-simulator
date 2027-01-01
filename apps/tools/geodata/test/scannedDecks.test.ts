import assert from 'node:assert/strict';
import { test } from 'node:test';
import earcut from 'earcut';
import { mark, type ScanGrid } from '../src/place/lidar.ts';
import { clearDecks, deckParts, leaveOut } from '../src/place/scannedDecks.ts';
import type { Solid } from '../src/place/solid.ts';

const triangulate = (rings: [number, number][][]) => {
  const all = rings.flat(), holes = rings.slice(0, -1).map((_, i) => rings.slice(0, i + 1).flat().length), t = earcut(all.flat(), holes);
  return Array.from({ length: t.length / 3 }, (_, i) => [all[t[3 * i]], all[t[3 * i + 1]], all[t[3 * i + 2]]] as [[number, number], [number, number], [number, number]]);
};
const W = 500, H = 60;
/** A road 16 m wide from west to east that climbs from the ground to 12 m, over water at 0 m. */
const bridge = (): ScanGrid => {
  const on = (o: number) => { const j = Math.floor(o / W); return o % W >= 20 && o % W < 480 && j >= 20 && j < 36; }, n = W * H;
  return {
    width: W, height: H, cell: 1, latAt: (z) => z, lonAt: (x) => x, top: Float32Array.from({ length: n }, (_, o) => (on(o) ? Math.min(12, 1 + (o % W - 20) * 0.05) : NaN)),
    sum: new Float32Array(n), hits: Uint16Array.from({ length: n }, (_, o) => (on(o) ? 0 : 1)),
  };
};
/** The heights of its faces that look up (1) or down (-1) at a place. */
const faces = ({ points, triangles }: Solid, x: number, z: number, way: 1 | -1) => triangles.flatMap((t) => {
  const [a, b, c] = t.map((i) => points[i]), side = (p: number[], q: number[]) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
  const all = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
  if (all * way < 1e-6 || ![side(a, b), side(b, c), side(c, a)].every((s) => s * way >= 0)) return [];
  return [(a[1] * side(b, c) + b[1] * side(c, a) + c[1] * side(a, b)) / all];
});

test('a long deck is cut into blocks, climbs with its road and has an underside and piers', () => {
  const parts = deckParts(bridge(), {}, { west: 0, south: 0 }, triangulate);
  assert.equal(parts.length, 2);
  const at = (x: number, way: 1 | -1) => parts.flatMap((p) => faces(p.solid, x - p.x, 27.3 - p.z, way));
  for (const x of [60.4, 150.4, 290.4, 320.4, 450.4]) {
    const road = Math.min(12, 1 + (x - 20) * 0.05), up = at(x, 1), down = at(x, -1);
    assert.equal(up.length, 1, `one road at ${x}`);
    assert.equal(down.length, 1, `one underside at ${x}`);
    assert.ok(Math.abs(up[0] - road) < 0.4 && Math.abs(up[0] - down[0] - 1.6) < 1e-6, `${up} over ${down} at ${x}, not ${road}`);
  }
  const deep = parts.flatMap((p) => p.solid.points.filter((q) => q[1] < -2).map((q) => q[0] + p.x));
  assert.ok(Math.min(...deep) > 100, 'none where the road is low');
  // The game takes a point for inside when the first face over it looks up: a pier has its own top, right under the deck's underside.
  const last = deep.filter((x) => x > Math.max(...deep) - 15), pier = last.reduce((a, b) => a + b) / last.length, under = at(pier, -1)[0], tops = at(pier, 1);
  assert.ok(tops.some((y) => y < under && y > under - 0.3), `${tops} under ${under}`);
  assert.equal(deep.sort((a, b) => a - b).filter((x, i) => !i || x - deep[i - 1] > 30).length, 8); // every 40 m from there
  assert.ok(parts.reduce((n, p) => n + p.solid.triangles.length, 0) < 200);
});

test('a lower deck lies whole under the one that hides it, in place of the edge that the scan has, and has no piers', () => {
  const g = bridge(), n = W * 40 + 300;
  for (let i = 0; i < 100; i++) g.top[n + i] = 6; // its edge, seen beside the upper one
  const parts = deckParts(g, { lower: [{ name: '', line: [[250, 34, 6], [450, 34, 6]], width: 14 }] }, { west: 0, south: 0 }, triangulate);
  const at = (x: number, z: number, way: 1 | -1) => parts.flatMap((p) => faces(p.solid, x - p.x, z - p.z, way)).filter((y) => y < 11.9).map((y) => Math.round(y * 10) / 10).sort();
  assert.deepEqual([at(330.4, 30.3, 1), at(330.4, 30.3, -1)], [[6], [10.4, 4.4].sort()]);
  assert.deepEqual([at(330.4, 40.3, 1), at(330.4, 40.3, -1)], [[6], [4.4]]);
});

test('a bridge that is cut at a line: each side has its own part, up to it, at the same heights', () => {
  const half = (west: boolean) => deckParts(bridge(), {}, { west: 0, south: 0 }, triangulate, (x) => (x < 250 === west ? 0 : undefined)).flatMap((p) => p.solid.points.map(([x, y, z]) => [x + p.x, y, z + p.z]));
  const [a, b] = [half(true), half(false)], reach = (c: number[][]) => [Math.min(...c.map((p) => p[0])), Math.max(...c.map((p) => p[0]))].map(Math.round);
  assert.ok(a.every((p) => p[0] < 250.6) && b.every((p) => p[0] > 249.4), `${reach(a)}, ${reach(b)}`);
  assert.deepEqual([reach(a)[1], reach(b)[0]], [250, 250]);
  const at = (c: number[][]) => [...new Set(c.filter((p) => Math.abs(p[0] - 250) < 0.1).map((p) => p[1].toFixed(2)))].sort();
  assert.deepEqual(at(a), at(b));
});

test('decks inside outlines lose cars and the water beside them', () => {
  const g = bridge(), inside = mark([[[20, 20], [480, 20], [480, 36], [20, 36]]], W, H);
  assert.equal(inside.reduce((a, b) => a + b), 460 * 16);
  for (let i = 300; i < 305; i++) g.top[25 * W + i] = 14; // a lorry
  g.top[20 * W + 350] = 0; // the water, seen at the edge
  g.top[30 * W + 400] = NaN;
  clearDecks(g.top, W, H, inside);
  for (const o of [25 * W + 302, 20 * W + 350, 30 * W + 400]) assert.ok(Math.abs(g.top[o] - 12) < 0.1, `${g.top[o]}`);
  assert.ok(Number.isNaN(g.top[10 * W + 300]));
});

test('a queue of cars beside a balustrade leaves the road level', () => {
  const g = bridge(), inside = mark([[[20, 20], [480, 20], [480, 36], [20, 36]]], W, H);
  for (let i = 300; i < 360; i++) {
    for (const j of [20, 35]) g.top[j * W + i] = 13.4;
    for (const j of [22, 23, 26, 27, 30, 31]) if (i % 7 < 5) g.top[j * W + i] = 13.5;
    if (i % 5 === 0) g.top[20 * W + i] = 0; // the water beside them
  }
  clearDecks(g.top, W, H, inside, g);
  for (let i = 290; i < 370; i++) for (let j = 20; j < 36; j++) assert.ok(Math.abs(g.top[j * W + i] - 12) < 0.1, `${i}, ${j}: ${g.top[j * W + i]}`);
});

test('girders\' feet at the edge, and a truss through which the road is seen, leave the road level', () => {
  const g = bridge(), inside = mark([[[20, 20], [480, 20], [480, 36], [20, 36]]], W, H);
  for (let i = 270; i < 290; i += 4) for (const j of [20, 35]) g.top[j * W + i] = 10.6;
  // A truss 80 m long: its top, the road between its bars, a little of the water, and the house in its middle with another on it.
  for (let i = 300; i < 380; i++) for (let j = 20; j < 36; j++) g.top[j * W + i] = (i + j) % 3 ? 20 : (i * 7 + j) % 23 ? 12 : 0;
  for (let i = 330; i < 345; i++) for (let j = 20; j < 34; j++) g.top[j * W + i] = i < 332 ? 16 : 20;
  clearDecks(g.top, W, H, inside, g);
  for (let i = 260; i < 400; i++) for (let j = 20; j < 36; j++) assert.ok(Math.abs(g.top[j * W + i] - 12) < 0.1, `${i}, ${j}: ${g.top[j * W + i]}`);
});

test('lorries on the ground, seen in the gaps beside a deck, do not lower it', () => {
  const g = bridge(), inside = mark([[[20, 20], [480, 20], [480, 36], [20, 36]]], W, H);
  for (let i = 20; i < 480; i++) for (const j of [20, 21, 22, 33, 34, 35]) g.top[j * W + i] = i >= 300 && i < 340 && i % 4 ? 4 : NaN;
  clearDecks(g.top, W, H, inside, g);
  for (let i = 290; i < 350; i++) for (let j = 23; j < 33; j++) assert.ok(Math.abs(g.top[j * W + i] - 12) < 0.1, `${i}, ${j}: ${g.top[j * W + i]}`);
});

test('a narrow footbridge, of which the nets at its edges show more than its deck, stays level', () => {
  const g = bridge(), inside = mark([[[20, 26], [480, 26], [480, 30], [20, 30]]], W, H);
  for (let i = 20; i < 480; i++) for (let j = 20; j < 36; j++) g.top[j * W + i] = j < 26 || j > 29 ? NaN : i >= 300 && i < 340 && j !== 27 ? 7.5 : 12;
  clearDecks(g.top, W, H, inside, g);
  for (let i = 260; i < 380; i++) for (let j = 26; j < 30; j++) assert.ok(Math.abs(g.top[j * W + i] - 12) < 0.1, `${i}, ${j}: ${g.top[j * W + i]}`);
});

test('another plan\'s bridge is left out with the strips along its outline, and a deck that goes on from it stays', () => {
  const g = bridge(), is = (i: number, j: number) => g.top[j * W + i] === g.top[j * W + i];
  leaveOut(g.top, W, H, mark([[[200, 23], [500, 23], [500, 33], [200, 33]]], W, H));
  for (const i of [230, 300, 420]) for (let j = 20; j < 36; j++) assert.ok(!is(i, j), `${i}, ${j}`);
  for (const i of [30, 100, 198]) for (let j = 20; j < 36; j++) assert.ok(is(i, j), `${i}, ${j}`);
});

test('piers stand where a plan names them, and nowhere near those by themselves', () => {
  const at = [150, 260].map((x): [number, number] => [x, 28]), parts = deckParts(bridge(), { piers: at }, { west: 0, south: 0 }, triangulate);
  const deep = parts.flatMap((p) => p.solid.points.filter((q) => q[1] < -2).map((q) => q[0] + p.x)).sort((a, b) => a - b);
  for (const [x] of at) assert.ok(deep.some((d) => Math.abs(d - x) < 2), `one at ${x}`);
  assert.ok(!deep.some((d) => d > 153 && d < 257), 'none between');
  assert.ok(deep.some((d) => d > 340), 'as ever farther on');
});

test('the piers that a plan names under one bridge leave those of the bridge beside it', () => {
  const g = bridge();
  for (let i = 20; i < 480; i++) for (let j = 42; j < 54; j++) { g.top[j * W + i] = 12; g.hits[j * W + i] = 0; }
  const deep = deckParts(g, { piers: [[260, 28]] }, { west: 0, south: 0 }, triangulate).flatMap((p) => p.solid.points.filter((q) => q[1] < -2).map((q) => [q[0] + p.x, q[2] + p.z]));
  const between = (x: number, a: number, b: number) => deep.some((d) => Math.abs(d[0] - x) < 60 && d[1] > a && d[1] < b && Math.abs(d[0] - 260) > 3);
  assert.ok(!between(260, 20, 36), 'none near the one that is named');
  assert.ok(between(260, 42, 54), 'its own under the other');
});

test('a bridge of today\'s outlines that the scan, flown before it was built, shows as water is none', () => {
  const g = bridge();
  g.top.fill(NaN); g.sum.fill(0); g.hits.fill(1);
  const inside = new Uint8Array(W * H);
  for (let o = 0; o < inside.length; o++) if (Math.floor(o / W) >= 5 && Math.floor(o / W) < 25) { inside[o] = 1; g.top[o] = 0.1; }
  clearDecks(g.top, W, H, inside, g);
  assert.ok(g.top.every((y) => y !== y));
});
