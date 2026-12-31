import assert from 'node:assert/strict';
import { test } from 'node:test';
import earcut from 'earcut';
import { mark, type ScanGrid } from '../src/place/lidar.ts';
import { archParts, clearDecks, deckParts, leaveOut } from '../src/place/scannedDecks.ts';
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

test('arches are open under their crown and closed at their piers', () => {
  const [part, ...more] = archParts({ name: '', from: [0, 0], to: [100, 0], spans: 1, width: 20, pier: 10, spring: 2, crown: 2 }, () => 14);
  assert.equal(more.length, 0);
  const [crown] = faces(part.solid, 0.1, 0.1, -1);
  assert.ok(Math.abs(crown - 12) < 0.3, `crown ${crown}`);
  const [low] = faces(part.solid, 38, 0.1, -1);
  assert.ok(low > 2 && low < 8, `near its pier ${low}`);
  assert.equal(Math.min(...part.solid.points.map((p) => p[1])), -3);
});

test('a steel arch is open under it and between its ribs, carries its girder on columns between two pylons, and has no piers', () => {
  const tower = (x: number) => ({ at: [x, 28] as [number, number], wall: [170, 166, 154] as [number, number, number], tower: { legs: [[0, 12, 5, 3], [16, 12, 5, 3]] as [number, number, number, number][], struts: [], crosses: [] } });
  const steel = [{ name: 't', wall: [200, 60, 40] as [number, number, number], from: [260, 28] as [number, number], to: [360, 28] as [number, number], apart: 14, width: 16, deep: 3, ribs: [[-4, 0], [2, 4], [5, 7]] as [number, number][], pylons: [tower(255), tower(365)] }];
  const parts = deckParts(bridge(), { steel }, { west: 0, south: 0 }, triangulate), red = parts.filter((p) => p.wall);
  const under = (x: number, z: number) => red.flatMap((p) => faces(p.solid, x - p.x, z - p.z, -1)).sort((a, b) => a - b);
  // Between the ribs, and off the braces that join them at the joints (20 m apart), only the girder's underside.
  assert.ok(under(305, 28.1).every((y) => y > 4.4) && under(305, 28.1).some((y) => Math.abs(y - 9) < 0.1), `${under(305, 28.1)}`);
  // A rib's lower chord, over the middle of the arch and lower beside a pylon.
  assert.ok(Math.abs(under(310, 21)[0] - 4.5) < 0.2, `${under(310, 21)}`);
  assert.ok(under(270, 21)[0] < 0);
  const corners = parts.flatMap((p) => p.solid.points.map(([x, y, z]) => [x + p.x, y, z + p.z]));
  assert.ok(!corners.some(([x, y]) => y < -2 && x > 263 && x < 357), 'no piers');
  assert.ok(corners.some(([x, y]) => y === 16 && Math.abs(x - 252) < 0.1), 'a pylon over the road');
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
  clearDecks(g.top, W, H, inside, true);
  for (let i = 290; i < 370; i++) for (let j = 20; j < 36; j++) assert.ok(Math.abs(g.top[j * W + i] - 12) < 0.1, `${i}, ${j}: ${g.top[j * W + i]}`);
});

test('another plan\'s bridge is left out with the strips along its outline, and a deck that goes on from it stays', () => {
  const g = bridge(), is = (i: number, j: number) => g.top[j * W + i] === g.top[j * W + i];
  leaveOut(g.top, W, H, mark([[[200, 23], [500, 23], [500, 33], [200, 33]]], W, H));
  for (const i of [230, 300, 420]) for (let j = 20; j < 36; j++) assert.ok(!is(i, j), `${i}, ${j}`);
  for (const i of [30, 100, 198]) for (let j = 20; j < 36; j++) assert.ok(is(i, j), `${i}, ${j}`);
});

test('a suspension bridge: towers open between their legs, cables that hang as far as they say, hangers and a girder down to its depth, and no piers', () => {
  const holds = [{ at: [30, 28] as [number, number], top: 13, dip: 2 }, { at: [130, 28] as [number, number], top: 60, dip: 44, tower: 0 }, { at: [370, 28] as [number, number], top: 60, dip: 2, tower: 0 }, { at: [470, 28] as [number, number], top: 13 }];
  const towers = [{ legs: [[2, 10, 6, 3], [30, 10, 6, 3], [30, 9, 6, 2], [60, 9, 6, 2]] as [number, number, number, number][], struts: [[50, 55]] as [number, number][], crosses: [] }];
  const parts = deckParts(bridge(), { suspended: [{ name: 't', wall: [200, 60, 40], holds, apart: 16, hangers: 10, width: 16, deep: 5, towers }] }, { west: 0, south: 0 }, triangulate);
  const corners = parts.flatMap((p) => p.solid.points.map(([x, y, z]) => [x + p.x, y, z + p.z])), red = parts.filter((p) => p.wall), at = (x: number, z: number, way: 1 | -1) => red.flatMap((p) => faces(p.solid, x - p.x, z - p.z, way));
  // The cable at the middle: 60 - 44 m, over a road at 12 m; its girder's underside.
  const middle = corners.filter(([x, , z]) => Math.abs(x - 250) < 0.1 && Math.abs(z - 20) < 0.1).map((c) => c[1]);
  assert.ok(Math.abs((Math.max(...middle)) - 16.7) < 0.1, `${middle}`);
  assert.ok(at(251, 28, -1).some((y) => Math.abs(y - 7) < 0.1));
  // A tower: its leg's top, the strut between, nothing beside.
  assert.ok(at(130.4, 28 + 7.5, 1).some((y) => Math.abs(y - 60) < 1e-6) && at(130.4, 28.3, 1).some((y) => Math.abs(y - 55) < 1e-6) && !at(130.4, 28.3, 1).some((y) => y > 56));
  // Piers would reach under the water.
  assert.ok(!corners.some(([x, y]) => y < 0 && x > 140 && x < 360), 'no piers');
});

test('piers stand where a plan names them, and nowhere near those by themselves', () => {
  const at = [150, 260].map((x): [number, number] => [x, 28]), parts = deckParts(bridge(), { piers: at }, { west: 0, south: 0 }, triangulate);
  const deep = parts.flatMap((p) => p.solid.points.filter((q) => q[1] < -2).map((q) => q[0] + p.x)).sort((a, b) => a - b);
  for (const [x] of at) assert.ok(deep.some((d) => Math.abs(d - x) < 2), `one at ${x}`);
  assert.ok(!deep.some((d) => d > 153 && d < 257), 'none between');
  assert.ok(deep.some((d) => d > 340), 'as ever farther on');
});

test('two girders with beams between them, under cables that spread from one tower', () => {
  const g = bridge();
  for (let j = 26; j < 30; j++) for (let i = 0; i < W; i++) { g.top[j * W + i] = NaN; g.hits[j * W + i] = 1; } // the gap
  const holds = [{ at: [130, 28] as [number, number], top: 60, dip: 20, apart: 2 }, { at: [370, 28] as [number, number], top: 14, apart: 16 }];
  const parts = deckParts(g, { suspended: [{ name: 't', wall: [200, 60, 40], holds, apart: 16, hangers: 10, width: 16, deep: 5, split: { gap: 4, beams: 40, wide: 4 }, towers: [] }] }, { west: 0, south: 0 }, triangulate);
  const red = parts.filter((p) => p.wall), under = (x: number, z: number) => red.flatMap((p) => faces(p.solid, x - p.x, z - p.z, -1)).filter((y) => y < 8);
  assert.ok(under(251, 23).length && under(251, 33).length, 'both girders');
  assert.equal(under(230.3, 28.1).length, 0, 'open between them');
  assert.ok(Array.from({ length: 120 }, (_, i) => under(200.3 + i, 28.1).length).some(Boolean), 'but for the beams');
  const corners = red.flatMap((p) => p.solid.points.map(([x, y, z]) => [x + p.x, y, z + p.z])), high = corners.filter((c) => c[1] > 59);
  assert.ok(high.length && high.every(([, , z]) => Math.abs(z - 28) < 2), 'together at the top');
});
