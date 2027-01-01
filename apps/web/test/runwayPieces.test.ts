import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Structure } from '@f-light/core/map';
import { topAt } from '@f-light/core/world';
import { LIFTS } from '../src/render/onGround.ts';
import { runwayPieces } from '../src/render/runwayPieces.ts';

const runway = (x: number, z: number, degrees: number, width: number, length: number, top = 0.05, surface: Structure['surface'] = 'asphalt'): Structure =>
  ({ kind: 'runway', x, z, width, length, heading: degrees * Math.PI / 180, top, surface });

/** Whether x, z is within 3 cm of a runway's side or end. */
const nearEdge = (x: number, z: number) => BOSTON.some((s) => {
  const dx = x - s.x, dz = z - s.z, sin = Math.sin(s.heading!), cos = Math.cos(s.heading!);
  return Math.min(Math.abs(Math.abs(dx * cos - dz * sin) - s.width / 2), Math.abs(Math.abs(dx * sin + dz * cos) - s.length / 2)) < 0.03;
});

/** Each height at which the i-th runway is drawn at x, z, and where on its picture that is. */
function drawnAt(runways: readonly Structure[], i: number, x: number, z: number) {
  const { positions: p, uvs, indices } = runwayPieces(runways, i), found: { y: number; u: number; v: number }[] = [];
  const px = x - runways[i].x, pz = z - runways[i].z;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]], at = (k: number, d: number) => p[3 * k + d];
    const area = (at(b, 0) - at(a, 0)) * (at(c, 2) - at(a, 2)) - (at(b, 2) - at(a, 2)) * (at(c, 0) - at(a, 0));
    assert.ok(area > 0, 'seen from above');
    const wb = ((px - at(a, 0)) * (at(c, 2) - at(a, 2)) - (pz - at(a, 2)) * (at(c, 0) - at(a, 0))) / area;
    const wc = ((at(b, 0) - at(a, 0)) * (pz - at(a, 2)) - (at(b, 2) - at(a, 2)) * (px - at(a, 0))) / area, wa = 1 - wb - wc;
    if (Math.min(wa, wb, wc) < 0) continue;
    const mix = (of: (k: number) => number) => of(a) * wa + of(b) * wb + of(c) * wc;
    found.push({ y: mix((k) => at(k, 1)), u: mix((k) => uvs[2 * k]), v: mix((k) => uvs[2 * k + 1]) });
  }
  return found;
}

// As Boston's: six, most of them crossing another or two; one of another height; and a strip of grass over them.
const BOSTON = [
  runway(-700, 300, 35, 46, 2396), runway(-300, 100, 35, 46, 3050), runway(-900, 400, 93, 46, 2134), runway(-1500, -300, 142, 30, 1524),
  runway(-500, 900, 152, 30, 779, 0.07), runway(-900, 700, 152, 46, 3073), runway(-900, 650, 60, 40, 500, 0.05, 'grass'),
];

test('runways are drawn as high as the physics has them, once at each place, also where they cross', () => {
  let crossings = 0;
  BOSTON.forEach((s, i) => {
    const sin = Math.sin(s.heading!), cos = Math.cos(s.heading!);
    for (let along = -s.length / 2 + 1; along < s.length / 2; along += 7.3) for (let across = -s.width / 2 + 1; across < s.width / 2; across += 5.9) {
      const x = s.x + across * cos + along * sin, z = s.z - across * sin + along * cos;
      // What wheels stand on there, and all that is drawn.
      const paved = BOSTON.filter((o) => o.surface !== 'grass').map((o) => topAt(o, x, z)).filter((top) => !Number.isNaN(top));
      const drawn = BOSTON.flatMap((_, k) => drawnAt(BOSTON, k, x, z).map((found) => ({ ...found, k })));
      if (paved.length > 1) crossings++;
      const stands = Math.max(...(paved.length ? paved : [s.top]));
      if (drawn.length > 1 && nearEdge(x, z)) continue; // one goes on 2 cm under the other
      assert.equal(drawn.length, 1, `${i}: at ${x}, ${z}`);
      assert.ok(Math.abs(drawn[0].y - stands) < 1e-9, `${i}: ${drawn[0].y} where ${stands} is stood on`);
      if (drawn[0].k === i) assert.ok(Math.abs(drawn[0].u - 0.5 - across / s.width) < 1e-6 && Math.abs(drawn[0].v - 0.5 - along / s.length) < 1e-6, 'its picture');
    }
  });
  assert.ok(crossings > 100);
});

test('a runway that no other crosses is one rectangle', () => {
  assert.equal(runwayPieces([runway(0, 0, 20, 30, 900), runway(500, 0, 20, 30, 900)], 0).indices.length, 6);
});

test("what is painted on the ground hides no more than a fifth of a whoop's rings, and each lies over the one before", () => {
  const all = [LIFTS.street, LIFTS.apron, LIFTS.taxiway, LIFTS.line];
  assert.ok(all.at(-1)! <= 0.002);
  // 32-bit corners a kilometre from their mesh's middle are rounded by 0.06 mm.
  all.forEach((lift, i) => { assert.ok(lift - (all[i - 1] ?? 0) > 0.0004); });
});
