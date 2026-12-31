import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ribbonOf, type Place } from '../src/render/ribbon.ts';
import { alongLine, uncovered, type Triangle } from './covered.ts';

/** Lines that bend each way: hardly, square, back sharply, straight back, in pieces shorter than they are wide. */
const LINES: Record<string, Place[]> = {
  gentle: [[20, 20], [100, 30], [180, 60]], square: [[20, 20], [20, 150], [160, 150]], left: [[160, 20], [160, 150], [20, 150]],
  sharp: [[20, 20], [180, 40], [30, 70]], sharpLeft: [[30, 70], [180, 40], [20, 20]], back: [[20, 100], [180, 100], [60, 100]],
  short: [[20, 20], [100, 20], [103, 23], [104, 27], [102, 31], [98, 33], [20, 40]], hook: [[20, 20], [190, 20], [188, 24], [30, 180]],
};
const flat = (pieces: ReturnType<typeof ribbonOf>): Triangle[] => pieces.flatMap(({ from: a, to: b }) => [[...a.left, ...a.right, ...b.left], [...a.right, ...b.right, ...b.left]] as unknown as Triangle[]);

test('a ribbon covers the whole of each piece of its line, however it bends, and reaches out no farther than two half widths', () => {
  for (const [name, line] of Object.entries(LINES)) for (const half of [0.14, 4, 12]) {
    const triangles = flat(ribbonOf(line, half)), { missing, where } = uncovered(alongLine(line, half, half / 4), triangles);
    assert.equal(missing, 0, `${name}, ${half}: ${where.slice(0, 3).join(' ')}`);
    const off = (x: number, z: number) => Math.min(...line.slice(1).map(([bx, bz], i) => {
      const [ax, az] = line[i], dx = bx - ax, dz = bz - az, u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - ax - dx * u, z - az - dz * u);
    }));
    for (const t of triangles) for (const k of [0, 2, 4]) assert.ok(off(t[k], t[k + 1]) <= 2 * half + 1e-6, name);
  }
});

test('a gentle bend has no pieces of its own', () => {
  const pieces = ribbonOf(LINES.gentle, 8);
  assert.equal(pieces.length, 2);
  assert.deepEqual(pieces[0].to, pieces[1].from);
  assert.equal(ribbonOf([[0, 0]], 8).length, 0);
});
