// Landmarks from outside (place/outsideMesh.ts): what of a model comes into a city's tile, where the game takes it for solid.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MeshoptSimplifier } from 'meshoptimizer';
import { emptyCover } from '@f-light/core/cityModels';
import { CitySolids } from '@f-light/core/citySolids';
import { geoToLocal } from '../src/place/simCore.ts';
import { closedRows, fileOf, LANDMARKS, mended } from '../src/place/outsideLandmarks.ts';
import { outsideParts, readOutside, type OutsideFace } from '../src/place/outsideMesh.ts';
import { facesOf } from '../src/place/solid.ts';

type V = [number, number, number];
type Colour = OutsideFace['colour'];
const STONE: Colour = [200, 190, 170], ROOF: Colour = [90, 90, 90], GRASS: Colour = [100, 200, 90], GOLD: Colour = [230, 190, 90];
/** Four corners in the order the library has them. */
const quad = (a: V, b: V, c: V, d: V, colour: Colour): OutsideFace[] => [{ p: [a, c, b], colour }, { p: [a, d, c], colour }];
/** A box, with its underside only if asked for: the library leaves out what stands on something. */
function box([x0, y0, z0]: V, [x1, y1, z1]: V, wall: Colour, top: Colour, under = false): OutsideFace[] {
  return [
    ...quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], top),
    ...quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], wall), ...quad([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1], wall),
    ...quad([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], wall), ...quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], wall),
    ...under ? quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], wall) : [],
  ];
}
const AT = { lat: 45, lon: -100, elevation: 0 };
await MeshoptSimplifier.ready;
const partsOf = (faces: OutsideFace[], ground: (x: number, z: number) => number = () => 9) => outsideParts(faces, faces, { at: AT, sea: 10, ground, lot: 1 }).parts;
/** The level faces seen from above, m². */
const roofs = (parts: ReturnType<typeof partsOf>) => parts.reduce((sum, { solid: { points, triangles } }) => triangles.reduce((s, t) => {
  const [a, b, c] = t.map((i) => points[i]);
  return s + Math.max(0, (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2;
}, sum), 0);

/** Whether the game has a point for solid, m from the model's middle and its own ground. */
function solidIn(parts: ReturnType<typeof partsOf>) {
  const [sx, sz] = geoToLocal(AT, parts[0].centre.lat, parts[0].centre.lon), city = new CitySolids(), out = { depth: 0, normal: [0, 0, 0] as V };
  const buildings = parts.map((p) => {
    const { points, faces, large, own } = facesOf(p.solid, p);
    return { u: 0.5, v: 0.5, tall: 50, facade: 'plain' as const, wall: STONE, roof: ROOF, points: points.flat(), faces, large, own };
  });
  city.add('one', { cover: emptyCover(), buildings }, { x0: -200, x1: 200, z0: -200, z1: 200 });
  return (x: number, y: number, z: number) => !!city.wayOut([x - sx, y + 1, z - sz], out, () => 0, 0);
}

test('a model\'s own lawn is left out, and what stands on it stays', () => {
  const lawn = quad([-50, 0.2, -50], [-50, 0.2, 50], [50, 0.2, 50], [50, 0.2, -50], GRASS), house = box([-10, 0, -10], [10, 12, 10], STONE, ROOF);
  assert.equal(Math.round(roofs(partsOf([...lawn, ...house]))), 400); // the house's alone
  assert.equal(Math.round(roofs(partsOf([...lawn, ...house], (x) => 6 + x / 30))), 400); // also flat on a slope
});

test('what nobody sees is left out', () => {
  const house = box([-10, 0, -10], [10, 12, 10], STONE, ROOF), inside = box([-3, 2, -3], [3, 6, 3], GRASS, GRASS);
  assert.equal(partsOf([...house, ...inside]).reduce((n, p) => n + p.solid.triangles.length, 0), partsOf(house).reduce((n, p) => n + p.solid.triangles.length, 0));
});

test('a house is solid and the air under a porch\'s roof is not, though its underside is missing', () => {
  const solid = solidIn(partsOf([...box([-10, 0, -10], [10, 12, 10], STONE, ROOF), ...box([-10, 9, 10], [10, 12, 22], STONE, ROOF)]));
  assert.ok(solid(0, 5, 0));
  assert.ok(solid(0, 11.7, 16));
  assert.ok(!solid(0, 5, 16));
});

test('the air under a narrow overhang is not solid, though most of its roof stands on the house', () => {
  // One roof over both, and of both its halves the middle is over the house.
  const walls = box([0, 0, -1], [5, 12, 2.6], STONE, ROOF).slice(2), edge = box([0, 9, 2.6], [5, 12, 4], STONE, ROOF).slice(2);
  const solid = solidIn(partsOf([...walls, ...edge, ...quad([0, 12, -1], [0, 12, 4], [5, 12, 4], [5, 12, -1], ROOF)]));
  for (const x of [0.5, 1, 2, 3, 4, 4.5]) assert.ok(!solid(x, 5, 3.6), `${x}: under it`);
  assert.ok(solid(1, 11, 3.6) && solid(1, 5, 0), 'the roof, the house');
});

test('the underside that a pitched roof gets lies level over a level ceiling, not through it', () => {
  // A portico before a house: a roof without an underside, its gable, a ceiling on beams, and air below.
  const ridge: V[] = [[0, 14, 10], [0, 14, 30]], roof = [...quad([-10, 10, 10], [-10, 10, 30], ridge[1], ridge[0], ROOF), ...quad(ridge[0], ridge[1], [10, 10, 30], [10, 10, 10], ROOF)];
  const gable: OutsideFace = { p: [[10, 10, 30], [-10, 10, 30], ridge[1]], colour: STONE }, ceiling = quad([-9.5, 9, 10], [9.5, 9, 10], [9.5, 9, 29.5], [-9.5, 9, 29.5], STONE);
  const beams = [[[-10, 6, 10], [-9.5, 10, 30]], [[9.5, 6, 10], [10, 10, 30]], [[-10, 6, 29.5], [10, 10, 30]]].flatMap(([a, b]) => box(a as V, b as V, STONE, STONE, true));
  const parts = partsOf([...box([-10, 0, -10], [10, 14, 10], STONE, ROOF), ...roof, gable, ...ceiling, ...beams]), solid = solidIn(parts), down = 1;
  for (const { solid: { points, triangles } } of parts) for (const t of triangles) {
    const [a, b, c] = t.map((i) => points[i]), ys = [a, b, c].map((q) => q[1] - down);
    if ((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]) < -1e-3 && Math.max(...ys) > 8.5) assert.ok(Math.min(...ys) > 8.9, `an underside from ${Math.min(...ys)} to ${Math.max(...ys)} m`);
  }
  for (const x of [-8, -4, 0, 4, 8]) for (const z of [12, 20, 28]) assert.ok(!solid(x, 5, z) && !solid(x, 8.9, z), `${x}, ${z}: under the ceiling`);
});

test('a shaft open under what stands on it is solid, and a bow over a dome gets no lid in the air', () => {
  const shaft = box([-3, 0, -3], [3, 20, 3], STONE, STONE).slice(2), cap = box([-4, 20, -4], [4, 24, 4], ROOF, ROOF);
  assert.ok(solidIn(partsOf([...shaft, ...cap]))(0, 10, 0));
  const bow = Array.from({ length: 8 }, (_, i) => { const at = (k: number): [number, number] => [-9 * Math.cos(k * Math.PI / 8), 12 + 8 * Math.sin(k * Math.PI / 8)], [x0, y0] = at(i), [x1, y1] = at(i + 1); return [...[-0.2, 0.2].flatMap((z) => quad([x0, y0 - 0.4, z], [x0, y0, z], [x1, y1, z], [x1, y1 - 0.4, z], ROOF)), ...quad([x0, y0 - 0.4, -0.2], [x0, y0, -0.2], [x0, y0, 0.2], [x0, y0 - 0.4, 0.2], ROOF)]; }).flat();
  const lantern = box([-2, 18, -2], [2, 23, 2], STONE, STONE);
  for (const { solid: { points, triangles } } of partsOf([...box([-10, 0, -10], [10, 12, 10], STONE, ROOF), ...bow, ...lantern])) for (const t of triangles) {
    const ys = t.map((i) => points[i][1]), wide = Math.max(...t.map((i) => points[i][0])) - Math.min(...t.map((i) => points[i][0]));
    assert.ok(wide < 10 || Math.max(...ys) < 14 || Math.max(...ys) - Math.min(...ys) > 0.01);
  }
});

test('steps come out of our ground where that takes them for a slope', () => {
  const steps = box([-4, 0, 10], [4, 1, 12], STONE, GRASS), house = box([-10, 0, -10], [10, 12, 10], STONE, ROOF), tops = (ground: number) => {
    const { parts, down } = outsideParts([...house, ...steps], house, { at: AT, sea: 10, ground: (_, z) => (z > 9 ? ground : 9), lot: 1 });
    return parts.flatMap(({ solid }) => solid.points.map((p) => p[1] - down)).filter((y) => y > 0.5 && y < 5).map((y) => Math.round(y * 10) / 10);
  };
  assert.equal(Math.max(...tops(9)), 1);
  assert.equal(Math.max(...tops(11.5)), 1.5);
});

test('a step is lifted as one where the ground bulges into its middle', () => {
  const steps = box([-10, 0, 10], [10, 1, 11], STONE, GRASS), house = box([-10, 0, -10], [10, 12, 9], STONE, ROOF);
  const { parts, down } = outsideParts([...house, ...steps], house, { at: AT, sea: 10, ground: (x, z) => (z > 9.5 ? 11.5 - 0.1 * Math.abs(x) : 9), lot: 1 });
  const tops = parts.flatMap(({ solid }) => solid.points.map((p) => p[1] - down)).filter((y) => y > 0.8 && y < 5);
  assert.ok(tops.length && tops.every((y) => y > 1.4 && y < 1.6));
});

test('steps that our ground brings to about one height become one tread, the next keep their order', () => {
  const stair = Array.from({ length: 6 }, (_, i) => box([-10, 0, 13.5 - 0.5 * i], [10, 0.4 + 0.2 * i, 14.5 - 0.5 * i], STONE, GRASS)).flat(), house = box([-10, 0, -10], [10, 12, 10], STONE, ROOF);
  const { parts, down } = outsideParts([...house, ...stair], house, { at: AT, sea: 10, ground: (_, z) => (z > 12 ? 11.2 : z > 10.5 ? 11.25 : 9), lot: 1 });
  const tops = [...new Set(parts.flatMap(({ solid: { points } }) => points.map((p) => +(p[1] - down).toFixed(2))).filter((y) => y > 1 && y < 3))].sort((a, b) => a - b);
  assert.deepEqual(tops, [1.29, 1.4]);
});

test('a stair of tall boxes that stand in each other keeps its risers', () => {
  const stair = Array.from({ length: 6 }, (_, i) => box([-14, 0, 10 + 0.5 * i], [14, 3 - 0.2 * i, 11 + 0.5 * i], STONE, GRASS)).flat(), risers = new Set<string>();
  for (const { solid: { points, triangles } } of partsOf(stair)) for (const t of triangles) { const zs = t.map((i) => points[i][2]); if (Math.max(...zs) - Math.min(...zs) < 0.01) risers.add(zs[0].toFixed(1)); }
  assert.ok(risers.size >= 6);
});

test('a seam bent over a ridge is left out as a straight one is', () => {
  const roof = [quad([-10, 12, -10], [-10, 16, 0], [10, 16, 0], [10, 12, -10], ROOF), quad([-10, 16, 0], [-10, 12, 10], [10, 12, 10], [10, 16, 0], ROOF)].flat(), house = [...box([-10, 0, -10], [10, 12, 10], STONE, ROOF), ...roof];
  const seam = [quad([0, 12.05, -10], [0, 16.05, 0], [0.1, 16.05, 0], [0.1, 12.05, -10], GRASS), quad([0, 16.05, 0], [0, 12.05, 10], [0.1, 12.05, 10], [0.1, 16.05, 0], GRASS)].flat();
  const count = (faces: OutsideFace[]) => partsOf(faces).reduce((n, p) => n + p.solid.triangles.length, 0);
  assert.equal(count([...house, ...seam]), count(house));
});

test('a rib that is an open tube is left out, and a seam down the bend between two walls', () => {
  const house = box([-10, 0, -10], [10, 12, 10], STONE, ROOF), count = (faces: OutsideFace[]) => partsOf(faces).reduce((n, p) => n + p.solid.triangles.length, 0);
  // Over the ridge of a roof, its cross-section 6 cm each way, its ends open.
  const half = (z: number) => box([2, 12, 0], [2.06, 12.06, 1], GRASS, GRASS, true).filter(({ p }) => p.some((q) => q[2] !== p[0][2])).map((f) => ({ ...f, p: f.p.map(([x, y, t]) => [x, y + 4 * (1 - t), z * t]) as unknown as OutsideFace['p'] }));
  const gable = [...house, ...quad([-10, 12, -10], [-10, 16, 0], [10, 16, 0], [10, 12, -10], ROOF), ...quad([-10, 16, 0], [-10, 12, 10], [10, 12, 10], [10, 16, 0], ROOF)];
  assert.equal(count([...gable, ...half(-10), ...half(10)]), count(gable));
  const bend = quad([10, 1, 10.03], [10.03, 1, 10], [10.03, 11, 10], [10, 11, 10.03], GRASS);
  assert.equal(count([...house, ...bend]), count(house));
});

test('a corner that the file has at a wrong height is mended by its line', () => {
  const [flat] = quad([0, 5, 0], [0, 5, 9], [9, 5, 9], [9, 5, 0], ROOF);
  assert.deepEqual(mended([flat], { mend: [[9, 5, 9, 8]] })[0].p.map((q) => q[1]), flat.p.map((q) => (q[0] === 9 && q[2] === 9 ? 8 : 5)));
});

test('a statue on a lawn that is left out stands on our ground, a flag in the air stays there', () => {
  const lawn = quad([-30, 1, -30], [-30, 1, 30], [30, 1, 30], [30, 1, -30], GRASS), house = box([-10, 0, -10], [10, 12, 10], STONE, ROOF);
  const lows = (y: number) => { const { parts, down } = outsideParts([...lawn, ...house, ...box([20, y, 20], [21, y + 3, 21], STONE, STONE)], house, { at: AT, sea: 10, ground: () => 10, lot: 1 }); const points = parts.flatMap(({ solid }) => solid.points), east = Math.max(...points.map((p) => p[0])); return Math.min(...points.filter((p) => p[0] > east - 2).map((p) => p[1] - down)); };
  assert.ok(lows(1) < 0);
  assert.equal(Math.round(lows(5)), 5);
});

test('lines on a wall or a roof are left out, a pole on the ground is not', () => {
  const house = box([-10, 0, -10], [10, 12, 10], STONE, ROOF), count = (faces: OutsideFace[]) => partsOf(faces).reduce((n, p) => n + p.solid.triangles.length, 0);
  assert.equal(count([...house, ...box([-9, 11.98, 0], [9, 12.03, 0.1], GRASS, GRASS)]), count(house));
  assert.ok(count([...house, ...box([20, 0, 0], [20.1, 15, 0.1], GRASS, GRASS)]) > count(house));
});

test('no tree under it or in what it encloses, but on its lawns', () => {
  const ring = [box([-40, 0, -40], [40, 9, -30], STONE, ROOF), box([-40, 0, 30], [40, 9, 40], STONE, ROOF), box([-40, 0, -30], [-30, 9, 30], STONE, ROOF), box([30, 0, -30], [40, 9, 30], STONE, ROOF)].flat();
  const rows = closedRows([...ring, ...quad([-60, 0.2, -60], [-60, 0.2, 60], [60, 0.2, 60], [60, 0.2, -60], GRASS)]), closed = (x: number, z: number) => rows.some(([x0, x1, z0]) => x >= x0 && x < x1 && z >= z0 && z < z0 + 4);
  assert.ok(closed(0, 0) && closed(35, 0));
  assert.ok(!closed(50, 0) && !closed(0, -55));
  // A wall that ends a hand's breadth into a cell keeps its corner too, and a metre by it.
  const house = closedRows(box([-20.3, 0, -20.3], [20.3, 9, 20.3], STONE, ROOF)), by = (at: number) => house.some(([x0, x1, z0]) => at >= x0 && at < x1 && at >= z0 && at < z0 + 4);
  assert.ok(by(-20.2) && by(20.2) && by(20.6) && !by(25));
});

test('far away a dome stays round, a wall straight, and windows go', () => {
  const at = (ring: number, i: number): OutsideFace['p'][number] => { const up = ring * Math.PI / 12, round = i * Math.PI / 8; return [12 * Math.cos(up) * Math.sin(round), 12 + 12 * Math.sin(up), 12 * Math.cos(up) * Math.cos(round)]; };
  const dome = Array.from({ length: 6 * 16 }, (_, n) => { const r = Math.floor(n / 16), i = n % 16; return quad(at(r, i), at(r + 1, i), at(r + 1, i + 1), at(r, i + 1), GOLD); }).flat();
  const panes = Array.from({ length: 300 }, (_, i) => box([-58 + (i % 60) * 2, 1 + 2 * Math.floor(i / 60), 20], [-57 + (i % 60) * 2, 2 + 2 * Math.floor(i / 60), 20.1], GRASS, GRASS, true)).flat();
  const parts = partsOf([...box([-60, 0, -20], [60, 12, 20], STONE, ROOF), ...dome, ...panes]), far = parts.map((p) => p.far!), count = far.reduce((n, p) => n + p.triangles.length, 0);
  assert.ok(count > 60 && count < 300, `${count} triangles`);
  // At its middle height, a dome is as wide as it was.
  const points = far.flatMap(({ points: all, triangles }) => triangles.flatMap((t) => [[0, 1], [1, 2], [2, 0]].map(([i, j]) => [all[t[i]], all[t[j]]])));
  const low = Math.min(...far.flatMap((p) => p.points.map((q) => q[1]))), top = Math.max(...far.flatMap((p) => p.points.map((q) => q[1])));
  assert.ok(top - low > 23.4);
  const level = top - 6, cut = points.filter(([a, b]) => (a[1] - level) * (b[1] - level) < 0).map(([a, b]) => { const t = (level - a[1]) / (b[1] - a[1]); return a[0] + t * (b[0] - a[0]); });
  const wide = Math.max(...cut) - Math.min(...cut);
  assert.ok(wide > 19 && wide < 21.5, `${wide} m`);
});

test('far away a row of large dark openings stays, in two triangles each, and a few among small windows do not', () => {
  const DARK: Colour = [30, 30, 30], pane = (x: number, y: number, wide: number, high: number) => quad([x, y, 20.05], [x + wide, y, 20.05], [x + wide, y + high, 20.05], [x, y + high, 20.05], DARK);
  const dark = (panes: OutsideFace[][]) => partsOf([...box([-30, 0, -20], [30, 12, 20], STONE, ROOF), ...panes.flat()]).reduce((n, p) => { const { wall } = p.look(); return n + (wall[0] < 100 ? p.far!.triangles.length : 0); }, 0);
  const arches = Array.from({ length: 10 }, (_, i) => pane(-27 + 5.5 * i, 2, 3.5, 5)), windows = Array.from({ length: 50 }, (_, i) => pane(-29 + 2.3 * (i % 25), 8 + 1.9 * Math.floor(i / 25), 1.5, 1.6));
  assert.equal(dark(arches), 20);
  assert.equal(dark([...arches.slice(0, 2), ...windows]), 0);
});

test('its shape for far away is small', () => {
  const many = Array.from({ length: 200 }, (_, i) => box([-10 + (i % 20), 1 + Math.floor(i / 20), 10], [-9.5 + (i % 20), 1.6 + Math.floor(i / 20), 10.1], GRASS, GRASS, true)).flat();
  assert.ok(partsOf([...box([-10, 0, -10], [10, 12, 10], STONE, ROOF), ...many]).reduce((n, p) => n + (p.far?.triangles.length ?? 0), 0) <= 400);
});

test('each landmark of the list has its two files, which name its place', () => {
  for (const { id } of Object.values(LANDMARKS).flat()) for (const name of [id, `${id}-small`]) assert.ok(readOutside(fileOf(name)).location, name);
});

test('its small pieces show from near only, its columns from as far as its walls; all are solid', () => {
  const parts = partsOf([...box([0, 0, 0], [20, 10, 20], STONE, ROOF), ...box([24, 0, 8], [25, 8, 9], STONE, ROOF), ...box([5, 5, -2], [7, 7, -0.1], STONE, ROOF, true)]);
  const small = parts.map((p) => facesOf(p.solid, p)).flatMap(({ points, faces, large, own }) => faces.slice(large, own).flatMap((f) => Array.from(f.corners, (i) => points[i][1] - 1)));
  assert.ok(small.length > 0 && Math.min(...small) > 4.9 && Math.max(...small) < 7.1, `${Math.min(...small)} to ${Math.max(...small)}`);
  assert.ok(solidIn(parts)(6, 6, -1));
});
