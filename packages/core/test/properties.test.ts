// Properties that must hold for any input, not just the examples in the other tests: fast-check
// makes up many inputs and, when one fails, shrinks it to the smallest that still does. Each
// property runs 100 inputs (fast-check's default); a failure prints its seed to replay it.
// fc.assert returns a promise: await it, or a failure is reported after its test has passed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { multiply, normalize, rotate, rotateInto, turnBy, unrotateInto, type Quat, type Vec3 } from '../src/math.ts';
import { parseTrack, TrackError } from '../src/race/track.ts';
import { decodeStreets, encodeStreets, STREET_KINDS, type Street } from '../src/streetFile.ts';
import { decodeTerrain, encodeTerrain, terrainHeight, type TerrainChunk } from '../src/terrain.ts';
import { decodeTreeFile, encodeTreeFile, treesInTile, treeTileAt, type TreeFileInput } from '../src/treeFile.ts';
import { decodeWorldTrees, encodeWorldTrees } from '../src/worldTrees.ts';

/** A place's origin, m: anywhere a map may be centred. */
const origin = fc.record({ x: fc.double({ min: -5e4, max: 5e4, noNaN: true }), z: fc.double({ min: -5e4, max: 5e4, noNaN: true }) });
/** An offset from the origin the files can hold, m (Int16 decimetres). */
const offset = fc.double({ min: -3276, max: 3276, noNaN: true });

test('a tree file reads back the trees it was made from, each in its own tile', async () => {
  const input = fc.record({
    origin,
    tileSize: fc.integer({ min: 16, max: 1024 }),
    species: fc.uniqueArray(fc.stringMatching(/^[a-z]{1,12}$/), { minLength: 1, maxLength: 6 }),
  }).chain((head) => fc.record({
    origin: fc.constant(head.origin), tileSize: fc.constant(head.tileSize), species: fc.constant(head.species),
    trees: fc.array(fc.record({
      dx: offset, dz: offset, height: fc.double({ min: 0, max: 6553, noNaN: true }),
      species: fc.integer({ min: 0, max: head.species.length - 1 }), seed: fc.integer({ min: 0, max: 255 }),
    }).map(({ dx, dz, ...t }) => ({ ...t, x: head.origin.x + dx, z: head.origin.z + dz })), { maxLength: 60 }),
  }));
  await fc.assert(fc.property(input, (file: TreeFileInput) => {
    const bytes = encodeTreeFile(file);
    const read = decodeTreeFile(bytes);
    assert.equal(read.trees.length, file.trees.length);
    assert.deepEqual(read.species, file.species);
    assert.equal(read.tileSize, file.tileSize);
    // Written again, the file is the same: nothing drifts from one build to the next.
    assert.deepEqual(encodeTreeFile(read), bytes);
    // Every tree is within the stored rounding (5 cm) of one given, and in the tile it says.
    const left = [...file.trees];
    for (const t of read.trees) {
      const i = left.findIndex((g) => g.species === t.species && g.seed === t.seed
        && Math.abs(g.x - t.x) <= 0.051 && Math.abs(g.z - t.z) <= 0.051 && Math.abs(g.height - t.height) <= 0.051);
      assert.ok(i >= 0, `a tree read back that was not written: ${JSON.stringify(t)}`);
      left.splice(i, 1);
      const { ix, iz } = treeTileAt(read, t.x, t.z);
      assert.ok(treesInTile(read, ix, iz).includes(t));
    }
  }));
});

test('a street file reads back its streets, points within the stored rounding', async () => {
  const street = fc.record({
    kind: fc.constantFrom(...STREET_KINDS),
    width_m: fc.double({ min: 0.1, max: 6000, noNaN: true }),
    points: fc.array(fc.tuple(offset, offset), { minLength: 2, maxLength: 12 }),
    bridge: fc.option(fc.constant(true as const), { nil: undefined }),
  });
  await fc.assert(fc.property(origin, fc.array(street, { maxLength: 20 }), (o, given) => {
    const streets: Street[] = given.map(({ bridge, points, ...s }) => ({
      ...s, points: points.map(([dx, dz]) => [o.x + dx, o.z + dz] as [number, number]), ...(bridge ? { bridge } : {}),
    }));
    const bytes = encodeStreets(o, streets);
    const read = decodeStreets(bytes);
    assert.equal(read.length, streets.length);
    read.forEach((s, i) => {
      const g = streets[i];
      assert.equal(s.kind, g.kind);
      assert.equal(s.bridge, g.bridge);
      assert.ok(Math.abs(s.width_m - g.width_m) <= 0.051);
      assert.equal(s.points.length, g.points.length);
      s.points.forEach(([x, z], k) => assert.ok(Math.abs(x - g.points[k][0]) <= 0.051 && Math.abs(z - g.points[k][1]) <= 0.051));
    });
    assert.deepEqual(encodeStreets(o, read), bytes);
  }));
});

test('a world tree tile reads back its trees within its rounding', async () => {
  const tree = fc.record({
    u: fc.double({ min: 0, max: 1, noNaN: true }), v: fc.double({ min: 0, max: 1, noNaN: true }),
    height: fc.double({ min: 0, max: 6553, noNaN: true }), kind: fc.integer({ min: 0, max: 5 }),
  });
  await fc.assert(fc.property(fc.array(tree, { maxLength: 60 }), fc.boolean(), (trees, own) => {
    const bytes = encodeWorldTrees(trees, own);
    const read = decodeWorldTrees(bytes);
    assert.equal(read.length, trees.length);
    read.forEach((t, i) => {
      const g = trees[i];
      assert.equal(t.kind, g.kind);
      assert.ok(Math.abs(t.u - g.u) <= 0.5 / 65535 + 1e-12 && Math.abs(t.v - g.v) <= 0.5 / 65535 + 1e-12);
      assert.ok(Math.abs(t.height - g.height) <= 0.051);
    });
    assert.deepEqual(encodeWorldTrees(read, own), bytes);
  }));
});

test('a terrain file keeps every height within its step, and the ground between samples within theirs', async () => {
  const terrain = fc.record({
    count: fc.integer({ min: 1, max: 3 }),
    chunk: fc.integer({ min: 50, max: 2000 }),
    k: fc.integer({ min: 1, max: 3 }),
    low: fc.double({ min: -100, max: 3000, noNaN: true }),
    range: fc.double({ min: 0, max: 2000, noNaN: true }),
  }).chain(({ count, chunk, k, low, range }) => {
    const size = 2 ** k + 1;
    return fc.record({
      count: fc.constant(count), chunk: fc.constant(chunk),
      chunks: fc.array(fc.array(fc.double({ min: low, max: low + range, noNaN: true }), { minLength: size * size, maxLength: size * size })
        .map((h): TerrainChunk => ({ size, heights: Float32Array.from(h) })), { minLength: count * count, maxLength: count * count }),
      at: fc.tuple(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true })),
    });
  });
  await fc.assert(fc.property(terrain, ({ count, chunk, chunks, at }) => {
    const bytes = encodeTerrain(count, chunk, chunks);
    const read = decodeTerrain(bytes.buffer as ArrayBuffer);
    assert.equal(read.count, count);
    assert.equal(read.chunk, chunk);
    // Within the step it gives (half of it is the rounding, the rest the file's Float32 base and step).
    read.chunks.forEach((c, i) => c.heights.forEach((h, k) => assert.ok(Math.abs(h - chunks[i].heights[k]) <= read.step, `${h} for ${chunks[i].heights[k]}`)));
    // Anywhere on it, the ground is no higher or lower than the file's highest and lowest sample.
    const all = read.chunks.flatMap((c) => [...c.heights]);
    const reach = count * chunk / 2;
    const y = terrainHeight(read, -reach + at[0] * 2 * reach, -reach + at[1] * 2 * reach);
    assert.ok(y >= Math.min(...all) - 1e-6 && y <= Math.max(...all) + 1e-6);
  }));
});

const TRACKS = new URL('../src/data/tracks/', import.meta.url);
const shipped = readdirSync(TRACKS).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, TRACKS), 'utf8')) as unknown);

test('parseTrack takes a course back as it gave it, and refuses anything else with a TrackError', async () => {
  // What fast-check found: a version String() cannot write was a TypeError.
  assert.throws(() => parseTrack({ ...(shipped[0] as object), version: { toString: false } }), TrackError);
  // A shipped course with any field replaced by anything JSON can hold.
  const edited = fc.tuple(fc.constantFrom(...shipped), fc.string({ maxLength: 20 }), fc.jsonValue()).map(([track, key, value]) => {
    const copy = structuredClone(track) as Record<string, unknown>;
    const keys = Object.keys(copy);
    copy[keys.includes(key) ? key : keys[key.length % keys.length]] = value;
    return copy;
  });
  // Or a gate moved, resized or turned: those are numbers, and most such courses still parse.
  const moved = fc.tuple(fc.constantFrom(...shipped), fc.nat(), fc.string({ maxLength: 8 }), fc.double({ min: -1e4, max: 1e4 })).map(([track, n, key, value]) => {
    const copy = structuredClone(track) as { gates: Record<string, unknown>[] };
    const gate = copy.gates[n % copy.gates.length];
    const numbers = Object.keys(gate).filter((k) => typeof gate[k] === 'number');
    if (numbers.length) gate[numbers.includes(key) ? key : numbers[key.length % numbers.length]] = value;
    return copy;
  });
  await fc.assert(fc.property(fc.oneof(edited, moved, fc.jsonValue()), (json) => {
    let track;
    try { track = parseTrack(json); } catch (e) {
      assert.ok(e instanceof TrackError, `not a TrackError: ${String(e)}`);
      return;
    }
    // What it read, saved as JSON and read again, is the same course (as JSON: it has no -0).
    const saved = JSON.parse(JSON.stringify(track)) as unknown;
    assert.deepEqual(JSON.parse(JSON.stringify(parseTrack(saved))), saved);
  }));
});

const unit = fc.tuple(fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }),
  fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }))
  .filter((q) => Math.hypot(...q) > 0.1)
  .map((q): Quat => { const l = Math.hypot(...q); return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; });
const vector = fc.tuple(fc.double({ min: -1e3, max: 1e3, noNaN: true }), fc.double({ min: -1e3, max: 1e3, noNaN: true }),
  fc.double({ min: -1e3, max: 1e3, noNaN: true })).map((v): Vec3 => v);
const close = (a: readonly number[], b: readonly number[], tol: number) => a.every((x, i) => Math.abs(x - b[i]) <= tol);
const tolFor = (v: Vec3) => 1e-9 * (1 + Math.hypot(...v));

test('rotations keep lengths, undo each other and compose as the quaternion product', async () => {
  await fc.assert(fc.property(unit, unit, vector, (a, b, v) => {
    const out: Vec3 = [0, 0, 0], back: Vec3 = [0, 0, 0];
    const turned = rotate(a, v);
    assert.ok(Math.abs(Math.hypot(...turned) - Math.hypot(...v)) <= tolFor(v));
    assert.ok(close(rotateInto(out, a, v), turned, tolFor(v)));
    assert.ok(close(unrotateInto(back, a, turned), v, tolFor(v)));
    assert.ok(close(rotate(multiply(a, b), v), rotate(a, rotate(b, v)), tolFor(v)));
  }));
});

test('turnBy keeps the attitude a unit quaternion and turns about the body rates', async () => {
  const rates = fc.tuple(fc.double({ min: -50, max: 50, noNaN: true }), fc.double({ min: -50, max: 50, noNaN: true }),
    fc.double({ min: -50, max: 50, noNaN: true })).map((w): Vec3 => w);
  await fc.assert(fc.property(unit, rates, fc.double({ min: 0, max: 0.05, noNaN: true }), (q0, w, dt) => {
    const q = turnBy([...q0], w, dt);
    assert.ok(Math.abs(Math.hypot(...q) - 1) <= 1e-12);
    // The body's spin axis is left where it was, as a turn about it must.
    const axis = normalize(w);
    if (Math.hypot(...axis) > 0) assert.ok(close(rotate(q, axis), rotate(q0, axis), 1e-9));
  }));
});
