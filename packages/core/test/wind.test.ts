import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHOOP } from '../src/aircraft.ts';
import { NEUTRAL } from '../src/input.ts';
import type { Vec3 } from '../src/math.ts';
import { Quadcopter } from '../src/quadcopter.ts';
import { Simulation } from '../src/simulation.ts';
import { defaultProfile, migrateProfile } from '../src/profile.ts';
import { FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { SLOPE_DEPTH, WIND_PRESETS, windAt, windFor, windIn, windyWorld, type Wind } from '../src/wind.ts';
import { FLAT_WORLD, type World } from '../src/world.ts';

const near = (a: number, b: number, tol: number, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);
const airAt = (w: World, p: Vec3, t = 0): Vec3 => [...w.air(p, t).wind] as Vec3;
/** A ridge running east-west: ground rising northwards (+z) at 30%, from z = -100 to 100. */
const ridge: World = { ...FLAT_WORLD, heightAt: (_x, z) => 0.3 * Math.max(-100, Math.min(100, z)) + 30 };

// Steady wind.

test('steady wind: the set speed 10 m up, blowing away from where it comes from', () => {
  const north = windyWorld(FLAT_WORLD, { speed: 5, from: 0 });
  const [x, y, z] = airAt(north, [0, 10, 0]);
  near(x, 0, 1e-9, 'x'); near(y, 0, 1e-9, 'y'); near(z, -5, 1e-9, 'z'); // from the north: towards -z
  const west = airAt(windyWorld(FLAT_WORLD, { speed: 5, from: -Math.PI / 2 }), [0, 10, 0]);
  near(west[0], 5, 1e-9, 'from the west: towards +x'); near(west[2], 0, 1e-9);
});

test('steady wind: still on the ground, growing with height by the 1/7 power law, the same everywhere and always', () => {
  assert.equal(windAt(5, 0), 0);
  assert.equal(windAt(5, -2), 0);
  near(windAt(5, 1), 5 * 0.1 ** (1 / 7), 1e-9);
  assert.ok(windAt(5, 2) < windAt(5, 10) && windAt(5, 10) < windAt(5, 100));
  assert.equal(windAt(5, 300), windAt(5, 1000), 'capped high up');
  const w = windyWorld(FLAT_WORLD, { speed: 8, from: 1 });
  assert.deepEqual(airAt(w, [0, 20, 0], 0), airAt(w, [500, 20, -300], 60));
});

test('windyWorld keeps the ground, the density and any air under it', () => {
  const base: World = { ...FLAT_WORLD, air: () => ({ density: 1.1, wind: [1, 0, 0] }) };
  const w = windyWorld(base, { speed: 0, from: 0 });
  assert.equal(w.air([0, 10, 0], 0).density, 1.1);
  assert.deepEqual(airAt(w, [0, 10, 0]), [1, 0, 0]);
  assert.equal(w.heightAt(3, 4), 0);
});

test('steady wind carries a hovering whoop downwind, at about the wind speed', () => {
  const sim = new Simulation(windyWorld(FLAT_WORLD, { speed: 3, from: Math.PI / 2 })); // from the east
  const q = new Quadcopter(WHOOP);
  q.assist = 'trainer';
  Object.assign(q.state, { position: [0, 10, 0], onGround: false });
  sim.add('q', q);
  sim.advance(0.4, () => ({ ...NEUTRAL, throttle: q.hoverOutput }));
  for (let i = 0; i < 50; i++) sim.advance(0.1, () => ({ ...NEUTRAL, throttle: q.hoverOutput }));
  const [vx, , vz] = q.state.velocity;
  assert.ok(q.state.position[0] < -5, `drifted west: x ${q.state.position[0]}`);
  assert.ok(vx < -2, `moving west at near the wind's 3 m/s: ${vx}`);
  near(vz, 0, 0.3, 'no drift north or south');
});

// Gusts.

const gusty: Wind = { speed: 6, from: 0, gust: 2, seed: 7 };

test('gusts: change with time, average out to the steady wind, rms near the set strength', () => {
  const w = windyWorld(FLAT_WORLD, gusty);
  const steady = windAt(6, 10);
  let sum = 0, sq = 0, side = 0, up = 0, n = 0, min = Infinity, max = -Infinity;
  for (let t = 0; t < 3000; t += 0.25, n++) {
    const [x, y, z] = airAt(w, [0, 10, 0], t);
    const along = -z;
    sum += along; sq += (along - steady) ** 2; side += x; up += y;
    min = Math.min(min, along); max = Math.max(max, along);
  }
  near(sum / n, steady, 0.1, 'mean along');
  near(Math.sqrt(sq / n), 2, 0.2, 'rms along');
  near(side / n, 0, 0.1, 'mean across'); near(up / n, 0, 0.1, 'mean up');
  assert.ok(max - min > 4, `it gusts: ${min} to ${max}`);
  assert.ok(max - steady < 2 * 2.4, 'bounded: never more than the waves add up to');
});

test('gusts: small seeds next to each other give unrelated gusts', () => {
  const along = [1, 2, 3, 4, 5].map((seed) => {
    const w = windyWorld(FLAT_WORLD, { ...gusty, seed });
    return Array.from({ length: 3000 }, (_, t) => w.air([0, 10, 0], t * 0.1).wind[2] + gusty.speed);
  });
  for (let a = 0; a < along.length; a++) {
    for (let b = a + 1; b < along.length; b++) {
      const rms = Math.sqrt(along[a].reduce((sum, v, i) => sum + (v - along[b][i]) ** 2, 0) / 3000);
      assert.ok(rms > 1, `seeds ${a + 1} and ${b + 1} differ by only ${rms} m/s`);
    }
  }
});

test('gusts: smooth at the 240 Hz step, the same for the same seed, different for another', () => {
  const a = windyWorld(FLAT_WORLD, gusty), b = windyWorld(FLAT_WORLD, gusty);
  const c = windyWorld(FLAT_WORLD, { ...gusty, seed: 8 });
  assert.deepEqual(airAt(a, [0, 10, 0], 12.5), airAt(b, [0, 10, 0], 12.5));
  assert.notDeepEqual(airAt(a, [0, 10, 0], 12.5), airAt(c, [0, 10, 0], 12.5));
  for (let t = 0; t < 30; t += 1 / 240) {
    const now = airAt(a, [0, 10, 0], t), next = airAt(a, [0, 10, 0], t + 1 / 240);
    assert.ok(Math.hypot(next[0] - now[0], next[1] - now[1], next[2] - now[2]) < 0.02, `jump at ${t}`);
  }
});

test('gusts are carried by the wind: what passes a point passes the point downwind of it later', () => {
  const w = windyWorld(FLAT_WORLD, gusty); // from the north, at 6 m/s: towards -z
  const up = airAt(w, [0, 10, 0], 5), down = airAt(w, [0, 10, -60], 15);
  for (let i = 0; i < 3; i++) near(down[i], up[i], 1e-9, `axis ${i}`);
});

test('gusts: none on the ground and none without a wind; the simulation clock drives them', () => {
  const w = windyWorld(FLAT_WORLD, gusty);
  assert.deepEqual(airAt(w, [0, 0, 0], 3), [0, 0, 0]);
  assert.deepEqual(airAt(windyWorld(FLAT_WORLD, { speed: 0, from: 0, gust: 2 }), [0, 10, 0], 3), [0, 0, 0]);
  const seen: number[] = [];
  const spy: World = { ...w, air: (p, t) => { seen.push(t); return w.air(p, t); } };
  const sim = new Simulation(spy);
  sim.add('q', new Quadcopter(WHOOP));
  sim.advance(0.1, () => NEUTRAL);
  assert.ok(seen.length > 0 && seen.at(-1)! > 0.09, `last time ${seen.at(-1)}`);
});

// Slope lift.

test('slope lift: air blown up a slope rises, down it sinks, over flat ground neither', () => {
  const fromNorth = windyWorld(ridge, { speed: 8, from: 0 }); // blowing south, down the slope
  const fromSouth = windyWorld(ridge, { speed: 8, from: Math.PI }); // blowing north, up the slope
  const p: Vec3 = [0, 30 + 20, 0]; // 20 m over the middle of the slope
  const rising = airAt(fromSouth, p)[1], sinking = airAt(fromNorth, p)[1];
  const expected = windAt(8, 20) * 0.3 * Math.exp(-20 / SLOPE_DEPTH);
  near(rising, expected, 1e-6, 'up the slope');
  near(sinking, -expected, 1e-6, 'down the slope');
  assert.equal(airAt(fromSouth, [0, 60 + 20, 400])[1], 0, 'flat top');
  assert.equal(airAt(windyWorld(ridge, { speed: 8, from: Math.PI / 2 }), p)[1], 0, 'along the ridge');
});

test('slope lift fades with height, and can be turned off', () => {
  const w = windyWorld(ridge, { speed: 8, from: Math.PI });
  const low = airAt(w, [0, 40, 0])[1], high = airAt(w, [0, 230, 0])[1];
  assert.ok(low > 0 && high > 0 && high < low / 5, `${low} then ${high}`);
  assert.equal(airAt(windyWorld(ridge, { speed: 8, from: Math.PI, slope: 0 }), [0, 40, 0])[1], 0);
});

test('slope lift: a wall counts no steeper than a 45° hill', () => {
  const wall: World = { ...FLAT_WORLD, heightAt: (_x, z) => (z > 0 ? 50 : 0) };
  const w = windyWorld(wall, { speed: 8, from: Math.PI });
  const up = airAt(w, [0, 10, -1])[1];
  assert.ok(up > 0 && up <= windAt(8, 10) * 1 + 1e-9, `${up}`);
});

// The setting.

test('wind setting: off is still air; light and gusty blow from where the start faces, gusty harder', () => {
  assert.equal(windFor('off', 0), undefined);
  const light = windFor('light', Math.PI / 2)!, gusty = windFor('gusty', Math.PI / 2)!;
  assert.equal(light.from, Math.PI / 2);
  assert.ok(gusty.speed > light.speed && (gusty.gust ?? 0) > (light.gust ?? 0));
  // From the east (+x): blowing towards -x, into the face of an aircraft started facing east.
  const w = airAt(windyWorld(FLAT_WORLD, { ...light, gust: 0 }), [0, 10, 0]);
  near(w[0], -WIND_PRESETS.light.speed, 1e-9, 'x');
  near(w[2], 0, 1e-9, 'z');
});

test('wind setting: only in free flight; lessons, races and missions keep still air', () => {
  assert.equal(windIn('gusty', 'freeflight'), 'gusty');
  for (const mode of ['training', 'race', 'mission'] as const) assert.equal(windIn('gusty', mode), 'off');
});

test('wind setting: off by default in the profile; a stored one is kept, a bad one is off', () => {
  assert.equal(defaultProfile().wind, 'off');
  assert.equal(migrateProfile({ ...defaultProfile(), wind: 'gusty' }).wind, 'gusty');
  assert.equal(migrateProfile({ ...defaultProfile(), wind: 'hurricane' }).wind, 'off');
});

test('FlightSession.wind: the session\'s world blows as set, keeps its ground, and stays across a new map', () => {
  const model = new Quadcopter(WHOOP);
  const session = new FlightSession(TOWN_AIRFIELD, model);
  const [x, , z] = TOWN_AIRFIELD.start, ground = session.sim.world.heightAt(x, z);
  const p: Vec3 = [x, ground + 10, z];
  assert.deepEqual(airAt(session.sim.world, p), [0, 0, 0]);
  session.wind = 'light';
  const blowing = airAt(session.sim.world, p);
  assert.ok(Math.hypot(blowing[0], blowing[2]) > 1, `wind ${blowing}`);
  assert.equal(session.sim.world.heightAt(x, z), ground);
  session.setTrees([]);
  session.setMap(TOWN_AIRFIELD);
  assert.ok(Math.hypot(...airAt(session.sim.world, p)) > 1, 'still blowing');
  session.wind = 'off';
  assert.deepEqual(airAt(session.sim.world, p), [0, 0, 0]);
});
