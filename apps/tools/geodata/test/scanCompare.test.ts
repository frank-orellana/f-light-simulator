import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Ours } from '../src/place/ourGround.ts';
import { compare, type FaultKind } from '../src/place/scanCompare.ts';
import { MARK, sawOf, type Seen } from '../src/place/scanSeen.ts';

const SIDE = 120, GROUND = 10;
type Box = [west: number, south: number, east: number, north: number];

/** A level field of 120 x 120 m with nothing on it, as a scan saw it and as we built it. */
function field() {
  const n = SIDE * SIDE, empty = () => new Float32Array(n).fill(NaN), frame = { origin: { lat: 0, lon: 0 }, x0: 0, z0: 0, width: SIDE, height: SIDE, cell: 1 };
  const scan: Seen = { ...frame, high: new Float32Array(n).fill(GROUND), top: empty(), sum: new Float32Array(n).fill(2 * GROUND), hits: new Uint16Array(n).fill(2), above: new Uint8Array(n), through: new Uint8Array(n), marks: new Uint8Array(n) };
  const ours: Ours = { land: new Float32Array(n).fill(GROUND), roof: empty(), deck: empty(), wet: new Uint8Array(n), mapped: empty(), shown: new Uint8Array(n), pier: new Uint8Array(n), loose: [] };
  const each = ([west, south, east, north]: Box, set: (o: number) => void) => { for (let z = south; z < north; z++) for (let x = west; x < east; x++) set(z * SIDE + x); };
  return {
    scan, ours, each,
    /** What light does not pass, as the scan saw it. */
    solid: (box: Box, y: number, mark = 0) => each(box, (o) => { scan.high[o] = scan.top[o] = y; scan.hits[o] = scan.sum[o] = 0; scan.above[o] = 2; scan.marks[o] = mark; }),
    found: (years?: Parameters<typeof compare>[2]): FaultKind[] => compare(scan, ours, years).faults.map((f) => f.kind),
  };
}
const HOUSE: Box = [40, 40, 60, 65], ROAD: Box = [50, 0, 62, SIDE];

describe('our tiles against a scan', () => {
  it('finds nothing where both have the same house', () => {
    const { solid, ours, each, found } = field();
    solid(HOUSE, 20);
    each(HOUSE, (o) => { ours.roof[o] = 20.5; });
    assert.deepEqual(found(), []);
  });

  it('finds a house that we lack, where it stands and how tall', () => {
    const { solid, scan, ours } = field();
    solid(HOUSE, 20);
    const { faults } = compare(scan, ours);
    assert.deepEqual(faults.map((f) => [f.kind, f.off]), [['missing', -10]]);
    assert.ok(Math.hypot(faults[0].x - 50, faults[0].z - 52.5) < 2);
  });

  it('finds a house of ours on bare ground, and says when it may be newer than the scan', () => {
    const { ours, scan, each } = field();
    each(HOUSE, (o) => { ours.roof[o] = 20; });
    const [fault] = compare(scan, ours).faults;
    assert.deepEqual([fault.kind, fault.off, fault.changed], ['extra', 10, undefined]);
    const [newer] = compare(scan, ours, { scanYear: 2014, modelYear: 2023 }).faults;
    assert.ok(newer.changed && newer.score < fault.score);
  });

  it('finds a roof at another height', () => {
    const { solid, ours, each, scan } = field();
    solid(HOUSE, 20);
    each(HOUSE, (o) => { ours.roof[o] = 26; });
    assert.deepEqual(compare(scan, ours).faults.map((f) => [f.kind, f.off]), [['height', 6]]);
  });

  it('finds the hole in our deck', () => {
    const { solid, ours, each, found } = field();
    solid(ROAD, 18, MARK.deck);
    each(ROAD, (o) => { ours.deck[o] = 18; });
    assert.deepEqual(found(), []);
    each([50, 50, 62, 66], (o) => { ours.deck[o] = NaN; });
    assert.deepEqual(found(), ['hole']);
  });

  it('finds the hole where the scan takes the road for the ground', () => {
    const { scan, ours, each, found } = field();
    each(ROAD, (o) => { scan.high[o] = 18; scan.sum[o] = 36; ours.deck[o] = 18; });
    each([50, 50, 62, 60], (o) => { ours.deck[o] = NaN; });
    assert.deepEqual(found().filter((kind) => kind !== 'ground'), ['hole']);
  });

  it('finds a step in our deck that the scan has not', () => {
    const { solid, ours, each, found } = field();
    solid(ROAD, 18, MARK.deck);
    each(ROAD, (o) => { ours.deck[o] = o >= 60 * SIDE ? 18.9 : 18; });
    assert.deepEqual(found(), ['step']);
  });

  it('takes no close wood for a building', () => {
    const { solid, scan, each, found } = field();
    solid(HOUSE, 40);
    each(HOUSE, (o) => { scan.above[o] = 4; scan.through[o] = o % 2 ? 3 : 1; });
    assert.deepEqual(found(), []);
  });

  it('takes no tree, mast or ship for a building', () => {
    const { solid, scan, ours, each, found } = field();
    each([20, 20, 32, 32], (o) => { scan.high[o] = 22; scan.top[o] = o % 3 ? 15 + (o * 7) % 6 : NaN; scan.above[o] = 4; scan.through[o] = 3; });
    solid([80, 20, 82, 60], 30);
    each([0, 80, SIDE, SIDE], (o) => { ours.wet[o] = 1; });
    solid([30, 90, 90, 105], 25);
    assert.deepEqual(found(), []);
  });

  it('knows where the scan saw nothing', () => {
    const { scan, ours, each } = field();
    each([0, 0, 40, SIDE], (o) => { scan.high[o] = NaN; scan.hits[o] = 0; });
    const saw = sawOf(scan, ours);
    assert.deepEqual([saw.all, saw.at(20, 60), saw.at(90, 60)], [false, false, true]);
    each([0, 0, 40, SIDE], (o) => { ours.wet[o] = 1; });
    assert.ok(sawOf(scan, ours).all, 'water has no points');
    each([0, 50, 40, 62], (o) => { ours.deck[o] = 20; });
    assert.ok(!sawOf(scan, ours).at(20, 60), 'a bridge would have some');
  });
});
