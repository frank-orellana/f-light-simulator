import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attitude, inUnits } from '../src/instruments.ts';
import { fromAxisAngle, multiply } from '../src/math.ts';

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≈ ${expected}`);
const RAD = Math.PI / 180;

test('level flight down the runway is all zeros', () => {
  const a = attitude([0, 0, 0, 1]);
  near(a.pitch, 0); near(a.roll, 0); near(a.heading, 0);
});

test('pitch, roll and heading have the documented signs', () => {
  // Nose up: positive rotation about x tips +z down, so nose up is negative about x.
  near(attitude(fromAxisAngle([1, 0, 0], -20 * RAD)).pitch, 20);
  // Right wing down: rotation about the forward axis.
  near(attitude(fromAxisAngle([0, 0, 1], -30 * RAD)).roll, 30);
  // Turn right: forward swings from +z toward +x.
  near(attitude(fromAxisAngle([0, 1, 0], 90 * RAD)).heading, 90);
  near(attitude(fromAxisAngle([0, 1, 0], -90 * RAD)).heading, 270);
});

test('combined attitude keeps heading, pitch and bank apart', () => {
  // Heading 45°, then nose up 10° and right wing down 20°, each about the body axes.
  const q = multiply(multiply(fromAxisAngle([0, 1, 0], 45 * RAD), fromAxisAngle([1, 0, 0], -10 * RAD)),
    fromAxisAngle([0, 0, 1], -20 * RAD));
  const a = attitude(q);
  near(a.heading, 45); near(a.pitch, 10); near(a.roll, 20);
});

test('inverted flight reads 180° of roll', () => {
  near(Math.abs(attitude(fromAxisAngle([0, 0, 1], Math.PI)).roll), 180);
});

test('converts height and speed to the chosen units', () => {
  assert.deepEqual(inUnits('metric').height(10), { value: 10, unit: 'm' });
  near(inUnits('metric').speed(10).value, 36);
  near(inUnits('imperial').height(1).value, 3.28084);
  assert.equal(inUnits('imperial').speed(1).unit, 'mph');
  near(inUnits('knots').speed(1).value, 1.94384);
  assert.equal(inUnits('knots').height(1).unit, 'ft');
});
