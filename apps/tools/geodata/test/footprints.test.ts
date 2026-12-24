import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxes, joinRoofs, rise, separate, shared, type Box, type Footprint, type Part, type Point } from '../src/place/footprints.ts';

const turned = (points: Point[], by: number): Point[] =>
  points.map(([x, z]) => [100 + x * Math.cos(by) + z * Math.sin(by), 50 - x * Math.sin(by) + z * Math.cos(by)]);
const ground = (list: readonly Box[]) => list.reduce((sum, b) => sum + b.width * b.length, 0);
const L: Point[] = [[0, 0], [20, 0], [20, 8], [8, 8], [8, 30], [0, 30]];
const part = (x: number, z: number, width: number, length: number, eave = 5, heading = 0): Part => ({ x, z, width, length, heading, eave });
const one = (p: Part, measured = false): Footprint => ({ parts: [p], measured });
const apart = (list: readonly Box[]) => list.every((a, i) => list.slice(i + 1).every((b) => shared(a, b) < 0.01));

test('boxes: a rectangle is one, however it is turned', () => {
  for (const by of [0, 0.4, 1.3, 2.9]) {
    const [b, ...more] = boxes(turned([[0, 0], [10, 0], [10, 24], [0, 24]], by));
    assert.equal(more.length, 0);
    assert.ok(Math.abs(b.width - 10) < 1e-6 && Math.abs(b.length - 24) < 1e-6);
  }
});

test('boxes: an L and a U cover their own ground and none of the yard', () => {
  const U: Point[] = [[0, 0], [30, 0], [30, 25], [22, 25], [22, 8], [8, 8], [8, 25], [0, 25]];
  for (const by of [0, 0.4, 2.2]) for (const [outline, area, parts] of [[L, 336, 2], [U, 512, 3]] as const) {
    const list = boxes(turned([...outline], by));
    assert.equal(list.length, parts);
    assert.ok(Math.abs(ground(list) - area) < 0.01, `${ground(list)}`);
    assert.ok(apart(list));
    assert.ok(list.every((b) => b.length >= b.width && b.heading >= 0 && b.heading < Math.PI));
  }
});

test('boxes: a round building is a few boxes of about its size', () => {
  const round = Array.from({ length: 40 }, (_, i): Point => [20 * Math.cos(i * Math.PI / 20), 20 * Math.sin(i * Math.PI / 20)]);
  const list = boxes(round);
  assert.ok(list.length <= 4 && apart(list));
  assert.ok(Math.abs(ground(list) / (Math.PI * 400) - 1) < 0.3);
});

test('separate: a building stored twice stays once, and one hidden in another goes', () => {
  const list = [one(part(0, 0, 10, 20)), one(part(0.2, 0, 10, 20.5)), one(part(0, 5, 4, 5, 8))];
  separate(list);
  assert.deepEqual(list.map((b) => b.parts.length), [0, 1, 0]);
});

test('separate: a measured tower stays on its lower block', () => {
  const list = [one(part(0, 0, 40, 60, 8), true), one(part(0, 0, 12, 12, 50), true), one(part(10, 10, 12, 12, 50), true)];
  separate([list[0], list[1]]);
  assert.equal(list[1].parts.length, 1);
  const flush = [one(part(0, 0, 40, 60, 8), true), one(part(0, 20, 12, 20, 50), true)];
  separate(flush);
  assert.ok(flush[1].parts[0].length < 20, 'its wall out of the plane of the other');
  const guessed = [one(part(0, 0, 40, 60, 8)), list[2]];
  separate(guessed);
  assert.equal(list[2].parts.length, 1);
});

test('separate: of two that overlap side by side the lower is cut back to the other', () => {
  const list = [one(part(0, 0, 10, 20, 3)), one(part(8, 1, 10, 24, 6, Math.PI))];
  separate(list);
  assert.ok(shared(list[0].parts[0], list[1].parts[0]) < 0.01);
  assert.deepEqual(list[1].parts[0].width, 10);
  assert.ok(Math.abs(list[0].parts[0].width - 8) < 1e-6 && Math.abs(list[0].parts[0].x + 1) < 1e-6);
});

test("joinRoofs: a wing's ridge runs on until it meets the main roof", () => {
  const roof = { slope: 0.5, highest: 9 };
  const b: Footprint = { measured: false, parts: boxes(L).map((box) => ({ ...box, eave: 3, roof })) };
  const [main, wing] = b.parts, before = wing.length;
  const far = wing.x + before / 2;
  joinRoofs(b);
  assert.ok(Math.abs(wing.length - before - rise(wing) / 0.5) < 1e-6 && wing.length > before);
  assert.ok(Math.abs(wing.x + wing.length / 2 - far) < 1e-6, 'its other end stays');
  assert.ok(shared(main, wing) > 0);
});

test('boxes: each half of a bent building runs its own way', () => {
  const bent: Point[] = [[0, 0], [60, 0], [100, 40], [91.5, 48.5], [55, 12], [0, 12]];
  const list = boxes(bent);
  assert.equal(list.length, 2);
  const turn = Math.abs(Math.sin(list[0].heading - list[1].heading));
  assert.ok(Math.abs(turn - Math.SQRT1_2) < 0.02, `${turn}`);
  assert.ok(ground(list) < 1.2 * 1290);
});
