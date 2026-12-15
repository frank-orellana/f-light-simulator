import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centreAndMax, convertRates, DEFAULT_RATES, rateAt, RATES_TYPES, type AxisRates, type RatesType } from '../src/rates.ts';

const near = (a: number, b: number, within: number) => assert.ok(Math.abs(a - b) <= within, `${a} vs ${b}`);
const both = (type: RatesType, r: AxisRates) => {
  const { centre, max } = centreAndMax(type, r);
  return [Math.round(centre), Math.round(max)];
};

test("each type's centre sensitivity and full-stick rate, as Betaflight's configurator shows them", () => {
  assert.deepEqual(both('betaflight', { rcRate: 0.8, rate: 0.65, expo: 0.4 }), [96, 457]);
  assert.deepEqual(both('betaflight', { rcRate: 1, rate: 0.7, expo: 0 }), [200, 667]);
  assert.deepEqual(both('raceflight', { rcRate: 370, rate: 80, expo: 50 }), [185, 666]);
  assert.deepEqual(both('kiss', { rcRate: 1, rate: 0.7, expo: 0 }), [200, 667]);
  assert.deepEqual(both('actual', { rcRate: 70, rate: 670, expo: 0.54 }), [70, 670]);
  assert.deepEqual(both('quick', { rcRate: 1, rate: 670, expo: 0 }), [200, 670]);
  // Above an rc rate of 2, Betaflight's climbs steeply; every type stops at 1998°/s.
  assert.ok(rateAt('betaflight', { rcRate: 2.2, rate: 0, expo: 0 }, 1) > 1000);
  assert.equal(rateAt('betaflight', { rcRate: 2.55, rate: 1, expo: 0 }, 1), 1998);
  for (const type of RATES_TYPES) {
    const r = { rcRate: 1, rate: 0.5, expo: 0.3 };
    assert.equal(rateAt(type, r, -0.6), -rateAt(type, r, 0.6), `${type} is symmetric`);
  }
});

test('converting: the same feel in another type, as near as its curve allows', () => {
  const mine = { type: 'betaflight' as const, roll: { rcRate: 0.8, rate: 0.65, expo: 0.4 }, pitch: { rcRate: 0.8, rate: 0.65, expo: 0.4 }, yaw: { rcRate: 1, rate: 0.7, expo: 0 } };
  for (const to of ['kiss', 'actual', 'quick'] as const) {
    const converted = convertRates(mine, to);
    assert.equal(converted.type, to);
    for (const axis of ['roll', 'yaw'] as const) {
      for (let i = 0; i <= 10; i++) near(rateAt(to, converted[axis], i / 10), rateAt('betaflight', mine[axis], i / 10), 10);
    }
  }
  assert.equal(convertRates(mine, 'betaflight'), mine);
  // Actual's defaults in Betaflight's own type: full stick kept, the curve close.
  const bf = convertRates(DEFAULT_RATES, 'betaflight');
  near(rateAt('betaflight', bf.roll, 1), 670, 10);
  near(rateAt('betaflight', bf.roll, 0.5), rateAt('actual', DEFAULT_RATES.roll, 0.5), 10);
});

test('the rate switch flies full throw on its high side, the setup on its low side', async () => {
  const { flownRates, FULL_THROWS } = await import('../src/input.ts');
  const low = { roll: { rate: 0.6, expo: 0.3 }, pitch: { rate: 0.6, expo: 0.3 }, yaw: { rate: 0.7, expo: 0 } };
  assert.equal(flownRates(low, 1), FULL_THROWS);
  assert.equal(flownRates(low, 0), low);
  assert.equal(flownRates(low, undefined), low);
});
