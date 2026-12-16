import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHOOP } from '../src/aircraft.ts';
import { NEUTRAL } from '../src/input.ts';
import type { Structure } from '../src/map.ts';
import type { Vec3 } from '../src/math.ts';
import { gateAxes } from '../src/gates.ts';
import { Quadcopter } from '../src/quadcopter.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { fieldWorld, insideStructure, topAt, touch } from '../src/world.ts';

const DEG = Math.PI / 180;
const near = (a: number, b: number, tol: number, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);
const box = (s: Partial<Structure>): Structure =>
  ({ kind: 'building', x: 0, z: 0, width: 4, length: 20, top: 1, bottom: -1, surface: 'concrete', ...s });
const world = (...structures: Structure[]) => fieldWorld({ ...TOWN_AIRFIELD, structures, trees: [] });

test('a box turned a full roll is the same box as the level one, inside and out', () => {
  const level = box({ heading: 0.7, top: 3, bottom: 0.5 });
  const turned = { ...level, roll: 2 * Math.PI };
  const a = touch(), b = touch();
  let inside = 0;
  let seed = 1;
  const r = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 2000; i++) {
    const p: Vec3 = [(r() - 0.5) * 24, r() * 4, (r() - 0.5) * 24];
    const from: Vec3 = [p[0] + (r() - 0.5) * 2, p[1] + 1, p[2] + (r() - 0.5) * 2];
    const inLevel = insideStructure(level, p, a, from), inTurned = insideStructure(turned, p, b, from);
    assert.equal(inTurned, inLevel, `at ${p}`);
    if (!inLevel) continue;
    inside++;
    near(b.depth, a.depth, 1e-9, 'depth');
    for (let k = 0; k < 3; k++) near(b.normal[k], a.normal[k], 1e-9, 'normal');
    near(topAt(turned, p[0], p[2]), topAt(level, p[0], p[2]), 1e-9, 'top');
  }
  assert.ok(inside > 100, `${inside} points inside`);
});

test('a pitched ramp: its top rises along it, and a point on it is pushed out square to the slope', () => {
  const p = 20 * DEG, ramp = box({ pitch: p });
  // Middle at y 0, 1 m to the top face: the top is 1 / cos p over the middle, rising tan p a metre.
  for (const z of [-6, -2, 0, 3, 7]) near(topAt(ramp, 0, z), 1 / Math.cos(p) + z * Math.tan(p), 1e-9, `top at z ${z}`);
  assert.ok(Number.isNaN(topAt(ramp, 3, 0)), 'beside it: no top');
  assert.ok(Number.isNaN(topAt(ramp, 0, 12)), 'past its end: no top');
  const out = touch(), y = topAt(ramp, 0, 3) - 0.02;
  assert.ok(insideStructure(ramp, [0, y, 3], out));
  near(out.normal[0], 0, 1e-9); near(out.normal[1], Math.cos(p), 1e-9); near(out.normal[2], -Math.sin(p), 1e-9);
  near(out.depth, 0.02 * Math.cos(p), 1e-9, 'depth along the normal');
});

test('a rolled box: its top moves towards +x, as a gate does, and a side hit is pushed out along the tilted side', () => {
  const r = 30 * DEG, wall = box({ roll: r, width: 1, length: 6, top: 4, bottom: 0 });
  // The middle is 2 m up; the top end leans towards +x.
  const out = touch();
  assert.ok(insideStructure(wall, [2 * Math.sin(r), 2 + 2 * Math.cos(r) - 0.05, 0], out), 'near its top end');
  near(out.normal[0], Math.sin(r), 1e-9); near(out.normal[1], Math.cos(r), 1e-9);
  gateAxes({ heading: 0, roll: r }).up.forEach((v, k) => near(out.normal[k], v, 1e-9, 'up, as the gate'));
  // Coming in from the -x side, low down: out through that side, which now faces up a little.
  assert.ok(insideStructure(wall, [-0.4, 1.5, 0], out, [-1.5, 1.5, 0]));
  near(out.normal[0], -Math.cos(r), 1e-9); near(out.normal[1], Math.sin(r), 1e-9);
});

test('heading, pitch and roll together turn a box as they turn a gate', () => {
  const turn = { heading: 0.7, pitch: 0.4, roll: -0.5 }, { up } = gateAxes(turn);
  const b = box({ ...turn, width: 4, length: 4 }), out = touch();
  assert.ok(insideStructure(b, [up[0] * 0.98, up[1] * 0.98, up[2] * 0.98], out));
  up.forEach((v, k) => near(out.normal[k], v, 1e-9, 'up, as the gate'));
});

test('fieldWorld: a turned box is stood on, hit, and found from cells its middle is not in', () => {
  const ramp = box({ x: 40, z: 40, pitch: 15 * DEG, top: 1.5, bottom: 0.5 });
  const leaning = box({ x: 80, z: 0, width: 1, length: 2, top: 40, bottom: 0, roll: 80 * DEG });
  const w = world(ramp, leaning);
  const ground = w.heightAt(40, 60);
  near(w.heightAt(40, 45), topAt(ramp, 40, 45), 1e-9, 'its top is the height there');
  assert.ok(w.heightAt(40, 45) > w.heightAt(40, 35), 'higher up the ramp');
  near(ground, w.heightAt(40, 20), 1e-6, 'level ground either side');
  const out = touch();
  w.touchAt([40, topAt(ramp, 40, 45) - 0.01, 45], out);
  assert.ok(out.depth > 0 && out.normal[2] < 0 && out.surface === 'concrete', 'on the ramp, pushed back off it');
  // Its top end lies some 19.7 m towards +x of its middle, in the next grid cell.
  const tip: Vec3 = [80 + 18 * Math.sin(80 * DEG), 20 + 18 * Math.cos(80 * DEG), 0];
  w.touchAt(tip, out);
  assert.ok(out.depth > 0, `inside the leaning box near its tip: ${out.depth}`);
});

test('a whoop dropped onto a ramp comes to rest on its slope, not through it', () => {
  const ramp = box({ pitch: 15 * DEG, x: 40, z: 40, width: 6, length: 20, top: 1.5, bottom: 0.5 });
  const w = world(ramp);
  const q = new Quadcopter(WHOOP);
  Object.assign(q.state, { position: [40, topAt(ramp, 40, 42) + 1, 42], onGround: false });
  for (let i = 0; i < 3 * 240; i++) q.step(NEUTRAL, 1 / 240, w);
  const [x, y, z] = q.state.position;
  const top = topAt(ramp, x, z);
  assert.ok(!Number.isNaN(top), 'still over the ramp');
  assert.ok(y > top - 0.05, `rests on it: ${y} over ${top}`);
  assert.ok(y < top + 0.3, `not floating: ${y} over ${top}`);
});
