import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ComponentAirplane } from '../src/airplane.ts';
import { CADET } from '../src/aircraft.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import type { Structure } from '../src/map.ts';
import { TOWN_AIRFIELD as TEST_FIELD } from '../src/town.ts';
import type { Vec3 } from '../src/math.ts';
import { FlightSession } from '../src/session.ts';
import { fieldWorld, insideStructure, touch, type World } from '../src/world.ts';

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
