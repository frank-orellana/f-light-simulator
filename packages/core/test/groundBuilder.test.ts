// The ground of world tiles is built with next to no garbage (groundBuilder.ts, rtin.ts). This checks it
// against how both were built before (copied below, with lists that grow): the same corners and triangles, to
// the last number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GroundBuilder, type GridGround } from '../src/groundBuilder.ts';
import { FLAT, rtinFor, type GridMesh } from '../src/rtin.ts';
import { cutGround, TUNNELS, type Bore } from '../src/tunnels.ts';
import { skirtDepth, tileOf, tileRect, WorldGround } from '../src/worldTiles.ts';

function oldGrid(size: number, errors: Float32Array, tolerance: number): GridMesh {
  const max = size - 1, index = new Int32Array(size * size).fill(-1), vertices: number[] = [], triangles: number[] = [];
  const vertex = (x: number, y: number) => {
    const i = y * size + x;
    if (index[i] < 0) {
      index[i] = vertices.length / 2;
      vertices.push(x, y);
    }
    return index[i];
  };
  const visit = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
    const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
    if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && errors[my * size + mx] > tolerance) {
      visit(cx, cy, ax, ay, mx, my);
      visit(bx, by, cx, cy, mx, my);
    } else triangles.push(vertex(ax, ay), vertex(bx, by), vertex(cx, cy));
  };
  visit(0, 0, max, max, max, 0);
  visit(max, max, 0, 0, 0, max);
  return { vertices: Uint16Array.from(vertices), triangles: Uint32Array.from(triangles) };
}

function oldGround({ rect: r, size, heights, base, skirt, skip, colour }: GridGround, grids: readonly GridMesh[], bores: readonly Bore[]) {
  const max = size - 1, dx = (r.x1 - r.x0) / max, dz = (r.z1 - r.z0) / max, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
  const yAt = (col: number, row: number) => heights[Math.min(max, Math.max(0, row)) * size + Math.min(max, Math.max(0, col))] - base;
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], colors: number[] = [], indices: number[] = [], starts: number[] = [];
  const made = new Int32Array(3 * size * size).fill(-1);
  const corner = (col: number, row: number, of: number) => { // 0: the ground's, 1 and 2: a skirt's upper and lower edge's
    const at = row * size + col, key = of * size * size + at;
    if (made[key] >= 0) return made[key];
    positions.push(col * dx - (cx - r.x0), yAt(col, row) - (of === 2 ? skirt : 0), row * dz - (cz - r.z0));
    const sx = (yAt(col + 1, row) - yAt(col - 1, row)) / (2 * dx), sz = (yAt(col, row + 1) - yAt(col, row - 1)) / (2 * dz), l = Math.hypot(sx, 1, sz) * (of ? 2 : 1);
    normals.push(-sx / l, 1 / l, -sz / l);
    uvs.push(col / max, row / max);
    colors.push(...(colour.heights[at] <= colour.sea ? colour.below : colour.above), 1);
    return made[key] = positions.length / 3 - 1;
  };
  for (const { vertices, triangles } of grids) {
    const start = indices.length;
    starts.push(start);
    const col = (i: number) => vertices[2 * i], row = (i: number) => vertices[2 * i + 1];
    const inside = (i: number) => Math.abs(r.x0 + col(i) * dx) < skip && Math.abs(r.z0 + row(i) * dz) < skip;
    const onBorder = (p: number, q: number) => (col(p) === col(q) && (col(p) === 0 || col(p) === max))
      || (row(p) === row(q) && (row(p) === 0 || row(p) === max));
    const at = (i: number, of = 0) => corner(col(i), row(i), of);
    for (let t = 0; t < triangles.length; t += 3) {
      const a = triangles[t];
      let b = triangles[t + 1], c = triangles[t + 2];
      if (inside(a) && inside(b) && inside(c)) continue;
      if ((col(b) - col(a)) * (row(c) - row(a)) - (row(b) - row(a)) * (col(c) - col(a)) <= 0) [b, c] = [c, b];
      indices.push(at(a), at(b), at(c));
      for (const [p, q] of [[a, b], [b, c], [c, a]]) if (onBorder(p, q)) indices.push(at(p, 1), at(p, 2), at(q, 1), at(q, 1), at(p, 2), at(q, 2));
    }
    if (!bores.length) continue;
    const own = indices.splice(start);
    for (const k of cutGround(bores, cx, cz, [{ data: positions, size: 3 }, { data: normals, size: 3 }, { data: uvs, size: 2 }, { data: colors, size: 4 }], own) ?? own) indices.push(k);
  }
  return {
    starts, data: {
      positions: Float32Array.from(positions), normals: Float32Array.from(normals), uvs: Float32Array.from(uvs), colors: Float32Array.from(colors), indices: Uint32Array.from(indices),
    },
  };
}

function* building(ground: GridGround, grids: readonly GridMesh[], bores: readonly Bore[]) {
  const builder = GroundBuilder.take(ground), starts: number[] = [];
  for (const grid of grids) {
    const start = builder.indexCount;
    starts.push(start);
    for (let t = 0; t < grid.triangles.length; t += 3000) { builder.add(grid, t, t + 3000); yield; }
    builder.cut(start, bores);
  }
  return { starts, data: builder.done() };
}
function built(...given: Parameters<typeof building>) {
  const steps = building(...given);
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}

const SEA = [0.17, 0.3, 0.42], GRASS = [0.25, 0.45, 0.2];
/** A tile's ground, by the height at each column and row. */
function groundOf(size: number, side: number, heightAt: (col: number, row: number) => number, more: Partial<GridGround> = {}): GridGround {
  const heights = Float32Array.from({ length: size * size }, (_, i) => heightAt(i % size, Math.floor(i / size)));
  return { rect: { x0: -side * 0.3, z0: 170.25, x1: side * 0.7, z1: 170.25 + side * 1.01 }, size, heights, base: 5.822, skirt: skirtDepth(side, size), skip: 0, colour: { heights, sea: 0.05, below: SEA, above: GRASS }, ...more };
}
const hills = (col: number, row: number) => Math.max(0, 40 * Math.sin(col / 9) * Math.cos(row / 7) + 0.3 * ((col * 7 + row * 13) % 5));
const cliff = (col: number, row: number) => (col + row > 120 ? 900 : 200) + 3 * Math.sin(col * row);
const GROUNDS = {
  hills: groundOf(129, 1800, hills), 'a cliff': groundOf(129, 460, cliff), level: groundOf(129, 14_000, () => 3), sea: groundOf(65, 7000, () => 0),
  'all rough': groundOf(129, 900, (col, row) => 9 * Math.sin(col * 12.9898 + row * 78.233)), 'two heights a side': groundOf(2, 60, (col, row) => col + 2 * row),
  "round the map's own ground": groundOf(129, 1800, hills, { skip: 700 }), 'all in it': groundOf(33, 400, hills, { skip: 5000 }),
};
/** Its exact mesh, or its far versions in one. */
const gridsOf = ({ size, heights }: GridGround, tolerances: readonly number[]) => tolerances.map((tolerance) => rtinFor(size).mesh(rtinFor(size).errors(heights, tolerance), tolerance));

test("a grid's triangles are those of before", () => {
  for (const [name, { size, heights }] of Object.entries(GROUNDS)) for (const tolerance of [FLAT + 0.01, 0.5, 6]) {
    const errors = rtinFor(size).errors(heights, tolerance);
    assert.deepEqual(rtinFor(size).mesh(errors, tolerance), oldGrid(size, errors, tolerance), `${name}, ${tolerance} m`);
  }
});

test("a tile's ground is that of before, exact and from afar", () => {
  for (const [name, ground] of Object.entries(GROUNDS)) for (const tolerances of [[FLAT + 0.01], [6, 2]]) {
    const grids = gridsOf(ground, tolerances);
    assert.deepEqual(built(ground, grids, []), oldGround(ground, grids, []), `${name}, ${tolerances.join(' and ')} m`);
  }
});

test('two under way at once do not disturb each other', () => {
  const grounds = [GROUNDS.hills, GROUNDS['all rough'], GROUNDS['a cliff']], grids = grounds.map((ground) => gridsOf(ground, [FLAT + 0.01, 1]));
  const steps = grounds.map((ground, i) => building(ground, grids[i], [])), ends: ReturnType<typeof built>[] = [];
  while (ends.filter(Boolean).length < grounds.length) steps.forEach((s, i) => { const step = s.next(); if (step.done && step.value) ends[i] = step.value; });
  grounds.forEach((ground, i) => { assert.deepEqual(ends[i], oldGround(ground, grids[i], [])); });
});

test('a tile keeps its ground when its builder builds the next, and nobody else may write to it', () => {
  const [first, next] = [GROUNDS['all rough'], GROUNDS.hills].map((ground) => ({ ground, grids: gridsOf(ground, [FLAT + 0.01]) }));
  const builder = GroundBuilder.take(first.ground);
  builder.add(first.grids[0]);
  const data = builder.done(), was = structuredClone(data);
  /** The kinds of data that are not as they were: not deepEqual, whose report on so many numbers takes gigabytes. */
  const changed = () => (['positions', 'normals', 'uvs', 'colors', 'indices'] as const).filter((kind) => Array.from(data[kind]).some((v, i) => v !== was[kind][i]));
  const again = GroundBuilder.take(next.ground);
  assert.ok(again === builder, 'the same one, used again');
  again.add(next.grids[0]);
  assert.deepEqual(changed(), [], 'while the next is under way');
  again.done();
  assert.deepEqual(changed(), [], 'and once it is done');
  // @ts-expect-error The type check fails if these can be written to.
  const write = () => { data.positions[0] = 0; };
  assert.equal(typeof write, 'function'); // never called: only its types matter
});

test("a tunnel's way is cut out as before", () => {
  const [{ mouths: [mouth] }] = TUNNELS, origin = { lat: mouth[0] - 0.02, lon: mouth[1] + 0.01, elevation: 4 }, { bores } = new WorldGround(origin), [b] = bores;
  const tile = tileOf(mouth[0], mouth[1], 15), rect = tileRect(origin, tile), size = 129;
  const hill = (col: number, row: number) => {
    const x = rect.x0 + col / 128 * (rect.x1 - rect.x0), z = rect.z0 + row / 128 * (rect.z1 - rect.z0), along = (x - b.x) * b.ux + (z - b.z) * b.uz;
    return Math.min(100, 50 + Math.max(0, Math.min(along + 12, b.length + 12 - along)) * 1.2);
  };
  const ground = groundOf(size, rect.x1 - rect.x0, hill, { rect, base: 4 });
  for (const tolerances of [[FLAT + 0.01], [3, 1]]) {
    const grids = gridsOf(ground, tolerances), now = built(ground, grids, bores);
    assert.deepEqual(now, oldGround(ground, grids, bores));
    assert.notEqual(now.data.positions.length, built(ground, grids, []).data.positions.length, 'some is cut');
  }
});
