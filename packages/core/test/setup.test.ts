import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, findAircraft, RACER, WHOOP } from '../src/aircraft.ts';
import { ComponentAirplane } from '../src/airplane.ts';
import { FULL_THROWS } from '../src/input.ts';
import { LEVEL_RATES, type Quadcopter } from '../src/quadcopter.ts';
import { DEFAULT_RATES } from '../src/rates.ts';
import { applySetup, cameraFov, cameraTilt, levelRatesOf, normalizeSetups, ratesOf, withSetup } from '../src/setup.ts';

const whoop = findAircraft('whoop')!.flight!.look;
const cadet = findAircraft('cadet')!.flight!.look;

test("a drone's FPV camera and an airplane's onboard one: their own angle until set, then the player's", () => {
  assert.equal(cameraTilt(whoop), 20);
  assert.equal(cameraTilt(whoop, { cameraTilt: 12 }), 12);
  assert.ok(Math.abs(withSetup(whoop, { cameraTilt: 12 }).cockpit.fpv!.tilt - 12 * Math.PI / 180) < 1e-9);
  assert.equal(withSetup(whoop, {}), whoop);
  assert.equal(cameraFov(whoop), 92);
  const lens = withSetup(whoop, { cameraFov: 110 }).cockpit.fpv!;
  assert.ok(Math.abs(lens.fov - 110 * Math.PI / 180) < 1e-9);
  assert.equal(lens.tilt, whoop.cockpit.fpv!.tilt); // the angle stays the aircraft's own
  assert.equal(cameraFov(cadet), undefined);
  // An RC airplane's onboard camera: its angle alone, down too. A full-size one has none.
  assert.equal(cameraTilt(cadet), -7);
  assert.ok(Math.abs(withSetup(cadet, { cameraTilt: 15 }).onboard.pitchDown + 15 * Math.PI / 180) < 1e-9);
  assert.equal(withSetup(cadet, { cameraTilt: 15 }).onboard.eye, cadet.onboard.eye);
  assert.equal(cameraTilt(findAircraft('tourer')!.flight!.look), undefined);
});

test("rates: a quad's own until set, an airplane's full throw; applied to a model in flight", () => {
  const slow = { ...DEFAULT_RATES, roll: { rcRate: 50, rate: 400, expo: 0.2 } };
  assert.deepEqual(ratesOf(findAircraft('whoop')!.flight!), { model: 'quad', rates: WHOOP.rates });
  assert.deepEqual(ratesOf(findAircraft('racer')!.flight!), { model: 'quad', rates: RACER.rates ?? DEFAULT_RATES });
  assert.deepEqual(ratesOf(findAircraft('whoop')!.flight!, { quadRates: slow }).rates, slow);
  assert.deepEqual(ratesOf(findAircraft('cadet')!.flight!), { model: 'airplane', rates: FULL_THROWS });

  const quad = createFlightModel(findAircraft('whoop')!.flight!) as Quadcopter;
  applySetup(quad, { quadRates: slow });
  assert.equal(quad.rates, slow);
  applySetup(quad, {});
  assert.equal(quad.rates, WHOOP.rates);
  const plane = createFlightModel(findAircraft('cadet')!.flight!) as ComponentAirplane;
  const low = { ...FULL_THROWS, pitch: { rate: 0.7, expo: 0.3 } };
  applySetup(plane, { stickRates: low });
  assert.equal(plane.stickRates, low);
  assert.equal(plane.autoBrake, undefined);
  applySetup(plane, { autoBrake: true });
  assert.equal(plane.autoBrake, true);
  applySetup(plane, {});
  assert.equal(plane.autoBrake, undefined);
});

test('stored setups: kept when valid, clamped to the range, dropped otherwise', () => {
  assert.deepEqual(normalizeSetups({ w: { cameraFov: 200 }, n: { cameraFov: 10 }, x: { cameraFov: 'wide' } }), {
    w: { cameraFov: 120 }, n: { cameraFov: 60 },
  });
  assert.deepEqual(normalizeSetups({ whoop: { cameraTilt: 15 }, a: { cameraTilt: 99 }, down: { cameraTilt: -90 }, b: { cameraTilt: 'x' }, c: null }), {
    whoop: { cameraTilt: 15 }, a: { cameraTilt: 60 }, down: { cameraTilt: -40 },
  });
  assert.deepEqual(normalizeSetups(undefined), {});
  assert.deepEqual(normalizeSetups([1]), {});
  const rate = { rcRate: 70, rate: 9000, expo: 2 }, actual = { roll: rate, pitch: rate, yaw: rate };
  assert.deepEqual(normalizeSetups({ q: { quadRates: { type: 'actual', ...actual } } }).q.quadRates!.roll, { rcRate: 70, rate: 2000, expo: 1 }); // kept in range
  for (const type of [undefined, 'other']) assert.deepEqual(normalizeSetups({ q: { cameraTilt: 10, quadRates: { type, ...actual } } }), { q: { cameraTilt: 10 } }); // numbers of no known type say nothing
  const bf = { rcRate: 0.8, rate: 0.65, expo: 0.4 };
  assert.deepEqual(normalizeSetups({ q: { quadRates: { type: 'betaflight', roll: bf, pitch: bf, yaw: bf } } }).q.quadRates,
    { type: 'betaflight', roll: bf, pitch: bf, yaw: bf });
  // An axis missing: the rates are dropped, the rest of the setup kept.
  assert.deepEqual(normalizeSetups({ q: { cameraTilt: 10, quadRates: { type: 'actual', roll: rate } } }), { q: { cameraTilt: 10 } });
  const stick = { rate: 0, expo: 0.4 };
  assert.deepEqual(normalizeSetups({ p: { stickRates: { roll: stick, pitch: stick, yaw: stick } } }).p.stickRates!.yaw,
    { rate: 0.1, expo: 0.4 });
  assert.deepEqual(normalizeSetups({ p: { autoBrake: false }, q: { autoBrake: 'yes' } }), { p: { autoBrake: false } });
});

test("a quad's easy and trainer rates: as built until set, saved per level, kept in Actual's range", () => {
  assert.deepEqual(levelRatesOf(), LEVEL_RATES);
  const slow = { rcRate: 40, rate: 100, expo: 0 };
  assert.deepEqual(levelRatesOf({ levelRates: { easy: slow } }), { easy: slow, trainer: LEVEL_RATES.trainer });
  const quad = createFlightModel(findAircraft('whoop')!.flight!) as Quadcopter;
  applySetup(quad, { levelRates: { easy: slow } });
  assert.deepEqual(quad.levelRates, { easy: slow });
  applySetup(quad, {});
  assert.deepEqual(quad.levelRates, {});
  // Rounded to Actual's steps and range; a level missing a number is dropped, the other kept.
  const saved = normalizeSetups({ q: { levelRates: { easy: { rcRate: 64, rate: 5000, expo: -1 }, trainer: { rcRate: 70 } } } });
  assert.deepEqual(saved, { q: { levelRates: { easy: { rcRate: 60, rate: 2000, expo: 0 } } } });
  assert.deepEqual(normalizeSetups({ q: { levelRates: 'fast' } }), {});
});
