// Properties that must hold for any input, not just the examples in the other tests: fast-check
// makes up many inputs and, when one fails, shrinks it to the smallest that still does. Each
// property runs 100 inputs (fast-check's default); a failure prints its seed to replay it.
// fc.assert returns a promise: await it, or a failure is reported after its test has passed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { Cells } from '../src/cells.ts';
import { applyPoiFlatten, heightAt, type Poi } from '../src/map.ts';
import { add, cross, multiply, normalize, rotate, rotateInto, scale, turnBy, unrotateInto, type Quat, type Vec3 } from '../src/math.ts';
import { parseTrack, TrackError } from '../src/race/track.ts';
import { decodeStreets, encodeStreets, STREET_KINDS, type Street } from '../src/streetFile.ts';
import { decodeTerrain, encodeTerrain, terrainHeight, type TerrainChunk } from '../src/terrain.ts';
import { decodeTreeFile, encodeTreeFile, treesInTile, treeTileAt, type TreeFileInput } from '../src/treeFile.ts';
import { decodeWorldTrees, encodeWorldTrees } from '../src/worldTrees.ts';
import { AIRFOILS, coefficients, flapEffectiveness, separation } from '../src/aero.ts';
import type { AircraftState, FlightModel } from '../src/flightModel.ts';
import type { Controls } from '../src/input.ts';
import { mix, surfaces } from '../src/mixer.ts';
import { centreAndMax, convertAxis, normalizeRates, RATE_FIELDS, rateAt, RATES_TYPES, SETPOINT_LIMIT, tidyAxis, type RateField, type RatesType } from '../src/rates.ts';
import { integrate } from '../src/rigidBody.ts';
import { gateAxes, gateCrossing } from '../src/gates.ts';
import { FlightPath } from '../src/mission/flightPath.ts';
import { MissionError, parseMission, type MissionTrigger } from '../src/mission/mission.ts';
import { MISSIONS } from '../src/mission/missions.ts';
import { FULL_TURN, MissionRunner, type MissionEvent } from '../src/mission/runner.ts';
import { MAX_ADVANCE, Simulation, STEP } from '../src/simulation.ts';
import { windAt, windyWorld, WIND_HEIGHT, WIND_TOP } from '../src/wind.ts';
import { FLAT_WORLD, isaDensity } from '../src/world.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';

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
    unpaved: fc.option(fc.constant(true as const), { nil: undefined }),
  });
  await fc.assert(fc.property(origin, fc.array(street, { maxLength: 20 }), (o, given) => {
    const streets: Street[] = given.map(({ bridge, unpaved, points, ...s }) => ({
      ...s, points: points.map(([dx, dz]) => [o.x + dx, o.z + dz] as [number, number]), ...(bridge ? { bridge } : {}), ...(unpaved ? { unpaved } : {}),
    }));
    const bytes = encodeStreets(o, streets);
    const read = decodeStreets(bytes);
    assert.equal(read.length, streets.length);
    read.forEach((s, i) => {
      const g = streets[i];
      assert.equal(s.kind, g.kind);
      assert.equal(s.bridge, g.bridge);
      assert.equal(s.unpaved, g.unpaved);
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
/** An aircraft in the air, level unless told otherwise. */
const flying = (position: Vec3, velocity: Vec3 = [0, 0, 0], extra: Partial<AircraftState> = {}): AircraftState =>
  ({ position, velocity, orientation: [0, 0, 0, 1], rates: [0, 0, 0], onGround: false, crashed: false, ...extra });

test('rotations keep lengths, undo each other and compose as the quaternion product', async () => {
  await fc.assert(fc.property(unit, unit, vector, (a, b, v) => {
    const out: Vec3 = [0, 0, 0], back: Vec3 = [0, 0, 0];
    const turned = rotate(a, v), axis: Vec3 = [a[0], a[1], a[2]], t = scale(cross(axis, v), 2);
    assert.deepEqual(turned, add(add(v, scale(t, a[3])), cross(axis, t)), 'as its formula in vectors, to the last digit');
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

// Physics math: the same laws for any angle, rate, stick or wind, not only the cases checked
// elsewhere. Each runs fast-check's 100 inputs unless it says otherwise.

const anyAngle = fc.double({ min: -1e3, max: 1e3, noNaN: true });
const foils = Object.values(AIRFOILS);

test('a panel\'s lift and drag are finite, come round every whole turn, and drag never goes below the airfoil\'s own', async () => {
  await fc.assert(fc.property(anyAngle, fc.constantFrom(...foils), fc.double({ min: 0.5, max: 20, noNaN: true }),
    fc.double({ min: -0.5, max: 0.5, noNaN: true }), (alpha, foil, aspect, camber) => {
      const a = coefficients(alpha, foil, aspect, [0, 0], camber);
      assert.ok(Number.isFinite(a[0]) && Number.isFinite(a[1]));
      assert.ok(a[1] >= foil.cd0 - 1e-12, `drag ${a[1]} below ${foil.cd0}`);
      const b = coefficients(alpha + 2 * Math.PI, foil, aspect, [0, 0], camber);
      assert.ok(close(a, b, 1e-9 * (1 + Math.abs(alpha))));
      // coefficients takes the angle round to -π..π first; separation is only asked there.
      const sigma = separation(Math.atan2(Math.sin(alpha), Math.cos(alpha)), foil.stall);
      assert.ok(sigma >= 0 && sigma <= 1 + 1e-12, `separation ${sigma}`);
    }));
});

test('a symmetric panel lifts the opposite way at the opposite angle, with the same drag', async () => {
  const even = foils.filter((f) => f.cl0 === 0);
  await fc.assert(fc.property(fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }), fc.constantFrom(...even),
    fc.double({ min: 0.5, max: 20, noNaN: true }), (alpha, foil, aspect) => {
      const up = coefficients(alpha, foil, aspect, [0, 0]), down = coefficients(-alpha, foil, aspect, [0, 0]);
      assert.ok(Math.abs(up[0] + down[0]) <= 1e-9 && Math.abs(up[1] - down[1]) <= 1e-9);
    }));
});

test('a control surface does more the more of the chord moves: none at none, all at all', async () => {
  assert.ok(Math.abs(flapEffectiveness(0)) <= 1e-12 && Math.abs(flapEffectiveness(1) - 1) <= 1e-12);
  await fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (x, y) => {
    const [lo, hi] = x <= y ? [x, y] : [y, x];
    assert.ok(flapEffectiveness(lo) <= flapEffectiveness(hi) + 1e-12);
  }));
});

test('one step of a spinning body with no moment keeps its spin energy, and flies straight with no force', async () => {
  const inertia = fc.tuple(fc.double({ min: 1e-4, max: 10, noNaN: true }), fc.double({ min: 1e-4, max: 10, noNaN: true }),
    fc.double({ min: 1e-4, max: 10, noNaN: true })).map((i): Vec3 => i);
  const rates = fc.tuple(fc.double({ min: -30, max: 30, noNaN: true }), fc.double({ min: -30, max: 30, noNaN: true }),
    fc.double({ min: -30, max: 30, noNaN: true })).map((w): Vec3 => w);
  const energy = (I: Vec3, w: Vec3) => (I[0] * w[0] ** 2 + I[1] * w[1] ** 2 + I[2] * w[2] ** 2) / 2;
  await fc.assert(fc.property(unit, vector, vector, rates, inertia, fc.double({ min: 0.01, max: 100, noNaN: true }), (q, x, v, w, I, mass) => {
    const s: AircraftState = { position: [...x], velocity: [...v], orientation: [...q], rates: [...w], onGround: false, crashed: false };
    integrate(s, { mass, inertia: I }, [0, 0, 0], [0, 0, 0], STEP);
    assert.ok(close(s.velocity, v, 0));
    assert.ok(close(s.position, [x[0] + v[0] * STEP, x[1] + v[1] * STEP, x[2] + v[2] * STEP], 1e-9 * (1 + Math.hypot(...x))));
    assert.ok(Math.abs(Math.hypot(...s.orientation) - 1) <= 1e-12);
    // Euler's equations conserve it; one explicit step drifts by the step's turn squared.
    const e0 = energy(I, w), e1 = energy(I, s.rates);
    const turn = STEP * Math.hypot(...w);
    assert.ok(Math.abs(e1 - e0) <= e0 * 4 * turn * turn * (Math.max(...I) / Math.min(...I)) + 1e-12, `${e0} to ${e1}`);
  }));
});

test('a body tumbling fast with no moment keeps its spin energy, each step that it turns faster than the limit', async () => {
  const inertia = fc.tuple(fc.double({ min: 0.2, max: 1, noNaN: true }), fc.double({ min: 0.2, max: 1, noNaN: true }), fc.double({ min: 0.2, max: 1, noNaN: true })).map((i): Vec3 => i);
  const rates = fc.tuple(fc.double({ min: -150, max: 150, noNaN: true }), fc.double({ min: -150, max: 150, noNaN: true }), fc.double({ min: -150, max: 150, noNaN: true }))
    .map((w): Vec3 => w).filter((w) => Math.hypot(...w) > 81);
  await fc.assert(fc.property(rates, inertia, (w, I) => {
    const s = flying([0, 0, 0], [0, 0, 0], { rates: [...w] }), energy = () => s.rates.reduce((sum, v, i) => sum + I[i] * v * v, 0);
    for (let i = 0; i < 240; i++) {
      // Slower about its light axes it can dip under the limit, where the step adds to it as it always did.
      const was = energy(), fast = Math.hypot(...s.rates) > 80.001;
      integrate(s, { mass: 1, inertia: I }, [0, 0, 0], [0, 0, 0], STEP);
      assert.ok(!fast || Math.abs(energy() / was - 1) < 1e-12, `step ${i}: its energy went to ${energy() / was} of what it was`);
    }
  }));
});

test('the simulation flies one fixed step per 1/240 s of frames, however the frames fall, and drops what is past its cap', async () => {
  const frame = fc.double({ min: 0, max: 0.6, noNaN: true });
  await fc.assert(fc.property(fc.array(frame, { maxLength: 60 }), (frames) => {
    const sim = new Simulation();
    let steps = 0, last = 0;
    const model = { state: flying([0, 10, 0]), reset() {}, restHeight: () => 0,
      step(_c: Controls, dt: number, _w: unknown, time?: number) { assert.equal(dt, STEP); assert.ok(time! > last); last = time!; steps++; } } as FlightModel;
    sim.add('a', model);
    const flown = frames.reduce((sum, f) => sum + Math.min(f, MAX_ADVANCE), 0);
    for (const f of frames) sim.advance(f, () => ({ roll: 0, pitch: 0, yaw: 0, throttle: 0 }));
    // Within one step of the time given: the sums of the frames and of the steps round differently.
    assert.ok(Math.abs(steps - flown / STEP) <= 1 + 1e-6, `${steps} steps for ${flown} s`);
    assert.ok(sim.ahead >= -1e-12 && sim.ahead < STEP + 1e-12);
    assert.ok(Math.abs(sim.time - steps * STEP) <= 1e-9);
  }));
});

const ratesIn = (type: RatesType) => {
  const f = RATE_FIELDS[type];
  const field = (r: RateField) => fc.integer({ min: 0, max: Math.round((r.max - r.min) / r.step) }).map((k) => +(r.min + k * r.step).toFixed(4));
  return fc.tuple(field(f.rcRate), field(f.rate), field(f.expo)).map(([rcRate, rate, expo]) => ({ rcRate, rate, expo }));
};
const anyRates = fc.constantFrom(...RATES_TYPES).chain((type) => fc.tuple(fc.constant(type), ratesIn(type)));
const stick = fc.double({ min: -1, max: 1, noNaN: true });

test('every rates type turns the other way for the other stick, more for more stick, within the limit', async () => {
  await fc.assert(fc.property(anyRates, stick, stick, ([type, r], x, y) => {
    assert.equal(rateAt(type, r, 0), 0);
    const rx = rateAt(type, r, x);
    assert.ok(Number.isFinite(rx) && Math.abs(rx) <= SETPOINT_LIMIT);
    assert.ok(Math.abs(rateAt(type, r, -x) + rx) <= 1e-9 * (1 + Math.abs(rx)));
    const [lo, hi] = x <= y ? [x, y] : [y, x];
    assert.ok(rateAt(type, r, lo) <= rateAt(type, r, hi) + 1e-9, `${type} ${JSON.stringify(r)}: ${lo} ${hi}`);
  }));
});

test('rates tidied are in range and on their steps, and tidy again to themselves', async () => {
  const loose = fc.record({ rcRate: fc.double({ min: -1e4, max: 1e4, noNaN: true }), rate: fc.double({ min: -1e4, max: 1e4, noNaN: true }),
    expo: fc.double({ min: -10, max: 10, noNaN: true }) });
  await fc.assert(fc.property(fc.constantFrom(...RATES_TYPES), loose, (type, r) => {
    const t = tidyAxis(type, r);
    for (const k of ['rcRate', 'rate', 'expo'] as const) {
      const f = RATE_FIELDS[type][k];
      assert.ok(t[k] >= f.min && t[k] <= f.max, `${type}.${k} ${t[k]}`);
      const steps = (t[k] - f.min) / f.step;
      assert.ok(Math.abs(steps - Math.round(steps)) <= 1e-6);
    }
    assert.deepEqual(tidyAxis(type, t), t);
    const saved = { type, roll: t, pitch: t, yaw: t };
    assert.deepEqual(normalizeRates(JSON.parse(JSON.stringify(saved))), saved);
  }));
});

test('rates converted to another type are that type\'s, tidy, and keep the full-stick rate close', async () => {
  // A conversion searches about 4000 candidates, so fewer inputs here.
  await fc.assert(fc.property(anyRates, fc.constantFrom(...RATES_TYPES), ([from, r], to) => {
    const c = convertAxis(from, r, to);
    assert.deepEqual(tidyAxis(to, c), c);
    const want = rateAt(from, r, 1), got = rateAt(to, c, 1);
    // Where a field had to stop at its end, the other type cannot fly it: the curve is a compromise.
    // So can a centre slower than anyone flies (under 50 °/s): Quick's top is then 100 times it, as Betaflight's.
    const f = RATE_FIELDS[to];
    if ((['rcRate', 'rate'] as const).some((k) => c[k] === f[k].min || c[k] === f[k].max) || centreAndMax(from, r).centre < 50) return;
    assert.ok(Math.abs(got - want) <= Math.max(20, 0.05 * Math.abs(want)), `${from} ${JSON.stringify(r)} to ${to} ${JSON.stringify(c)}: ${want} to ${got}`);
  }), { numRuns: 30 });
});

test('the mixer keeps every surface within its throw and the flaps 0..1, whatever the controls', async () => {
  const curve = fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 2, maxLength: 7 });
  const spec = fc.record({
    differential: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: undefined }),
    flaperon: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: undefined }),
    throttleCurve: fc.option(curve, { nil: undefined }),
    throttleToRoll: fc.option(fc.double({ min: -1, max: 1, noNaN: true }), { nil: undefined }),
    tail: fc.option(fc.constantFrom('normal' as const, 'vTail' as const), { nil: undefined }),
  });
  const controls = fc.record({ roll: stick, pitch: stick, yaw: stick, throttle: fc.double({ min: 0, max: 1, noNaN: true }),
    flaps: fc.double({ min: -2, max: 2, noNaN: true }) });
  await fc.assert(fc.property(spec, controls, (m, { flaps, ...c }) => {
    const out = mix({ ...c, aux: { flaps } } as Controls, m, surfaces());
    for (const k of ['aileronLeft', 'aileronRight', 'tailLeft', 'tailRight', 'rudder'] as const) assert.ok(Math.abs(out[k]) <= 1, `${k} ${out[k]}`);
    assert.ok(out.flap >= 0 && out.flap <= 1);
    // The throttle curve is straight lines between its points: never beyond them.
    const points = m.throttleCurve ?? [0, 1];
    assert.ok(out.throttle >= Math.min(...points) - 1e-12 && out.throttle <= Math.max(...points) + 1e-12);
    // Plain ailerons: as far up on one side as down on the other.
    if (!m.differential && !m.flaperon && !m.throttleToRoll) assert.ok(Math.abs(out.aileronLeft + out.aileronRight) <= 1e-12);
  }));
});

test('the steady wind is still on the ground, grows with height up to its top, and blows from where it says', async () => {
  const speed = fc.double({ min: 0, max: 30, noNaN: true }), height = fc.double({ min: -50, max: 1000, noNaN: true });
  await fc.assert(fc.property(speed, height, height, fc.double({ min: -10, max: 10, noNaN: true }), (v, h1, h2, from) => {
    const [lo, hi] = h1 <= h2 ? [h1, h2] : [h2, h1];
    assert.ok(windAt(v, lo) <= windAt(v, hi) + 1e-12);
    assert.equal(windAt(v, Math.min(lo, 0)), 0);
    assert.ok(Math.abs(windAt(v, WIND_HEIGHT) - v) <= 1e-12 * (1 + v));
    assert.equal(windAt(v, Math.max(hi, WIND_TOP)), windAt(v, WIND_TOP));
    // Over flat ground with no gusts: level, at the profile's speed, towards where it does not come from.
    const air = windyWorld(FLAT_WORLD, { speed: v, from }).air([0, hi, 0], 0);
    const w = air.wind;
    assert.ok(Math.abs(w[1]) <= 1e-12);
    assert.ok(Math.abs(Math.hypot(w[0], w[2]) - windAt(v, hi)) <= 1e-9 * (1 + v));
    if (windAt(v, hi) > 1e-6) assert.ok(w[0] * Math.sin(from) + w[2] * Math.cos(from) <= 0);
  }));
});

test('air thins with height and is never less than none', async () => {
  const altitude = fc.double({ min: -500, max: 1e5, noNaN: true });
  assert.equal(isaDensity(0), 1.225);
  await fc.assert(fc.property(altitude, altitude, (a, b) => {
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    assert.ok(isaDensity(hi) >= 0 && isaDensity(hi) <= isaDensity(lo));
  }));
});

// Missions: the checks that read a mission, and the runner that follows a flight through it.

const MISSION_FILES = new URL('../src/data/missions/', import.meta.url);
const shippedMissions = readdirSync(MISSION_FILES).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(new URL(f, MISSION_FILES), 'utf8')) as Record<string, unknown>);

test('parseMission takes a mission back as it gave it, and refuses anything else with a MissionError', async () => {
  // A shipped mission with a field, or a field of one objective's trigger, replaced by anything JSON can hold.
  const edited = fc.tuple(fc.constantFrom(...shippedMissions), fc.string({ maxLength: 12 }), fc.jsonValue()).map(([mission, key, value]) => {
    const copy = structuredClone(mission);
    const keys = Object.keys(copy);
    copy[keys.includes(key) ? key : keys[key.length % keys.length]] = value;
    return copy;
  });
  const trigger = fc.tuple(fc.constantFrom(...shippedMissions), fc.nat(), fc.string({ maxLength: 8 }), fc.jsonValue()).map(([mission, n, key, value]) => {
    const copy = structuredClone(mission) as { objectives: { trigger: Record<string, unknown> }[] };
    const t = copy.objectives[n % copy.objectives.length].trigger;
    const keys = Object.keys(t);
    t[keys.includes(key) ? key : keys[key.length % keys.length]] = value;
    return copy;
  });
  await fc.assert(fc.property(fc.oneof(edited, trigger, fc.jsonValue()), (json) => {
    let mission;
    try { mission = parseMission(json); } catch (e) {
      assert.ok(e instanceof MissionError, `not a MissionError: ${String(e)}`);
      return;
    }
    const saved = JSON.parse(JSON.stringify(mission)) as unknown;
    assert.deepEqual(JSON.parse(JSON.stringify(parseMission(saved))), saved);
  }));
});

const oneObjective = (trigger: MissionTrigger, extra: Record<string, unknown> = {}) => parseMission({
  version: 1, id: 'test', map: 'town', start: { position: [0, 0, 0], heading: 0 }, objectives: [{ id: 'only', trigger }], ...extra,
});
/** Frame lengths, s: anything from 240 Hz to a stutter at 10 Hz, flown over and over. */
const frames = fc.array(fc.double({ min: 1 / 240, max: 0.1, noNaN: true }), { minLength: 1, maxLength: 30 });
/** The times of frames flown over and over until `until`. */
function* clock(dts: readonly number[], until: number) {
  for (let i = 0, time = 0; time < until; i++) yield time += dts[i % dts.length];
}

test('a gate is crossed at the same moment however the move is cut into steps', async () => {
  const gate = fc.record({
    kind: fc.constantFrom('square' as const, 'arch' as const, 'checkpoint' as const),
    position: vector, heading: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
    pitch: fc.double({ min: -1.5, max: 1.5, noNaN: true }), width: fc.double({ min: 1, max: 40, noNaN: true }), height: fc.double({ min: 1, max: 40, noNaN: true }),
  });
  await fc.assert(fc.property(gate, fc.double({ min: -0.45, max: 0.45, noNaN: true }), fc.double({ min: 0.05, max: 0.95, noNaN: true }),
    fc.double({ min: 1, max: 100, noNaN: true }), fc.double({ min: 0.01, max: 0.99, noNaN: true }), (g, side, up, reach, cut) => {
      // A straight line through a point inside the opening, from `reach` m before it to as far after.
      const { right, up: u, normal } = gateAxes(g);
      const at: Vec3 = [0, 1, 2].map((i) => g.position[i] + right[i] * side * g.width + u[i] * up * g.height) as Vec3;
      const from: Vec3 = [0, 1, 2].map((i) => at[i] - normal[i] * reach) as Vec3, to: Vec3 = [0, 1, 2].map((i) => at[i] + normal[i] * reach) as Vec3;
      const whole = gateCrossing(from, to, g);
      assert.equal(whole?.result, 'passed');
      assert.ok(Math.abs(whole.t - 0.5) <= 1e-6);
      // Cut anywhere, one piece crosses, at the same point along the line.
      const mid: Vec3 = [0, 1, 2].map((i) => from[i] + (to[i] - from[i]) * cut) as Vec3;
      const first = gateCrossing(from, mid, g), second = gateCrossing(mid, to, g);
      assert.ok((first === null) !== (second === null), `${JSON.stringify(first)} ${JSON.stringify(second)}`);
      const t = first ? first.t * cut : cut + second!.t * (1 - cut);
      assert.ok(Math.abs(t - 0.5) <= 1e-6);
      // And the other way it is not passed, unless either way counts.
      assert.equal(gateCrossing(to, from, g), null);
      assert.equal(gateCrossing(to, from, g, { directional: false })?.result, 'passed');
    }));
});

test('a mission\'s gate is timed inside the frame, so its time does not hang on the frame rate', async () => {
  await fc.assert(fc.property(frames, fc.double({ min: 5, max: 80, noNaN: true }), fc.double({ min: 20, max: 200, noNaN: true }), (dts, speed, distance) => {
    const runner = new MissionRunner(oneObjective({ kind: 'gate', gate: { kind: 'square', position: [0, 0, distance], heading: 0, width: 10, height: 10 } }));
    const done: number[] = [];
    runner.on((e) => { if (e.type === 'objective') done.push(e.time); });
    runner.update(0, flying([0, 5, 0], [0, 0, speed]));
    for (const time of clock(dts, distance / speed + 1)) runner.update(time, flying([0, 5, speed * time], [0, 0, speed]));
    assert.equal(done.length, 1);
    assert.ok(Math.abs(done[0] - distance / speed) <= 1e-9 * (1 + distance), `${done[0]} for ${distance / speed}`);
  }));
});

test('a loop or roll at a steady rate is done within a frame of the same moment at any frame rate', async () => {
  await fc.assert(fc.property(frames, fc.constantFrom('loop' as const, 'roll' as const), fc.double({ min: 0.5, max: 6, noNaN: true }),
    fc.boolean(), (dts, manoeuvre, rate, other) => {
      const runner = new MissionRunner(oneObjective({ kind: 'manoeuvre', manoeuvre }));
      let done: number | undefined;
      runner.on((e) => { if (e.type === 'objective') done = e.time; });
      const w: Vec3 = manoeuvre === 'loop' ? [other ? -rate : rate, 0, 0] : [0, 0, other ? -rate : rate];
      const s = flying([0, 100, 0], [0, 0, 20], { rates: w });
      // A loop must also have pointed the nose up: flown either way, a whole loop does.
      const due = FULL_TURN[manoeuvre] / rate;
      let before = 0;
      runner.update(0, s);
      for (const time of clock(dts, due + 1)) {
        turnBy(s.orientation, w, time - before);
        runner.update(time, s);
        if (done === undefined) before = time;
      }
      assert.ok(done !== undefined, `not done at ${rate} rad/s (due ${due})`);
      // At the first frame on or after the moment it has turned enough.
      assert.ok(done >= due - 1e-9 && before < due + 1e-9, `${done} for ${due}, frame before ${before}`);
    }));
});

test('a held zone is done at the first frame that has held it long enough, never before', async () => {
  await fc.assert(fc.property(frames, fc.double({ min: 0, max: 8, noNaN: true }), fc.nat({ max: 50 }), (dts, hold, enterAt) => {
    const runner = new MissionRunner(oneObjective({ kind: 'zone', zone: { center: [0, 0, 0], radius: 5 }, hold }));
    let done: number | undefined;
    runner.on((e) => { if (e.type === 'objective') done = e.time; });
    let i = 0, entered: number | undefined;
    for (const time of clock(dts, 30)) {
      const inside = i++ >= enterAt;
      if (inside) entered ??= time;
      runner.update(time, flying(inside ? [1, 3, 1] : [50, 3, 0]));
      if (done === undefined && entered !== undefined) assert.ok(time - entered < hold, `not done at ${time}, in since ${entered}`);
    }
    assert.ok(done !== undefined && entered !== undefined && done - entered >= hold);
  }));
});

const eventKinds = ['takeoff', 'landing', 'crash'] as const;
const step = fc.record({
  dt: fc.double({ min: 0, max: 2, noNaN: true }),
  position: fc.tuple(fc.double({ min: -400, max: 400, noNaN: true }), fc.double({ min: 0, max: 80, noNaN: true }), fc.double({ min: -400, max: 400, noNaN: true })),
  velocity: fc.tuple(fc.double({ min: -30, max: 30, noNaN: true }), fc.double({ min: -15, max: 15, noNaN: true }), fc.double({ min: -30, max: 30, noNaN: true })),
  orientation: unit, rates: fc.tuple(fc.double({ min: -6, max: 6, noNaN: true }), fc.double({ min: -6, max: 6, noNaN: true }), fc.double({ min: -6, max: 6, noNaN: true })),
  onGround: fc.boolean(), crashed: fc.boolean(), event: fc.option(fc.constantFrom(...eventKinds), { freq: 3 }),
  /** When in the frame the event came: the simulation runs several steps per frame, and tells as it goes. */
  eventAt: fc.double({ min: 0, max: 1, noNaN: true }),
});

test('whatever is flown, a mission\'s objectives come in order, once each, and it ends at most once and then stays ended', async () => {
  const missions = [...MISSIONS, ...MISSIONS.flatMap((m) => Object.values(m.variants ?? {}).map((v) => ({ ...m, ...v })))];
  await fc.assert(fc.property(fc.constantFrom(...missions), fc.double({ min: 0, max: 1000, noNaN: true }), fc.array(step, { maxLength: 120 }), (mission, start, steps) => {
    const runner = new MissionRunner(mission, start);
    const events: MissionEvent[] = [];
    runner.on((e) => events.push(e));
    let time = start;
    for (const s of steps) {
      time += s.dt;
      const state: AircraftState = { ...s, position: [...s.position], velocity: [...s.velocity], orientation: [...s.orientation], rates: [...s.rates] };
      if (s.event) runner.handle({ type: s.event, id: 'pilot', time: time - s.eventAt * s.dt }, state);
      runner.update(time, state);
      const snap = runner.snapshot();
      assert.ok(snap.index >= 0 && snap.index <= snap.count);
      assert.ok(snap.time >= 0 && (mission.timeLimit === undefined || snap.time <= mission.timeLimit + (snap.phase === 'flying' ? Infinity : 1e-9)));
      if (snap.timeLeft !== null) assert.ok(snap.timeLeft >= 0);
      assert.equal(snap.next, snap.phase === 'flying' ? mission.objectives[snap.index] : null);
    }
    const objectives = events.filter((e) => e.type === 'objective');
    objectives.forEach((e, i) => { assert.equal(e.index, i); assert.equal(e.objective, mission.objectives[i].id); });
    const ends = events.filter((e) => e.type === 'complete' || e.type === 'failed');
    assert.ok(ends.length <= 1);
    if (ends.length) assert.equal(events.at(-1), ends[0]);
    assert.equal(ends[0]?.type === 'complete', objectives.length === mission.objectives.length);
    assert.equal(runner.phase, ends[0]?.type ?? 'flying');
    assert.ok(events.filter((e) => e.type === 'engineFailure').length <= 1);
    if (ends[0]?.reason === 'timeUp') assert.equal(ends[0].time, start + mission.timeLimit!);
    // Every objective is done in time, unless it was rolling out from a landing.
    for (let i = 1; i < events.length; i++) assert.ok(events[i].time >= events[i - 1].time - 1e-9, `events out of order: ${JSON.stringify(events)}`);
  }));
});

const pathPoint = fc.tuple(fc.double({ min: -500, max: 500, noNaN: true }), fc.double({ min: 0, max: 200, noNaN: true }),
  fc.double({ min: -500, max: 500, noNaN: true })).map((p): Vec3 => p);

test('a pursuit target stays within its points\' box, moves smoothly, and goes round again on a loop', async () => {
  await fc.assert(fc.property(fc.array(pathPoint, { minLength: 2, maxLength: 8 }), fc.boolean(), fc.double({ min: 5, max: 80, noNaN: true }),
    fc.double({ min: -3, max: 3, noNaN: true }), (points, loop, speed, along) => {
      const path = new FlightPath(points, speed, loop);
      assert.ok(Number.isFinite(path.length) && path.length >= 0);
      const d = along * path.length;
      const pose = path.pose(d);
      for (let a = 0; a < 3; a++) {
        const values = points.map((p) => p[a]);
        assert.ok(pose.position[a] >= Math.min(...values) - 1e-6 && pose.position[a] <= Math.max(...values) + 1e-6);
      }
      assert.ok(Number.isFinite(pose.heading) && Number.isFinite(pose.climb) && Math.abs(pose.bank) <= Math.PI / 2);
      // A metre on, it is no more than a metre away.
      const on = path.pose(d + 1).position;
      if (loop || (d >= 0 && d + 1 <= path.length)) assert.ok(Math.hypot(on[0] - pose.position[0], on[1] - pose.position[1], on[2] - pose.position[2]) <= 1 + 1e-6);
      if (loop && path.length > 0) assert.ok(close(path.pose(d + path.length).position, pose.position, 1e-6 * (1 + path.length)));
    }), { numRuns: 50 });
});


// The ground's heights skip Math.hypot where a bump or a flattened place is out of reach along x or
// z (it boxes its answer: pnpm alloc). These check the shortcut against the plain formula, to
// the last digit, near and far.
const near = fc.double({ min: -400, max: 400, noNaN: true });

test('the bumps raise the ground as the plain formula does, to the last digit', async () => {
  const bumpsOnly = { ...TOWN_AIRFIELD, hills: { from: Infinity, ramp: 1, height: 0 } };
  const plain = (x: number, z: number) => {
    let h = 0;
    for (const b of TOWN_AIRFIELD.bumps!) {
      const d = Math.hypot(x - b.x, z - b.z);
      if (d < b.radius) h += b.height * (1 + Math.cos(Math.PI * d / b.radius)) / 2;
    }
    return h;
  };
  const mound = fc.constantFrom(...TOWN_AIRFIELD.bumps!).chain((b) => fc.tuple(
    fc.double({ min: b.x - 1.2 * b.radius, max: b.x + 1.2 * b.radius, noNaN: true }),
    fc.double({ min: b.z - 1.2 * b.radius, max: b.z + 1.2 * b.radius, noNaN: true }),
  ));
  await fc.assert(fc.property(fc.oneof(mound, fc.tuple(near, near)), ([x, z]) => {
    assert.ok(Object.is(heightAt(bumpsOnly, x, z), plain(x, z)), `${x}, ${z}`);
  }));
});

test('flattened places level the ground as the plain formula does, to the last digit', async () => {
  const plain = (pois: readonly Poi[], x: number, z: number, height: number) => {
    let h = height;
    for (const p of pois) {
      if (p.flatten === undefined) continue;
      const blend = p.blend ?? 300;
      const t = Math.min(1, Math.max(0, (Math.hypot(x - p.x, z - p.z) - p.radius) / blend));
      const keep = t * t * (3 - 2 * t);
      h = p.flatten + (h - p.flatten) * keep;
    }
    return h;
  };
  const poi = fc.record({
    name: fc.constant('p'), x: near, z: near,
    radius: fc.oneof(fc.double({ min: 0, max: 800, noNaN: true }), fc.double({ min: -50, max: 50, noNaN: true })),
    flatten: fc.option(fc.double({ min: -100, max: 100, noNaN: true }), { nil: undefined }),
    blend: fc.option(fc.oneof(fc.double({ min: 0, max: 600, noNaN: true }), fc.constant(0), fc.double({ min: -10, max: 0, noNaN: true })), { nil: undefined }),
  });
  const far = fc.double({ min: -1e5, max: 1e5, noNaN: true });
  await fc.assert(fc.property(fc.array(poi, { maxLength: 4 }), fc.oneof(near, far), fc.oneof(near, far), fc.double({ min: -200, max: 200, noNaN: true }), (pois, x, z, h) => {
    assert.ok(Object.is(applyPoiFlatten(pois, x, z, h), plain(pois, x, z, h)), `${x}, ${z}`);
  }));
});

test('cells keep each value at its own column and row, negative and far ones too', async () => {
  const at = fc.oneof(fc.integer({ min: -3, max: 3 }), fc.integer({ min: -1e6, max: 1e6 }));
  const op = fc.tuple(fc.constantFrom('set', 'delete'), at, at, fc.integer());
  await fc.assert(fc.property(fc.array(op, { maxLength: 60 }), (ops) => {
    const cells = new Cells<number>(), model = new Map<string, number>();
    for (const [what, ix, iz, v] of ops) {
      if (what === 'set') { cells.set(ix, iz, v); model.set(`${ix},${iz}`, v); } else { cells.delete(ix, iz); model.delete(`${ix},${iz}`); }
    }
    for (const [, ix, iz] of ops) assert.equal(cells.get(ix, iz), model.get(`${ix},${iz}`));
    assert.equal(cells.get(0, 65536), model.get('0,65536')); // one number for both mixed these with 1, 0
  }));
});
