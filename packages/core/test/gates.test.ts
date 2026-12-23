import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gateAxes, gateBeam, gateCrossing, gateMiddle, gateOpening, gateSolids, type Gate } from '../src/gates.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { fieldWorld, touch } from '../src/world.ts';
import type { Vec3 } from '../src/math.ts';

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
/** A move along +z through z = 0, at height y and x across. */
const along = (x: number, y: number): [Vec3, Vec3] => [[x, y, -1], [x, y, 3]];

const square: Gate = { kind: 'square', position: [0, 0, 0], heading: 0, width: 2, height: 2 };

test('a square gate passes inside its opening and finds where in the move it was crossed', () => {
  const c = gateCrossing(...along(0.5, 1), square);
  assert.equal(c?.result, 'passed');
  near(c!.t, 0.25);
  near(c!.u, 0.5);
  near(c!.v, 1);
  assert.equal(gateCrossing(...along(1.5, 1), square), null);
  assert.equal(gateCrossing(...along(0, 2.5), square), null);
  assert.equal(gateCrossing(...along(0, -0.1), square), null);
});

test('a gate counts one way only unless it is not directional; reverse flies it the other way', () => {
  const [a, b] = along(0, 1);
  assert.equal(gateCrossing(b, a, square), null);
  assert.equal(gateCrossing(b, a, square, { directional: false })?.result, 'passed');
  assert.equal(gateCrossing(b, a, square, { reverse: true })?.result, 'passed');
  assert.equal(gateCrossing(a, b, square, { reverse: true }), null);
});

test('forgiving gates report a near miss, and only going forward', () => {
  assert.equal(gateCrossing(...along(3, 1), square, { forgiving: true })?.result, 'missed');
  assert.equal(gateCrossing(...along(20, 1), square, { forgiving: true }), null);
  const [a, b] = along(3, 1);
  assert.equal(gateCrossing(b, a, square, { forgiving: true, directional: false }), null);
});

test('a fast move far past the gate still counts (no tunnelling)', () => {
  assert.equal(gateCrossing([0, 1, -40], [0, 1, 60], square)?.result, 'passed');
});

test('a turned gate faces its heading: east-facing square crossed going east', () => {
  const east: Gate = { ...square, position: [10, 0, 5], heading: Math.PI / 2 };
  assert.equal(gateCrossing([9, 1, 5], [11, 1, 5], east)?.result, 'passed');
  assert.equal(gateCrossing([9, 1, 4], [9, 1, 6], east), null);
  // Right of an east-facing gate is south (-z).
  near(gateCrossing([9, 1, 4.5], [11, 1, 4.5], east)!.u, 0.5);
});

test('a ring passes inside its circle, not in the corners of its square', () => {
  const ring: Gate = { kind: 'ring', position: [0, 0, 0], heading: 0, width: 2, height: 2 };
  assert.equal(gateCrossing(...along(0, 1.9), ring)?.result, 'passed');
  assert.equal(gateCrossing(...along(0.9, 1.9), ring), null);
});

test('a pole passes on its side only, within reach and up to three times its height', () => {
  const left: Gate = { kind: 'pole', position: [0, 0, 0], heading: 0, width: 0, height: 5, side: 'left', reach: 10 };
  assert.equal(gateCrossing(...along(-3, 1), left)?.result, 'passed');
  assert.equal(gateCrossing(...along(3, 1), left), null);
  assert.equal(gateCrossing(...along(-12, 1), left), null);
  assert.equal(gateCrossing(...along(-3, 14), left)?.result, 'passed');
  assert.equal(gateCrossing(...along(-3, 16), left), null);
  assert.equal(gateCrossing(...along(-3, 6), { ...left, extend: 0 }), null); // only beside the drawn pole
  const right: Gate = { ...left, side: 'right' };
  assert.equal(gateCrossing(...along(3, 1), right)?.result, 'passed');
});

test('a bar passes over it (or under it, a limbo), up to twice its length past each end', () => {
  const over: Gate = { kind: 'bar', position: [0, 0, 0], heading: 0, width: 4, height: 1, reach: 5 };
  assert.equal(gateCrossing(...along(0, 2), over)?.result, 'passed');
  assert.equal(gateCrossing(...along(0, 0.5), over), null);
  assert.equal(gateCrossing(...along(9.5, 2), over)?.result, 'passed'); // 4 m bar counts as 20 m
  assert.equal(gateCrossing(...along(10.5, 2), over), null);
  assert.equal(gateCrossing(...along(3, 2), { ...over, extend: 0 }), null);
  assert.equal(gateCrossing(...along(0, 7), over), null);
  const under: Gate = { ...over, side: 'below' };
  assert.equal(gateCrossing(...along(0, 0.5), under)?.result, 'passed');
  assert.equal(gateCrossing(...along(0, 2), under), null);
});

test('a dive gate (pitched down) is crossed going down through it', () => {
  const dive: Gate = { ...square, position: [0, 5, 0], pitch: -Math.PI / 2 };
  const { normal } = gateAxes(dive);
  near(normal[1], -1);
  // Its "up" now points along +z, so its opening spans z 0..2 at y 5.
  assert.equal(gateCrossing([0, 6, 1], [0, 4, 1], dive)?.result, 'passed');
  assert.equal(gateCrossing([0, 4, 1], [0, 6, 1], dive), null);
});

test('roll turns the opening: a tall narrow gate rolled 90° is wide and low', () => {
  const tall: Gate = { kind: 'square', position: [0, 0, 0], heading: 0, width: 1, height: 4 };
  assert.equal(gateCrossing(...along(0, 3), tall)?.result, 'passed');
  const rolled: Gate = { ...tall, roll: Math.PI / 2 };
  assert.equal(gateCrossing(...along(0, 3), rolled), null);
  assert.equal(gateCrossing(...along(3, 0.2), rolled)?.result, 'passed');
});

test('gateMiddle and gateOpening', () => {
  assert.deepEqual(gateMiddle(square).map((n) => Math.round(n * 1e9) / 1e9), [0, 1, 0]);
  assert.equal(gateOpening(square), 2);
  // Beside a 3 m pole, the guide passes at half its height, though a pass counts up to 9 m.
  const pole: Gate = { kind: 'pole', position: [0, 0, 0], heading: 0, width: 0, height: 3 };
  assert.deepEqual(gateMiddle(pole).map((n) => Math.round(n * 1e9) / 1e9), [3, 1.5, 0]);
  assert.deepEqual(gateMiddle({ ...pole, side: 'left' }).map((n) => Math.round(n * 1e9) / 1e9), [-3, 1.5, 0]);
  assert.equal(gateOpening({ ...square, kind: 'arch', height: 20 }), 2);
  assert.equal(gateOpening({ ...square, kind: 'pole' }), undefined);
  assert.equal(gateOpening({ ...square, kind: 'bar', height: 0.8 }), undefined);
  assert.equal(gateOpening({ ...square, kind: 'bar', height: 0.8, side: 'below' }), 0.8);
});

test('gateSolids: a square frame is a top beam and two posts, as drawn; floating ones add a bottom and legs', () => {
  const square: Gate = { kind: 'square', position: [10, 0, 50], heading: Math.PI / 2, width: 3, height: 2 };
  const beam = gateBeam(square);
  const [top, left, right] = gateSolids(square);
  assert.equal(gateSolids(square).length, 3);
  assert.ok(Math.abs(top.bottom! - 2) < 1e-9);
  assert.ok(Math.abs(top.top - (2 + beam)) < 1e-9);
  assert.equal(top.width, 3 + 2 * beam);
  assert.equal(top.heading, Math.PI / 2);
  // Facing east, its right (u) points south (-z): the posts stand either side along z.
  assert.ok(Math.abs(left.x - 10) < 1e-9 && Math.abs(Math.abs(left.z - 50) - (1.5 + beam / 2)) < 1e-9);
  assert.ok(Math.abs(left.z - 50 + (right.z - 50)) < 1e-9);
  assert.equal(gateSolids({ ...square, position: [10, 4, 50] }, 0).length, 6);
  assert.deepEqual(gateSolids({ ...square, kind: 'checkpoint' }), []);
  assert.equal(gateSolids({ kind: 'pole', position: [0, 0, 0], heading: 0, width: 0, height: 8 }).length, 1);
  assert.equal(gateSolids({ kind: 'bar', position: [0, 0, 0], heading: 0, width: 6, height: 1.5 }).length, 3);
});

test('rings and tilted gates are solid where they are drawn, and their opening is clear', () => {
  const inside = touch();
  const ring: Gate = { kind: 'ring', position: [0, 5, 300], heading: 0.7, width: 2.6, height: 2.6 };
  const square: Gate = { kind: 'square', position: [0, 5, 300], heading: 0.7, width: 3, height: 2 };
  for (const [pitch, roll] of [[0, 0], [Math.PI / 2, 0], [0.4, -0.6]]) {
    for (const gate of [{ ...ring, pitch, roll }, { ...square, pitch, roll }]) {
      const world = fieldWorld({ ...TOWN_AIRFIELD, structures: [], trees: [] }, [], gateSolids(gate, 0));
      const { right, up } = gateAxes(gate), beam = gateBeam(gate), m = gate.kind === 'ring' ? gate.width / 2 : gate.height / 2;
      const depthAt = (u: number, v: number) => {
        world.touchAt([0, 1, 2].map((i) => gate.position[i] + right[i] * u + up[i] * (m + v)) as Vec3, inside);
        return inside.depth;
      };
      for (let a = 0; a < 2 * Math.PI; a += 0.1) {
        const c = Math.cos(a), s = Math.sin(a);
        // Out from the middle to the frame, along this direction.
        const edge = gate.kind === 'ring' ? gate.width / 2 : Math.min(gate.width / 2 / Math.abs(c), gate.height / 2 / Math.abs(s));
        const thick = gate.kind === 'ring' ? beam / 2 : beam / 2 / Math.max(Math.abs(c) * (edge * Math.abs(c) > gate.width / 2 - 1e-9 ? 1 : 0), Math.abs(s) * (edge * Math.abs(s) > gate.height / 2 - 1e-9 ? 1 : 0));
        const at = (d: number) => depthAt(c * d, s * d);
        assert.ok(at(edge + thick) > 0, `${gate.kind} tilted ${pitch}, ${roll}: solid at ${a.toFixed(1)}`);
        assert.ok(at(edge - 0.03) <= 0, `${gate.kind} tilted ${pitch}, ${roll}: clear at ${a.toFixed(1)}`);
      }
    }
  }
});

test('solid gates are hit in fieldWorld but never stood on: under the top beam is not a roof', () => {
  const gate: Gate = { kind: 'square', position: [0, 0, 300], heading: 0, width: 3, height: 2.5 };
  const world = fieldWorld({ ...TOWN_AIRFIELD, structures: [] }, [], gateSolids(gate));
  const ground = world.heightAt(0, 300);
  assert.ok(ground < 1, 'no roof at the beam');
  const out = touch();
  world.touchAt([0, 2.6, 300], out); // inside the top beam
  assert.ok(out.depth > 0);
  world.touchAt([0, 1.2, 300], out); // through the opening
  assert.ok(out.depth < 0);
  world.touchAt([1.6, 1.2, 300], out); // in the right post
  assert.ok(out.depth > 0);
  assert.ok(Math.abs(out.normal[1]) < 1e-9, 'pushed out sideways or along the facing');
});
