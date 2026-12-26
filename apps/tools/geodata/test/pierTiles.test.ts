import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeWorldPiers, encodeWorldPiers, isWorldPiers, pierBoxes } from '../../../../packages/core/src/worldPiers.ts';
import { clipArea, piersOf } from '../src/place/pierTiles.ts';

const SIDE = 1000, sea = () => true;

test('an outline is a pier or a dock by how wide it is, one height for all its parts', () => {
  const wharf: [number, number][] = [[100, 100], [100, 180], [120, 180], [120, 130], [160, 130], [160, 126], [120, 126], [120, 100]];
  const piers = piersOf({ areas: [wharf, [[300, 300], [300, 340], [303, 340], [303, 300]]], lines: [] }, SIDE, sea);
  const [dock] = piers.splice(-1);
  assert.equal(dock.kind, 'dock');
  assert.ok(Math.abs(dock.length - 40) < 0.1 && Math.abs(dock.width - 3) < 0.1);
  assert.ok(piers.length >= 2 && piers.every((p) => p.kind === 'pier'));
});

test('a line is a narrow deck along it, without a notch at its bends; on land there is none', () => {
  const line: [number, number][] = [[10, 10], [10, 60], [50, 60]];
  const piers = piersOf({ areas: [], lines: [{ line, wide: false }] }, SIDE, sea);
  assert.equal(piers.length, 2);
  assert.deepEqual(piers.map((p) => Math.round(p.length * 10) / 10), [51.2, 41.2]);
  assert.ok(Math.abs(piers[1].heading - Math.PI / 2) < 1e-6); // east
  assert.equal(piersOf({ areas: [], lines: [{ line, wide: false }] }, SIDE, () => false).length, 0);
});

test('each tile has only its own part of a pier over its edge', () => {
  const ring = clipArea([[-20, 10], [-20, 20], [30, 20], [30, 10]], SIDE);
  assert.equal(Math.min(...ring.map((p) => p[0])), 0);
  assert.equal(Math.max(...ring.map((p) => p[0])), 30);
});

test('the file gives back what went in', () => {
  const pier = { u: 0.25, v: 0.75, width: 12.3, length: 88.8, heading: 1.2, kind: 'pier' as const };
  const file = encodeWorldPiers([pier, { ...pier, kind: 'dock' }]), [a, b] = decodeWorldPiers(file);
  assert.ok(isWorldPiers(file) && !isWorldPiers(file.subarray(0, 20)));
  assert.ok(Math.abs(a.u - 0.25) < 1e-4 && Math.abs(a.heading - 1.2) < 1e-4);
  assert.deepEqual([a.width, a.length, a.kind, b.kind], [12.3, 88.8, 'pier', 'dock']);
  assert.throws(() => decodeWorldPiers(new Uint8Array(4)));
});

test('a deck lies over the water beside it, higher at sea; under a pier there is room', () => {
  // Water at 2 m west of x = 500, a bank of 6 m east of it.
  const ground = (x: number) => (x < 500 ? 2 : 6), rect = { x0: 0, z0: 0, x1: SIDE, z1: SIDE };
  const pier = { u: 0.49, v: 0.5, width: 8, length: 60, heading: Math.PI / 2, kind: 'pier' as const };
  const [lake] = pierBoxes([pier], rect, ground, () => false), [salt] = pierBoxes([pier], rect, ground, () => true), [dock] = pierBoxes([{ ...pier, kind: 'dock' }], rect, ground, () => true);
  assert.ok(lake.top > 2.5 && lake.top < 4 && salt.top > lake.top && dock.top < lake.top);
  assert.ok(salt.bottom! > 2 + 1.5);
  assert.ok(dock.bottom! < 2);
});
