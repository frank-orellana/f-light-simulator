import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, findAircraft, RACER, WHOOP } from '../src/aircraft.ts';
import { ComponentAirplane } from '../src/airplane.ts';
import { FULL_THROWS } from '../src/input.ts';
import type { Quadcopter } from '../src/quadcopter.ts';
import { DEFAULT_RATES } from '../src/rates.ts';
import { applySetup, cameraFov, cameraTilt, normalizeSetups, ratesOf, withSetup } from '../src/setup.ts';

const whoop = findAircraft('whoop')!.flight!.look;
const cadet = findAircraft('cadet')!.flight!.look;

test("a drone's FPV camera angle: its own until set, then the player's", () => {
  assert.equal(cameraTilt(whoop), 20);
  assert.equal(cameraTilt(whoop, { cameraTilt: 12 }), 12);
  assert.ok(Math.abs(withSetup(whoop, { cameraTilt: 12 }).cockpit.fpv!.tilt - 12 * Math.PI / 180) < 1e-9);
  assert.equal(withSetup(whoop, {}), whoop);
  // Airplanes have no FPV camera: nothing to set.
  assert.equal(cameraFov(whoop), 92);
  const lens = withSetup(whoop, { cameraFov: 110 }).cockpit.fpv!;
  assert.ok(Math.abs(lens.fov - 110 * Math.PI / 180) < 1e-9);
  assert.equal(lens.tilt, whoop.cockpit.fpv!.tilt); // the angle stays the aircraft's own
  assert.equal(cameraFov(cadet), undefined);
  assert.equal(cameraTilt(cadet), undefined);
  assert.equal(withSetup(cadet, { cameraTilt: 30 }), cadet);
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
  assert.deepEqual(normalizeSetups({ whoop: { cameraTilt: 15 }, a: { cameraTilt: 99 }, b: { cameraTilt: 'x' }, c: null }), {
    whoop: { cameraTilt: 15 }, a: { cameraTilt: 60 },
  });
  assert.deepEqual(normalizeSetups(undefined), {});
  assert.deepEqual(normalizeSetups([1]), {});
  // Saved before rate types came: read as Actual, kept in range.
  const rate = { centre: 70, max: 9000, expo: 2 };
  const old = normalizeSetups({ q: { quadRates: { roll: rate, pitch: rate, yaw: rate } } }).q.quadRates!;
  assert.equal(old.type, 'actual');
  assert.deepEqual(old.roll, { rcRate: 70, rate: 2000, expo: 1 });
  const bf = { rcRate: 0.8, rate: 0.65, expo: 0.4 };
  assert.deepEqual(normalizeSetups({ q: { quadRates: { type: 'betaflight', roll: bf, pitch: bf, yaw: bf } } }).q.quadRates,
    { type: 'betaflight', roll: bf, pitch: bf, yaw: bf });
  // An axis missing: the rates are dropped, the rest of the setup kept.
  assert.deepEqual(normalizeSetups({ q: { cameraTilt: 10, quadRates: { roll: rate } } }), { q: { cameraTilt: 10 } });
  const stick = { rate: 0, expo: 0.4 };
  assert.deepEqual(normalizeSetups({ p: { stickRates: { roll: stick, pitch: stick, yaw: stick } } }).p.stickRates!.yaw,
    { rate: 0.1, expo: 0.4 });
  assert.deepEqual(normalizeSetups({ p: { autoBrake: false }, q: { autoBrake: 'yes' } }), { p: { autoBrake: false } });
});
