// A start picked where an RC aircraft can't stand or take off is one in the air (flyingStart.ts), flown here with the aircraft themselves.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AIRCRAFT, createFlightModel, findAircraft, isFlyable } from '../src/aircraft.ts';
import { flyingStart } from '../src/flyingStart.ts';
import { NEUTRAL } from '../src/input.ts';
import type { MapAnchor } from '../src/map.ts';
import { setVec, type Vec3 } from '../src/math.ts';
import { FlightSession } from '../src/session.ts';
import { startKindOf, startsAnywhere } from '../src/starts.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { FLAT_WORLD, type World } from '../src/world.ts';

/** Ground with this height everywhere; solid: what else is in the way. */
const ground = (height: (x: number, z: number) => number, solid?: (p: Vec3) => boolean): World => ({
  ...FLAT_WORLD,
  heightAt: height,
  touchAt: ([x, y, z], out) => {
    const h = height(x, z), dx = (height(x + 0.01, z) - h) * 100, dz = (height(x, z + 0.01) - h) * 100, n = Math.hypot(dx, 1, dz);
    out.depth = (h - y) / n;
    setVec(out.normal, -dx / n, 1 / n, -dz / n);
    out.surface = 'grass';
    if (solid?.([x, y, z])) { out.depth = 0.2; out.surface = 'tree'; }
    return out;
  },
});
/** Up towards +z. */
const slope = (degrees: number) => ground((_, z) => z * Math.tan((degrees * Math.PI) / 180));
const start = (heading = 0): MapAnchor => ({ position: [0, 0, 0], heading });
const RC = AIRCRAFT.filter((a) => isFlyable(a) && startsAnywhere(startKindOf(a)));
const from = (id: string, world: World, heading = 0) => {
  const spec = findAircraft(id)!;
  return flyingStart(createFlightModel(spec.flight!), world, startKindOf(spec), start(heading));
};

test('on level ground and an easy slope every RC aircraft starts on the ground', () => {
  assert.ok(RC.length >= 5);
  for (const { id } of RC) for (const across of [0, Math.PI / 2]) for (const degrees of [0, 5, 10]) {
    assert.equal(from(id, slope(degrees), across), undefined, `${id}, ${degrees}°`);
  }
});

test('on a hillside every RC aircraft starts in the air: an airplane flying, what hovers standing still', () => {
  for (const { id } of RC) for (const heading of [0, Math.PI / 2, Math.PI]) {
    const { spawn } = from(id, slope(38), heading)!, plane = startKindOf(findAircraft(id)!) === 'rcAirplane';
    assert.ok(spawn!.agl! >= (plane ? 30 : 3), id);
    assert.equal(!!spawn!.speed, plane, id);
  }
});

test('an airplane heads as chosen, or turns away from the hill before it', () => {
  assert.equal(from('cadet', slope(38), Math.PI)!.heading, Math.PI); // downhill
  assert.equal(from('cadet', slope(38), Math.PI / 2)!.heading, Math.PI / 2); // along it
  assert.ok(Math.cos(from('cadet', slope(38), 0)!.heading) <= 1e-9); // uphill: no longer
});

test('a narrow deck high up is a place to start; among trees all round an airplane has no way out, a drone rises', () => {
  const deck = ground((x) => (Math.abs(x) < 4 ? 50 : 0), ([x, y]) => Math.abs(x) > 3.5 && Math.abs(x) < 4 && y > 50 && y < 51);
  for (const heading of [0, Math.PI / 2]) assert.equal(from('cadet', deck, heading), undefined);
  const wood = ground(() => 0, ([x, y, z]) => Math.hypot(x, z) > 5 && y > 0 && y < 20);
  assert.ok(from('cadet', wood)!.spawn!.agl! >= 30);
  assert.equal(from('racer', wood), undefined);
});

test('the airplane put there flies on with its sticks let go, and what hovers waits for its lever', () => {
  for (const { id, flight } of RC) for (const heading of [0, Math.PI / 2, Math.PI]) {
    const model = createFlightModel(flight!), session = new FlightSession(TOWN_AIRFIELD, model), kind = startKindOf(findAircraft(id)!);
    session.sim.world = slope(38);
    session.startAt = flyingStart(model, session.sim.world, kind, start(heading));
    session.reset();
    const at = [...model.state.position], fly = (seconds: number, power: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) session.update(1 / 60, { ...NEUTRAL, throttle: power, aux: { collective: power } }, true);
    };
    fly(kind === 'rcAirplane' ? 4 : 10, 0);
    assert.equal(model.state.crashed, false, id);
    if (kind === 'rcAirplane') continue;
    assert.deepEqual(model.state.position, at, `${id} waits`);
    fly(2, Math.min(1, model.hoverLever! * 1.3));
    assert.ok(model.state.position[1] > at[1], `${id} rises`);
  }
});
