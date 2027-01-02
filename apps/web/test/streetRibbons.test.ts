import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeckTops } from '@f-light/core/deckRoads';
import type { CityBuilding } from '@f-light/core/cityModels';
import type { Street } from '@f-light/core/streetFile';
import type { Stretch } from '../src/render/ribbon.ts';
import { DIRT, groundUnder, layRibbons, layRoads, RAISED, roadsOnDecks, streetTiles } from '../src/render/streetRibbons.ts';
import { GroundTriangles, type GroundPart, type OnGround } from '../src/render/onGround.ts';
import { alongLine, uncovered, type Triangle } from './covered.ts';

const street = (points: [number, number][], more: Partial<Street> = {}): Street => ({ kind: 'minor', width_m: 8, points, ...more });
const nowhere = () => false;

/** Ground of cells metres a side, two triangles each, from (-200, -200) to (200, 200). */
function ground(height: (x: number, z: number) => number, cell: number): GroundPart {
  const n = 400 / cell, positions: number[] = [], normals: number[] = [], indices: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = i * cell - 200, z = j * cell - 200;
    positions.push(x, height(x, z), z);
    normals.push(0, 1, 0);
    if (i < n && j < n) { const k = j * (n + 1) + i; indices.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1); }
  }
  return { x: 0, z: 0, positions, normals, indices, x0: -200, z0: -200, x1: 200, z1: 200 };
}
/** All the steps, without a pause. */
function whole<T>(steps: Generator<undefined, T>): T {
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}
const lay = (tiles: Map<string, Stretch[]>, part: GroundPart, lift = 0) =>
  [...tiles].map(([key, list]) => whole(layRibbons(list, 0, 0, whole(groundUnder([part], ...key.split(',').map(Number) as [number, number], 125)), lift)));
/** The area of its triangles from above, m2: negative for one that faces down. */
function areas({ positions: p, indices }: OnGround) {
  return Array.from({ length: indices.length / 3 }, (_, t) => {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[3 * t + k]);
    return ((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a])) / 2;
  });
}

test('a straight street on flat ground faces up, whole and at its height', () => {
  const tiles = streetTiles([street([[10, 10], [10, 50]])], 125, nowhere);
  assert.deepEqual([...tiles.keys()], ['0,0']);
  const [ribbons] = lay(tiles, ground(() => 3, 400), 0.02);
  const { positions, normals } = ribbons, all = areas(ribbons);
  assert.ok(all.every((area) => area > 0)); // counter-clockwise from above: Babylon draws no other side
  assert.ok(Math.abs(all.reduce((a, b) => a + b) - 8 * 40) < 1e-6);
  for (let i = 0; i < positions.length; i += 3) assert.ok(Math.abs(positions[i + 1] - 3.02) < 1e-6 && normals[i + 1] > 0.999);
});

test('a dirt road\'s normals are shorter: by where across it they are, and asphalt\'s are whole', () => {
  const points: [number, number][] = [[10, 10], [10, 50], [40, 50]], lengths = (more: Partial<Street>) => {
    const [{ positions: p, normals: n }] = lay(streetTiles([street(points, more)], 125, nowhere), ground(() => 0, 10));
    return Array.from({ length: n.length / 3 }, (_, i) => ({ x: p[3 * i], z: p[3 * i + 2], length: Math.hypot(n[3 * i], n[3 * i + 1], n[3 * i + 2]) }));
  };
  assert.ok(lengths({}).every(({ length }) => Math.abs(length - 1) < 1e-6));
  // On its first stretch, going along z: 8 m wide round x = 10.
  const first = lengths({ unpaved: true }).filter(({ z }) => z < 40);
  assert.ok(first.length > 8);
  for (const { x, length } of first) assert.ok(Math.abs(length - DIRT.middle - DIRT.edge * (x - 10) / 4) < 1e-6, `${length} at ${x}`);
});

test('a street lies on the ground as drawn: on the triangles, not on what they stand for', () => {
  const height = (x: number, z: number) => 2 * Math.sin(z / 12) + x * 0.05, cell = 20;
  // The drawn height: across the triangle of its cell.
  const drawn = (x: number, z: number) => {
    const i = Math.floor(x / cell) * cell, j = Math.floor(z / cell) * cell, u = (x - i) / cell, v = (z - j) / cell;
    const [a, b, c, d] = [height(i, j), height(i + cell, j), height(i, j + cell), height(i + cell, j + cell)];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  const [ribbons] = lay(streetTiles([street([[20, 5], [37, 60]])], 125, nowhere), ground(height, cell));
  const { positions: p, indices } = ribbons;
  assert.ok(indices.length > 12);
  for (let t = 0; t < indices.length; t += 3) {
    const [x, y, z] = [0, 1, 2].map((axis) => (p[3 * indices[t] + axis] + p[3 * indices[t + 1] + axis] + p[3 * indices[t + 2] + axis]) / 3);
    assert.ok(Math.abs(y - drawn(x, z)) < 1e-6, `off by ${y - drawn(x, z)} at ${x}, ${z}`);
  }
});

test('stretches meet at bends and tile edges; paving is left out', () => {
  const tiles = streetTiles([street([[40, 10], [160, 10], [160, 90]])], 125, nowhere);
  const all = [...tiles.values()].flat();
  assert.ok(tiles.size > 1);
  for (let i = 1; i < all.length; i++) assert.deepEqual(all[i].from, all[i - 1].to);
  assert.equal(streetTiles([street([[100, 10], [160, 10]])], 125, (x) => x > 120).size, 0);
});

test('a street keeps its width up to a sharp bend, whatever square each piece is in', () => {
  const hills = ground((x, z) => 2 * Math.sin(x / 17) + Math.cos(z / 11), 10);
  const lines: [number, number][][] = [
    [[20, 20], [100, 30], [180, 60]], [[20, 20], [20, 150], [160, 150]], [[20, 20], [180, 40], [30, 70]], [[30, 70], [180, 40], [20, 20]],
    [[20, 100], [180, 100], [60, 100]], [[20, 20], [100, 20], [103, 23], [104, 27], [102, 31], [98, 33], [20, 40]],
  ];
  for (const points of lines) for (const width_m of [6, 24]) {
    const triangles = lay(streetTiles([street(points, { width_m })], 125, nowhere), hills).flatMap(({ positions: p, indices }) =>
      Array.from({ length: indices.length / 3 }, (_, t) => [0, 1, 2].flatMap((k) => [p[3 * indices[3 * t + k]], p[3 * indices[3 * t + k] + 2]]) as unknown as Triangle));
    const { missing, where } = uncovered(alongLine(points, width_m / 2), triangles);
    assert.equal(missing, 0, `${JSON.stringify(points)}, ${width_m} m: ${where.slice(0, 3).join(' ')}`);
  }
});

test('a line that turns straight back or repeats a point is drawn without gaps in its numbers', () => {
  const tiles = streetTiles([street([[0, 0], [0, 0], [0, 30], [0, 0]])], 125, nowhere);
  for (const ribbons of lay(tiles, ground(() => 0, 50))) {
    for (const n of ribbons.positions) assert.ok(Number.isFinite(n));
    assert.ok(areas(ribbons).every((area) => area >= 0));
  }
});

test('a square is laid in steps, a few of its streets in each', () => {
  const many = Array.from({ length: 50 }, (_, k) => street([[2 * k, 5], [2 * k, 50]])), [[, list]] = streetTiles(many, 125, nowhere), fine = ground(() => 0, 2);
  assert.equal([...groundUnder([fine, fine], 0, 0, 125)].length, 3);
  assert.equal([...layRibbons(list, 0, 0, whole(groundUnder([fine], 0, 0, 125)), 0)].length, 3);
});

test('each square\'s ribbons are its own, however large the one laid before or after', () => {
  const height = (x: number, z: number) => Math.sin(x / 9) + Math.cos(z / 7), fine = ground(height, 2), coarse = ground(height, 50);
  const small = streetTiles([street([[20, 5], [37, 60]])], 125, nowhere), large = streetTiles([street([[-190, -20], [190, 40]], { width_m: 60 })], 125, nowhere);
  const [first] = lay(small, coarse), kept = structuredClone(first);
  assert.ok(Math.max(...lay(large, fine).map(({ indices }) => indices.length)) > 3 * 4096); // past the room there is at first
  assert.deepEqual(first, kept);
  assert.deepEqual(lay(small, coarse)[0], kept);
});

test('a road goes on over a bridge: on its deck, and on a bank from its end to the ground', () => {
  // A deck from 40 to 120, 1 m over ground that is as high as it from 130 on.
  const land = (x: number) => (x < 120 ? -1 : Math.min(0, -1 + (x - 120) / 10)), part = ground((x) => land(x), 5), decks = new DeckTops();
  const points = new Float32Array([40, 0, 90, 40, 0, 110, 120, 0, 110, 120, 0, 90]);
  decks.add({ points, faces: [{ corners: [0, 2, 1, 0, 3, 2] }], own: 1, facade: 'plain', roof: [146, 144, 140], sea: true } as unknown as CityBuilding, 0, 0, 0);
  const over = street([[40, 100], [110, 100]], { bridge: true }), on = street([[110, 100], [190, 100]]), other = street([[20, 20], [180, 20]]);
  const roads = whole(roadsOnDecks([over, on, other], decks, land, 250, '0,0', nowhere));
  assert.deepEqual([...roads.keys()], [over, on], 'the one with no deck is as it was');
  const box = { x0: 0, z0: 0, x1: 250, z1: 250 }, tops = new GroundTriangles();
  tops.begin(0, 0, 250, 250);
  tops.add({ x: 0, z: 0, positions: decks.positions, normals: decks.normals, indices: decks.indices, ...box });
  tops.sort();
  const { positions: p, normals: n, indices } = whole(layRoads([...roads.values()].flat(), 0, 0, whole(groundUnder([part], 0, 0, 250)), 0, tops, land));
  // Along the middle there is no gap, and no step that a wheel would feel: the highest road at each place.
  const high = (x: number, z: number) => {
    let y = -Infinity;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + k]), side = (i: number, j: number) => (p[j] - p[i]) * (z - p[i + 2]) - (p[j + 2] - p[i + 2]) * (x - p[i]);
      const u = side(b, c), v = side(c, a), w = side(a, b), sum = u + v + w;
      if (Math.abs(sum) > 1e-3 && Math.min(u, v, w) >= -1e-3) y = Math.max(y, (u * p[a + 1] + v * p[b + 1] + w * p[c + 1]) / sum);
    }
    return y;
  };
  let before = high(41.3, 100.2);
  for (let x = 42.3; x < 188; x++) {
    const y = high(x, 100.2);
    assert.ok(Math.abs(y - before) < 0.16, `${x}: ${before} to ${y}`);
    before = y;
  }
  assert.ok(Math.abs(high(80.3, 100.2)) < 1e-6);
  for (let i = 0; i < p.length; i += 3) if (p[i] < 115) assert.ok(Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - RAISED.deck) < 1e-5 || Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - RAISED.bank) < 1e-5);
});

test('over a hole between two decks a road hangs in the air, with nothing on the ground under it', () => {
  const land = () => -9, part = ground(() => -9, 5), decks = new DeckTops();
  for (const [x0, x1] of [[40, 90], [120, 180]]) decks.add({ points: new Float32Array([x0, 0, 90, x0, 0, 110, x1, 0, 110, x1, 0, 90]), faces: [{ corners: [0, 2, 1, 0, 3, 2] }], own: 1, facade: 'plain', roof: [146, 144, 140], sea: true } as unknown as CityBuilding, 0, 0, 0);
  const over = street([[44, 100], [176, 100]], { bridge: true, width_m: 10 }), stretches = whole(roadsOnDecks([over], decks, land, 250, '0,0', nowhere)).get(over)!;
  const tops = new GroundTriangles();
  tops.begin(0, 0, 250, 250);
  tops.add({ x: 0, z: 0, positions: decks.positions, normals: decks.normals, indices: decks.indices, x0: 0, z0: 0, x1: 250, z1: 250 });
  tops.sort();
  const { positions: p } = whole(layRoads(stretches, 0, 0, whole(groundUnder([part], 0, 0, 250)), 0, tops, land));
  const along = stretches.filter((s) => s.bank).flatMap(({ from, to }) => [from.left[0], to.left[0]]);
  assert.ok(Math.min(...along) < 90.1 && Math.max(...along) > 119.9);
  for (let i = 0; i < p.length; i += 3) assert.ok(p[i + 1] > -1.3 && p[i + 1] < 0.01, `${p[i]}: ${p[i + 1]}`);
});

test('a bank begins no wider than its deck, and widens to the street\'s width on the way down', () => {
  // The deck goes 2 m to one side of the line and 10 m to the other; the street is 10 m wide.
  const land = (x: number) => (x < 120 ? -1 : Math.min(0, -1 + (x - 120) / 10)), decks = new DeckTops();
  decks.add({ points: new Float32Array([40, 0, 98, 40, 0, 110, 120, 0, 110, 120, 0, 98]), faces: [{ corners: [0, 2, 1, 0, 3, 2] }], own: 1, facade: 'plain', roof: [146, 144, 140], sea: true } as unknown as CityBuilding, 0, 0, 0);
  for (const points of [[[44, 100], [190, 100]], [[190, 100], [44, 100]]] as [number, number][][]) {
    const over = street(points, { bridge: true, width_m: 10 });
    const banks = whole(roadsOnDecks([over], decks, land, 250, '0,0', nowhere)).get(over)!.filter(({ bank }) => bank);
    const low = banks.flatMap(({ from, to }) => [from, to]).map(({ left, right }) => [(left[0] + right[0]) / 2, Math.min(left[1], right[1]), Math.max(left[1], right[1])]).sort((a, b) => a[0] - b[0]);
    assert.ok(banks.length > 1);
    for (const [x, near, far] of low) { assert.ok(x > 120.1 || Math.abs(near - 98) < 0.1, `${x}: ${near}`); assert.ok(Math.abs(far - 105) < 1e-6 || x > 120.1); }
    for (let i = 1; i < low.length; i++) assert.ok(low[i][1] <= low[i - 1][1] + 1e-6);
    assert.ok(Math.abs(low[low.length - 1][1] - 95) < 1e-6);
  }
});
