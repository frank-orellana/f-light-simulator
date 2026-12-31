import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ComponentAirplane } from '../src/airplane.ts';
import { cadetSpec } from '../src/aircraft.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { treeShown, type Structure } from '../src/map.ts';
import { TOWN_AIRFIELD as TEST_FIELD } from '../src/town.ts';
import type { Vec3 } from '../src/math.ts';
import { FlightSession } from '../src/session.ts';
import { roofLine } from '../src/roofs.ts';
import { fieldWorld, insideStructure, topAt, touch, type World } from '../src/world.ts';

const CADET = cadetSpec();

const field = (...structures: Structure[]) => fieldWorld({ ...TEST_FIELD, structures });
const box = (s: Partial<Structure>): Structure =>
  ({ kind: 'building', x: 0, z: 0, width: 10, length: 10, top: 3, surface: 'concrete', ...s });

const run = (m: ComponentAirplane, c: Partial<Controls>, seconds: number, world: World, each = () => {}) => {
  for (let i = 0; i < seconds * 240; i++) {
    m.step({ ...NEUTRAL, ...c }, 1 / 240, world);
    each();
  }
};
/** The Cadet's centre of gravity above whatever it is parked on. */
const REST = (() => { const m = new ComponentAirplane(CADET); m.reset([0, 0, 0]); return m.state.position[1]; })();
const parkedAt = (at: Vec3) => { const m = new ComponentAirplane(CADET); m.reset(at); return m; };

test('a point in a structure leaves by its top, a kerb, or the nearest side', () => {
  const s = box({});
  const t = touch();
  const out = () => t.normal.map((v) => v + 0); // no -0
  assert.ok(!insideStructure(s, [0, 3.1, 0], t)); // above
  assert.ok(!insideStructure(s, [6, 1, 0], t)); // beside
  assert.ok(insideStructure(s, [0, 2.9, 0], t));
  assert.deepEqual([t.normal, t.surface], [[0, 1, 0], 'concrete']);
  assert.ok(Math.abs(t.depth - 0.1) < 1e-9);
  insideStructure(s, [4.9, 1, 0], t); // just inside the +x wall
  assert.deepEqual(out(), [1, 0, 0]);
  insideStructure(s, [4.99, 2.95, 0], t); // the side is nearer, but a kerb's depth from the top
  assert.deepEqual(out(), [0, 1, 0]);
  // Turned a quarter: its length lies along x, and its +z side faces +x.
  const turned = box({ width: 4, length: 20, heading: Math.PI / 2 });
  assert.ok(insideStructure(turned, [9.9, 1, 0], t));
  assert.ok(Math.abs(t.normal[0] - 1) < 1e-9 && Math.abs(t.normal[2]) < 1e-9);
  assert.ok(!insideStructure(turned, [0, 1, 3], t));
});

test('given where it was outside, a point leaves a box the way it came in, even past its middle', () => {
  const wall = box({ width: 0.3, length: 4, heading: 0.4 }); // thin: a gate's post
  const t = touch();
  const across: Vec3 = [Math.cos(0.4), 0, -Math.sin(0.4)]; // the box's x in world axes
  const at = (u: number, y = 1): Vec3 => [across[0] * u, y, across[2] * u];
  insideStructure(wall, at(0.05), t); // past the middle from -x: the nearest way out is +x
  assert.ok(t.normal[0] * across[0] + t.normal[2] * across[2] > 0.99);
  insideStructure(wall, at(0.05), t, at(-0.4)); // came in from -x: back out there
  assert.ok(t.normal[0] * across[0] + t.normal[2] * across[2] < -0.99);
  assert.ok(Math.abs(t.depth - 0.2) < 1e-9, `${t.depth}`);
  insideStructure(wall, at(0.05, 1), t, at(-0.1, 4)); // came down through the top
  assert.deepEqual(t.normal, [0, 1, 0]);
  insideStructure(wall, at(0.05), t, at(0.05)); // from inside it: the nearest way out again
  assert.ok(t.normal[0] * across[0] + t.normal[2] * across[2] > 0.99);
});

test('a way out into another solid is not taken: a post under its beam, houses wall to wall', () => {
  const t = touch();
  // A kerb's depth below the post's top, but the beam sits on it: out by its side instead.
  const post = box({ width: 0.12, length: 0.3, top: 2 });
  const beam = box({ width: 2, length: 0.3, bottom: 2, top: 2.12 });
  field(post, beam).touchAt([0.03, 1.97, 0], t, [-0.2, 1.97, 0]);
  assert.deepEqual(t.normal.map((v) => v + 0), [-1, 0, 0]);
  // Near the shared wall the nearest way out is into the neighbour: out by the roof instead.
  field(box({ x: -5 }), box({ x: 5 })).touchAt([-0.05, 2.5, 0], t);
  assert.deepEqual(t.normal, [0, 1, 0]);
  assert.ok(Math.abs(t.depth - 0.5) < 1e-9);
});

test('a slot under a solid is filled: nothing gets in between it and the ground', () => {
  const wall = (s: Partial<Structure>) => field(box({ width: 0.6, length: 1.2, top: 0.78, bottom: 0.08, ...s }));
  const t = touch();
  for (const s of [{}, { heading: 0.4 }, { shape: { along: 1, round: true, ends: [{ at: [0, 0], half: [0.3, 0.6] }, { at: [0, 0], half: [0.3, 0.6] }] } } as const]) {
    wall(s).touchAt([0.27, 0.04, 0], t);
    assert.ok(t.depth > 0 && Math.abs(t.normal[1]) < 1e-9, `out by the side: ${t.normal}`);
  }
  // One that stands right on the ground has no way out by its underside either (a drone's nose at its foot was held down).
  for (const bottom of [0, -0.02]) {
    wall({ bottom }).touchAt([0.2, 0.004, 0], t);
    assert.ok(t.depth > 0 && Math.abs(t.normal[1]) < 1e-9, `standing at ${bottom}, out by the side: ${t.normal}`);
  }
  // A real way under stays open.
  wall({ bottom: 0.3 }).touchAt([0.27, 0.2, 0], t);
  assert.ok(t.depth <= 0);
});

test('the highest top counts as the height, but a bridge is not the ground under it', () => {
  const world = field(box({ bottom: 2, top: 2.5 }));
  assert.equal(world.heightAt(0, 0), 2.5);
  assert.equal(world.heightAt(20, 0), 0);
  const m = parkedAt([0, 0, 0]);
  const y = m.state.position[1];
  run(m, {}, 2, world);
  assert.ok(m.state.onGround && !m.state.crashed);
  assert.ok(Math.abs(m.state.position[1] - y) < 0.002);
});

test('landing on a raised platform rolls out on top of it', () => {
  const world = field(box({ z: 25, width: 12, length: 60, top: 1 }));
  const m = new ComponentAirplane(CADET);
  Object.assign(m.state, { position: [0, 1.5, 2], velocity: [0, -1, 12], onGround: false });
  run(m, {}, 4, world);
  assert.ok(m.state.onGround && !m.state.crashed);
  assert.ok(Math.abs(m.state.position[1] - (1 + REST)) < 0.01, `height ${m.state.position[1]}`);
});

test('wheels roll up a kerb onto the runway', () => {
  const world = field(box({ kind: 'runway', z: 50, width: 8, length: 90, top: 0.05, surface: 'asphalt' }));
  const m = parkedAt([0, 0, 0]);
  run(m, { throttle: 0.4 }, 4, world);
  assert.ok(m.state.onGround && !m.state.crashed);
  assert.ok(m.state.position[2] > 10, `rolled to ${m.state.position[2]}`);
  assert.ok(Math.abs(m.state.position[1] - (0.05 + REST)) < 0.01, `height ${m.state.position[1]}`);
});

test('flying into a wall is a crash, and does not lift the aircraft onto the roof', () => {
  const world = field(box({ z: 30, top: 6 }));
  const m = new ComponentAirplane(CADET);
  Object.assign(m.state, { position: [0, 2, 0], velocity: [0, 0, 14], onGround: false });
  let highest = 0;
  run(m, { throttle: 0.6 }, 4, world, () => { highest = Math.max(highest, m.state.position[1]); });
  assert.ok(m.state.crashed);
  assert.ok(highest < 4, `rose to ${highest}`);
  const z = m.state.position[2];
  assert.ok(z > 22 && z < 26, `stopped at ${z}`); // at the wall (z 25), not short of it or through it
});

test('a session starts on the roof when the start is on one', () => {
  const map = { ...TEST_FIELD, start: [0, 0, 0] as Vec3, structures: [box({ top: 6, length: 30 })] };
  const session = new FlightSession(map, new ComponentAirplane(CADET));
  const s = session.aircraft.state;
  assert.ok(Math.abs(s.position[1] - (6 + REST)) < 1e-9);
  session.update(2, NEUTRAL, true);
  assert.ok(s.onGround && !s.crashed);
  assert.ok(Math.abs(session.aircraft.state.position[1] - (6 + REST)) < 0.002);
});

test('wheels coast further on asphalt than on grass', () => {
  const coast = (world: World) => {
    const m = parkedAt([0, 0, 0]);
    m.state.velocity[2] = 6;
    run(m, {}, 3, world);
    return m.state.position[2];
  };
  const grass = coast(field());
  const asphalt = coast(field(box({ kind: 'runway', z: 50, width: 8, length: 120, top: 0.0001, surface: 'asphalt' })));
  assert.ok(asphalt > grass + 0.5, `asphalt ${asphalt}, grass ${grass}`);
});

test('a pitched roof: highest along its ridge, its slope tilts the way out', () => {
  const house = box({ width: 8, length: 12, top: 4, ridge: 7 }); // ridge along z
  const world = field(house);
  assert.equal(world.heightAt(0, 0), 7);
  assert.equal(world.heightAt(2, 0), 5.5);
  assert.equal(world.heightAt(-3.99, 5), 4 + 3 * 0.01 / 4);
  const t = touch();
  assert.ok(!insideStructure(house, [2, 5.6, 0], t)); // above the slope
  assert.ok(insideStructure(house, [2, 5.4, 0], t));
  const k = 3 / 4; // slope
  assert.ok(Math.abs(t.normal[0] - k / Math.hypot(1, k)) < 1e-9 && Math.abs(t.normal[1] - 1 / Math.hypot(1, k)) < 1e-9);
  assert.ok(Math.abs(t.depth - 0.1 / Math.hypot(1, k)) < 1e-9);
  insideStructure(house, [-2, 5.4, 0], t); // the other slope leans the other way
  assert.ok(t.normal[0] < 0);
});

test('a steep roof is no place to park: the wing on the high side hits it', () => {
  const world = field(box({ width: 8, length: 12, top: 4, ridge: 7 }));
  const m = parkedAt([2, 5.5, 0]);
  run(m, {}, 2, world);
  assert.ok(m.state.crashed);
});

test('a gentle hangar roof can be landed on, along its ridge', () => {
  const world = field(box({ kind: 'hangar', width: 20, length: 60, top: 6, ridge: 8.2 })); // 12.4°
  const m = new ComponentAirplane(CADET);
  Object.assign(m.state, { position: [0, 8.8, -25], velocity: [0, -0.8, 11], onGround: false });
  run(m, {}, 2, world);
  assert.ok(m.state.onGround && !m.state.crashed);
  assert.ok(Math.abs(m.state.position[1] - (8.2 + REST)) < 0.05, `height ${m.state.position[1]}`);
  // Main wheels either side of the ridge: it drifts down one slope as it rolls, as it would.
});

test('a lean-to and an arch are solid as they are drawn: every face at its height, pushing out along its normal', () => {
  const t = touch(), heading = 0.6, cos = Math.cos(heading), sin = Math.sin(heading);
  for (const roof of [undefined, 'lean', 'round'] as const) {
    for (const [width, top, ridge] of [[12, 3, 4], [12, 1, 6.9]]) {
      const s = box({ width, length: 20, top, ridge, roof, heading, x: 5, z: -3 }), line = roofLine(roof, width, ridge - top);
      assert.deepEqual([line[0][0], line.at(-1)![0]], [-width / 2, width / 2]);
      assert.ok(Math.abs(Math.max(...line.map((p) => p[1])) - (ridge - top)) < 1e-9);
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]], long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const across = (a[0] + b[0]) / 2, y = top + (a[1] + b[1]) / 2, x = s.x + across * cos, z = s.z - across * sin;
        assert.ok(Math.abs(topAt(s, x, z) - y) < 1e-9, `${roof}: ${topAt(s, x, z)}, not ${y}`);
        assert.ok(insideStructure(s, [x, y - 0.03, z], t, [x, y + 1, z]));
        const [nx, ny] = [-(b[1] - a[1]) / long, (b[0] - a[0]) / long]; // the face's own, up
        assert.ok(Math.hypot(t.normal[0] - nx * cos, t.normal[1] - ny, t.normal[2] + nx * sin) < 1e-9);
        assert.ok(Math.abs(t.depth - 0.03 * ny) < 1e-9);
      }
    }
  }
  // The high wall of a lean-to is one, and there is nothing over the low one.
  const lean = box({ width: 8, top: 3, ridge: 5, roof: 'lean' });
  assert.ok(insideStructure(lean, [3.9, 4.8, 0], t, [4.5, 4.8, 0]));
  assert.ok(t.normal[0] > 0.99);
  assert.ok(!insideStructure(lean, [-3.9, 3.2, 0], t));
});

test('flying into a tree is a crash; over it is not', () => {
  const tree = [{ x: 0, z: 30, height: 10 }];
  const world = fieldWorld({ ...TEST_FIELD, structures: [], trees: [] }, tree);
  for (const [y, crash] of [[5, true], [14, false]] as const) {
    const m = new ComponentAirplane(CADET);
    Object.assign(m.state, { position: [0, y, 0], velocity: [0, 0, 14], onGround: false });
    run(m, { throttle: 0.6 }, 3, world);
    assert.equal(m.state.crashed, crash, `at ${y} m`);
  }
});

test('the trees shown far away at a lower detail are a steady share, the same each time', () => {
  const shown = (share: number) => Array.from({ length: 2000 }, (_, i) => treeShown(i, share));
  const half = shown(0.5).filter(Boolean).length;
  assert.ok(half > 900 && half < 1100, `${half}`);
  assert.deepEqual(shown(0.5), shown(0.5));
  assert.ok(shown(1).every(Boolean));
});
