import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIRFOILS, coefficients, flapEffectiveness, liftSlope } from '../src/aero.ts';

const at = (alpha: number, foil = AIRFOILS.symmetric, aspect = 6) => coefficients(alpha, foil, aspect, [0, 0]);
const deg = (d: number) => (d * Math.PI) / 180;

test('attached flow: lift grows with angle of attack, at the finite-wing slope', () => {
  const [cl] = at(deg(4));
  assert.ok(Math.abs(cl - liftSlope(6) * deg(4)) < 0.01, `cl ${cl}`);
  assert.equal(at(0)[0], 0);
  assert.ok(at(0, AIRFOILS.flatBottom)[0] > 0.25); // camber lifts at zero
  assert.ok(liftSlope(3) < liftSlope(6) && liftSlope(6) < 2 * Math.PI);
});

test('a symmetric airfoil is symmetric: mirrored angle, mirrored lift, same drag', () => {
  for (const d of [3, 12, 30, 75, 120, 170]) {
    const [up, dragUp] = at(deg(d));
    const [down, dragDown] = at(deg(-d));
    assert.ok(Math.abs(up + down) < 1e-9 && Math.abs(dragUp - dragDown) < 1e-9, `${d}°`);
  }
});

test('broadside on, a flat plate: drag and no lift', () => {
  const [cl, cd] = at(deg(90));
  assert.ok(Math.abs(cl) < 0.01, `cl ${cl}`);
  assert.ok(cd > 1.2, `cd ${cd}`);
});

test('the stall: lift peaks near the stall angle and falls after, with no jumps anywhere', () => {
  const foil = AIRFOILS.flatBottom;
  let peak = -Infinity, peakAt = 0, previous = at(deg(-180), foil);
  for (let d = -180; d <= 180; d += 0.25) {
    const c = at(deg(d), foil);
    assert.ok(Math.abs(c[0] - previous[0]) < 0.08 && Math.abs(c[1] - previous[1]) < 0.08, `jump at ${d}°`);
    if (d > -30 && d < 60 && c[0] > peak) { peak = c[0]; peakAt = d; }
    previous = c;
  }
  assert.ok(Math.abs(deg(peakAt) - foil.stall) < deg(3), `peak at ${peakAt}°`);
  assert.ok(peak > 1 && peak < 1.5, `CLmax ${peak}`);
  assert.ok(at(deg(25), foil)[0] < peak * 0.85);
});

test('control surfaces: a bigger moving part does more', () => {
  assert.ok(Math.abs(flapEffectiveness(0.25) - 0.61) < 0.02);
  assert.ok(flapEffectiveness(0.4) > flapEffectiveness(0.25));
  assert.ok(Math.abs(flapEffectiveness(1) - 1) < 1e-9);
});
