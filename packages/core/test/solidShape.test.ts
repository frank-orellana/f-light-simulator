import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHOOP } from '../src/aircraft.ts';
import { NEUTRAL } from '../src/input.ts';
import type { Structure } from '../src/map.ts';
import type { Vec3 } from '../src/math.ts';
import type { ModelPart } from '../src/model/model.ts';
import { solidBoxes } from '../src/model/solids.ts';
import type { PropBox } from '../src/props.ts';
import type { SolidShape } from '../src/solidShape.ts';
import { Quadcopter } from '../src/quadcopter.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { bottomAt, fieldWorld, insideStructure, topAt, touch } from '../src/world.ts';

const near = (a: number, b: number, tol: number, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);
/** A box 2 x 4 x 6 m whose middle is at 0, with a shape in it. */
const solid = (shape: SolidShape, turn: Partial<Structure> = {}): Structure =>
  ({ kind: 'building', x: 0, z: 0, width: 2, length: 6, top: 2, bottom: -2, surface: 'concrete', ...turn, shape });
/** A model's box as the physics has it. */
const asStructure = (b: PropBox): Structure => ({
  kind: 'building', x: b.at[0], z: b.at[2], width: b.size[0], length: b.size[2], top: b.at[1] + b.size[1] / 2, bottom: b.at[1] - b.size[1] / 2,
  heading: b.heading, pitch: b.pitch, roll: b.roll, shape: b.shape, surface: 'concrete',
});
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const POST: SolidShape = { along: 1, round: true, ends: [{ at: [0, 0], half: [1, 1] }, { at: [0, 0], half: [1, 1] }] };
const SHAPES: Record<string, SolidShape> = {
  post: POST,
  cone: { along: 1, round: true, ends: [{ at: [0, 0], half: [1, 1] }, { at: [0, 0], half: [0, 0] }] },
  'leaning bar': { along: 2, round: true, ends: [{ at: [0, -1], half: [0.5, 0.5] }, { at: [0, 1], half: [1, 1] }] },
  wing: { along: 0, ends: [{ at: [0, 1], half: [1, 2] }, { at: [0.5, -2], half: [0.3, 1] }] },
  body: { along: 2, ends: [{ at: [0, 0], half: [1, 2] }, { at: [0.2, 1], half: [0.4, 0.5] }] },
};

test('each shape: the way out leaves it, and a line up through it agrees with what is inside', () => {
  for (const [name, shape] of Object.entries(SHAPES)) for (const turn of [{}, { heading: 0.8, pitch: 0.5, roll: -0.7 }]) {
    const s = solid(shape, turn), out = touch(), again = touch();
    let inside = 0;
    for (let i = 0; i < 15000; i++) {
      const p: Vec3 = [(random() - 0.5) * 7, (random() - 0.5) * 7, (random() - 0.5) * 7];
      const is = insideStructure(s, p, out), top = topAt(s, p[0], p[2]), bottom = bottomAt(s, p[0], p[2]);
      assert.equal(is, p[1] < top && p[1] > bottom, `${name}: a point at ${p}, solid from ${bottom} to ${top}`);
      if (!is) continue;
      inside++;
      near(Math.hypot(...out.normal), 1, 1e-9, `${name}: normal`);
      assert.ok(out.depth > 0);
      const at = (d: number) => p.map((v, k) => v + out.normal[k] * (out.depth + d)) as Vec3;
      // A round one that leans and widens at once: the way out is told by its slope there, a little short from deep inside.
      assert.ok(!insideStructure(s, at(name === 'leaning bar' ? 0.1 * out.depth : 1e-5), again), `${name}: out at ${p}`);
    }
    assert.ok(inside > 100, `${name}: ${inside} inside`);
  }
});

test('a post is hit at its radius all round, and a ball too', () => {
  const out = touch(), post = solid(POST), ball = { ...solid({ ball: true }), length: 2, top: 1, bottom: -1 };
  for (let a = 0; a < 6.3; a += 0.3) for (const s of [post, ball]) {
    assert.ok(insideStructure(s, [0.99 * Math.sin(a), 0, 0.99 * Math.cos(a)], out));
    near(out.depth, 0.01, 1e-9, 'depth');
    near(out.normal[0], Math.sin(a), 1e-9); near(out.normal[2], Math.cos(a), 1e-9);
    assert.ok(!insideStructure(s, [1.01 * Math.sin(a), 0, 1.01 * Math.cos(a)], out));
  }
});

test('past the middle of a thin post: out the way it came in; onto its top: up', () => {
  const s = { ...solid(POST), width: 0.1, length: 0.1, shape: { ...POST, ends: [{ at: [0, 0], half: [0.05, 0.05] }, { at: [0, 0], half: [0.05, 0.05] }] } as SolidShape }, out = touch();
  assert.ok(insideStructure(s, [0.03, 0, 0], out, [-0.2, 0, 0]));
  near(out.normal[0], -1, 1e-9); near(out.depth, 0.08, 1e-9);
  assert.ok(insideStructure(s, [0.03, 1.7, 0], out, [0.03, 2.2, 0]));
  near(out.normal[1], 1, 1e-9); near(out.depth, 0.3, 1e-9);
});

test('a swept wing: solid along its chord at the root and the tip, open air before and behind it', () => {
  const wing = { id: 'wing', shape: 'wing', span: 10, chord: 4, tipChord: 1, sweep: 5, airfoil: 'symmetric', material: 'white', solid: true, mirror: 'x' } as ModelPart;
  const boxes = solidBoxes({ parts: [wing] }), out = touch();
  assert.equal(boxes.length, 2);
  const hit = (x: number, z: number) => boxes.some((b) => insideStructure(asStructure(b), [x, 0, z], out));
  for (const side of [-1, 1]) {
    for (const z of [0.9, -2.9]) assert.ok(hit(side * 0.1, z), `root ${z}`);
    for (const z of [-4.85, -5.6]) assert.ok(hit(side * 9.95, z), `tip ${z}`);
    for (const z of [0, -3, -6]) assert.ok(!hit(side * 9.95, z), `beside the tip ${z}`);
    assert.ok(!hit(side * 1, -5));
  }
});

test('a pipe: solid in its wall alone, out by the side it was entered from, with a floor inside it', () => {
  const pipe = { id: 'pipe', shape: 'cylinder', at: [0, 1, 0], pitch: Math.PI / 2, radius: 1, hole: 0.8, height: 6, material: 'white', solid: true } as ModelPart;
  const [one, ...more] = solidBoxes({ parts: [pipe] }), s = asStructure(one), out = touch();
  assert.equal(more.length, 0);
  for (let i = 0; i < 5000; i++) {
    const p: Vec3 = [(random() - 0.5) * 2.4, random() * 2.4 - 0.2, (random() - 0.5) * 7], far = Math.hypot(p[0], p[1] - 1);
    const is = far < 1 && far > 0.8 && Math.abs(p[2]) < 3;
    assert.equal(insideStructure(s, p, out), is, `${p}`);
    if (is) near(out.depth, Math.min(1 - far, far - 0.8, 3 - Math.abs(p[2])), 1e-9, 'depth');
  }
  // Down onto its top from above, and onto its floor from within it.
  assert.ok(insideStructure(s, [0, 1.85, 0], out, [0, 2.1, 0]));
  near(out.normal[1], 1, 1e-9); near(out.depth, 0.15, 1e-9);
  assert.ok(insideStructure(s, [0, 0.05, 0], out, [0, 0.5, 0]));
  near(out.normal[1], 1, 1e-9); near(out.depth, 0.15, 1e-9);
  // Along it, into its rim.
  assert.ok(insideStructure(s, [0, 0.1, 2.9], out, [0, 0.1, 3.2]));
  near(out.normal[2], 1, 1e-9);
  near(topAt(s, 0, 0), 2, 1e-9); near(topAt(s, 0, 0, 1), 0.2, 1e-9); near(topAt(s, 0.9, 0), 1 + Math.sqrt(1 - 0.81), 1e-9); near(bottomAt(s, 0, 0), 0, 1e-9);
  // Stood up: open from above, but for its rim.
  const upright = asStructure(solidBoxes({ parts: [{ ...pipe, pitch: 0 } as ModelPart] })[0]);
  assert.ok(Number.isNaN(topAt(upright, 0.5, 0)));
  near(topAt(upright, 0.9, 0), 4, 1e-5);
});

test('what is turned is hollow where its profile is open: a bowl, a ring, and a cup too narrow for anything', () => {
  const at = (profile: number[][]) => {
    const boxes = solidBoxes({ parts: [{ id: 'l', shape: 'lathe', profile, material: 'white', solid: true } as ModelPart] }).map(asStructure);
    return { count: boxes.length, hit: (x: number, y: number) => boxes.some((b) => insideStructure(b, [x, y, 0], touch())) };
  };
  const bowl = at([[0, 0], [1, 0], [1, 1], [0.8, 1], [0.8, 0.2], [0, 0.2]]);
  assert.deepEqual([bowl.hit(0, 0.1), bowl.hit(0.9, 0.5), bowl.hit(0, 0.5), bowl.hit(0.7, 0.25)], [true, true, false, false]);
  const ring = at([[0.4, -0.1], [0.5, -0.1], [0.5, 0.1], [0.4, 0.1]]);
  assert.equal(ring.count, 1);
  assert.deepEqual([ring.hit(0.45, 0), ring.hit(0, 0), ring.hit(0.39, 0)], [true, false, false]);
  const cup = at([[0, 0], [0.05, 0], [0.05, 0.1], [0.04, 0.1], [0.04, 0.01], [0, 0.01]]);
  assert.ok(cup.hit(0.001, 0.05), 'closed');
});

test('a wheel\'s group is round across its axle, a stack of tyres across its height', () => {
  const tyre = { id: 'tyre', shape: 'cylinder', radius: 0.3, hole: 0.2, height: 0.2, material: 'white' };
  const axis = (extra: object) => (solidBoxes({ parts: [{ id: 'g', shape: 'group', solid: 'round', parts: [{ ...tyre, ...extra }] } as unknown as ModelPart] })[0].shape as { along: number }).along;
  assert.equal(axis({}), 1);
  assert.equal(axis({ roll: Math.PI / 2 }), 0);
  assert.equal(axis({ pitch: Math.PI / 2 }), 2);
});

test('a plate is solid within its outline: under an arch is open, its legs and its crown are not', () => {
  const arch = { id: 'arch', shape: 'plate', outline: [[-4, 0], [-4, 3], [0, 4], [4, 3], [4, 0], [2, 0], [1.4, 1.4], [0, 2], [-1.4, 1.4], [-2, 0]], thickness: 1, material: 'white', solid: true } as ModelPart;
  const boxes = solidBoxes({ parts: [arch] }), hit = (x: number, y: number) => boxes.some((b) => insideStructure(asStructure(b), [x, y, 0], touch()));
  for (const [x, y] of [[-3, 1], [3, 1], [0, 2.1], [0, 3.9], [2.5, 0.1], [-3.9, 2.9]]) assert.ok(hit(x, y), `stone at ${x}, ${y}`);
  for (const [x, y] of [[0, 1], [0, 1.9], [1.5, 0.5], [-3.5, 3.4], [3.5, 3.4]]) assert.ok(!hit(x, y), `air at ${x}, ${y}`);
});

test('a cone, a jar and a round body take few shapes, and a mirrored one leans the other way', () => {
  const lathe = { id: 'jar', shape: 'lathe', profile: [[0, 0], [1, 0], [1, 2], [0.4, 2.3], [0.4, 3], [0, 3]], material: 'white', solid: true } as ModelPart;
  assert.equal(solidBoxes({ parts: [lathe] }).length, 3);
  const body = { id: 'body', shape: 'loft', at: [2, 0, 0], heading: 0.4, sections: [0, 1, 2, 3, 4].map((z) => ({ z, width: 2, height: 2, round: 1 })), material: 'white', solid: true, mirror: 'x' } as ModelPart;
  const [a, b] = solidBoxes({ parts: [body] });
  near(a.at[0], -b.at[0], 1e-9); near(a.heading!, -b.heading!, 1e-9);
});

test('a whoop flies in a pipe: it lies on the floor inside, and thrown at the wall it stays in; in a chimney pot too', () => {
  const pipe = { id: 'pipe', shape: 'cylinder', at: [40, 3, 40], pitch: Math.PI / 2, radius: 1, hole: 0.8, height: 6, material: 'white', solid: true } as ModelPart;
  const pot = { id: 'pot', shape: 'cylinder', at: [60, 3, 40], radius: 0.22, hole: 0.17, height: 0.5, material: 'white', solid: true } as ModelPart;
  const under = { id: 'under', shape: 'box', at: [60, 2.65, 40], size: [0.7, 0.2, 0.7], material: 'white', solid: true } as ModelPart;
  const w = fieldWorld({ ...TOWN_AIRFIELD, structures: solidBoxes({ parts: [pipe, pot, under] }).map(asStructure), trees: [] });
  const fly = (position: Vec3, velocity: Vec3, seen: (p: Vec3) => void) => {
    const q = new Quadcopter(WHOOP);
    Object.assign(q.state, { position: [...position], velocity: [...velocity], onGround: false });
    for (let i = 0; i < 3 * 240; i++) { q.step(NEUTRAL, 1 / 240, w); seen(q.state.position as Vec3); }
    return q.state.position;
  };
  const within = (p: Vec3) => assert.ok(Math.hypot(p[0] - 40, p[1] - 3) < 0.85, `in the pipe: ${p}`);
  const floor = fly([40, 3, 40], [0, 0, 0], within);
  assert.ok(floor[1] > 2.15 && floor[1] < 2.35, `on its floor at 2.2: ${floor[1]}`);
  for (const v of [[6, 0, 0], [-4, 4, 0], [0, 7, 0]] as Vec3[]) fly([40, 3, 40], v, within);
  // Dropped on top of it, it does not come through.
  fly([40, 4.5, 40], [0, 0, 0], (p) => assert.ok(Math.hypot(p[0] - 40, p[1] - 3) > 0.95, `outside: ${p}`));
  const down = fly([60, 3.6, 40], [0, 0, 0], () => {});
  assert.ok(down[1] > 2.7 && down[1] < 2.9, `at the bottom of the pot: ${down[1]}`);
});
