import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cadetSpec, WHOOP } from '../src/aircraft.ts';
import { ComponentAirplane } from '../src/airplane.ts';
import type { AssistLevel } from '../src/assist.ts';
import type { AircraftState, FlightModel } from '../src/flightModel.ts';
import { Helicopter } from '../src/helicopter.ts';
import { SPORT_450 } from '../src/helicopters.ts';
import { NEUTRAL } from '../src/input.ts';
import { anchorToWorld, mapAnchor } from '../src/map.ts';
import { fromAxisAngle, type Vec3 } from '../src/math.ts';
import { Quadcopter } from '../src/quadcopter.ts';
import { touch } from '../src/world.ts';
import { WorldGround } from '../src/worldTiles.ts';
import { TOWN_AIRFIELD as map } from '../src/town.ts';
import { CRASH_RESET, FlightSession, OUT_OF_SIGHT_RESET, OUTSIDE_RESET } from '../src/session.ts';

const CADET = cadetSpec();

/** Stays wherever the test puts it. */
class Parked implements FlightModel {
  restHeight() { return 0; }
  state!: AircraftState;
  constructor() { this.reset(map.start); }
  reset(at: Vec3) {
    this.state = {
      position: [...at], velocity: [0, 0, 0], orientation: [0, 0, 0, 1], rates: [0, 0, 0],
      onGround: true, crashed: false,
    };
  }
  step() {}
}

/** Runs the session for some seconds in frames of 1/60 s. */
function run(session: FlightSession, seconds: number, running = true) {
  for (let t = 0; t < seconds - 1e-9; t += 1 / 60) session.update(1 / 60, NEUTRAL, running);
}

test('a crash resets after CRASH_RESET seconds, counting down whole seconds', () => {
  let resets = 0;
  const model = new Parked();
  const session = new FlightSession(map, model, () => resets++);
  model.state.crashed = true;
  run(session, 0.5);
  assert.equal(session.status.resetIn, CRASH_RESET);
  run(session, CRASH_RESET - 1);
  assert.equal(session.status.resetIn, 1);
  run(session, 0.6);
  assert.equal(model.state.crashed, false);
  assert.equal(session.status.resetIn, 0);
  assert.equal(resets, 1);
});

test('a race sets where a crash respawns and how soon', () => {
  const model = new Parked();
  const session = new FlightSession(map, model);
  session.crashDelay = 2;
  session.respawn = () => ({ at: [20, 0, 30], heading: 0 });
  model.state.position = [5, 0, 5];
  model.state.crashed = true;
  run(session, 1.9);
  assert.equal(model.state.crashed, true);
  run(session, 0.2);
  assert.equal(model.state.crashed, false);
  assert.deepEqual([model.state.position[0], model.state.position[2]], [20, 30]);
});

test("the ground where a flight started is kept: its tile may be gone by then, and a race's respawn is elsewhere", () => {
  const model = new Parked(), session = new FlightSession(map, model);
  const ground = { height: -7 };
  session.sim.world.heightAt = (x) => (x === 20 ? 5 : ground.height);
  session.reset();
  assert.equal(session.startGround, -7);
  ground.height = 0;
  run(session, 0.1);
  session.respawn = () => ({ at: [20, 0, 30], heading: 0 });
  session.crashDelay = 0.1;
  model.state.crashed = true;
  run(session, 0.3);
  assert.deepEqual([model.state.position[0], session.startGround], [20, -7]);
});

test('setSolids adds boxes to hit (a race\'s gates) and keeps them over setTrees until a new map', () => {
  const session = new FlightSession(map, new Parked());
  const box = { kind: 'building', surface: 'concrete', x: 0, z: 200, width: 1, length: 1, bottom: 5, top: 6 } as const;
  const out = touch();
  const hit = () => session.sim.world.touchAt([0, 5.5, 200], out).depth > 0;
  assert.equal(hit(), false);
  session.setSolids([box]);
  assert.equal(hit(), true);
  session.setTrees([]);
  assert.equal(hit(), true);
  session.setSolids([]);
  assert.equal(hit(), false);
  session.setSolids([box]);
  session.setMap(map);
  assert.equal(hit(), false);
});

test('a frame whose time is no number passes none: the countdowns go on after it', () => {
  const model = new Parked();
  const session = new FlightSession(map, model);
  for (const [put, left] of [
    [() => { model.state.crashed = true; }, () => session.status.resetIn],
    [() => { model.state.position = [map.perimeter.following + 20, 30, 0]; }, () => session.status.returnIn],
  ] as const) {
    put();
    run(session, 0.5);
    const before = left();
    assert.ok(before > 0);
    for (const bad of [NaN, Infinity, -Infinity]) session.update(bad, NEUTRAL, true);
    assert.equal(left(), before);
    run(session, before + 1);
    assert.equal(left(), 0);
    assert.equal(model.state.crashed, false);
    assert.ok(model.state.position[0] < map.perimeter.following);
  }
});

test('outside the perimeter: flying back cancels, staying out resets', () => {
  const model = new Parked();
  const session = new FlightSession(map, model);
  model.state.position = [map.perimeter.following + 20, 30, 0];
  run(session, 2.5);
  assert.ok(session.status.outside);
  assert.equal(session.status.returnIn, OUTSIDE_RESET - 2);
  model.state.position = [0, 30, 0];
  run(session, 1 / 60);
  assert.equal(session.status.returnIn, 0);
  model.state.position = [0, 30, -map.perimeter.following - 20];
  run(session, OUTSIDE_RESET + 0.1);
  assert.deepEqual(model.state.position, [map.start[0], 0.03, map.start[2]]); // on the strip
  assert.equal(session.status.outside, false);
});

test('from the ground view the flying area is smaller', () => {
  const model = new Parked();
  const session = new FlightSession(map, model);
  model.state.position = [map.perimeter.ground + 20, 30, 0];
  run(session, 0.1);
  assert.equal(session.status.outside, false);
  session.standing = true;
  run(session, 0.1);
  assert.ok(session.status.outside);
});

test('from the ground view: bigger aircraft may go farther, up to the scenery, and for longer', () => {
  const model = new Parked();
  const session = new FlightSession(map, model);
  session.standing = true;
  session.span = 1.4; // a small model: the map's least
  run(session, 0.1);
  assert.equal(session.status.area.x1, map.perimeter.ground);
  session.span = 11; // a full-size aircraft: as far as the scenery goes
  run(session, 0.1);
  assert.equal(session.status.area.x1, map.perimeter.following);
  session.span = 1.4;
  model.state.position = [map.perimeter.ground + 20, 30, 0];
  run(session, 10.1);
  assert.equal(session.status.returnIn, OUT_OF_SIGHT_RESET - 10);
  run(session, OUT_OF_SIGHT_RESET - 10);
  assert.equal(session.status.outside, false); // put back at the start
});

test('a crash outside uses only the crash countdown', () => {
  const model = new Parked();
  const session = new FlightSession(map, model);
  model.state.position = [map.perimeter.following + 20, 0, 0];
  model.state.crashed = true;
  run(session, 1);
  assert.equal(session.status.returnIn, 0);
  assert.ok(session.status.resetIn > 0);
});

test('paused: countdowns stand still', () => {
  const model = new Parked();
  const session = new FlightSession(map, model);
  model.state.crashed = true;
  run(session, 1);
  const left = session.status.resetIn;
  run(session, 30, false);
  assert.equal(session.status.resetIn, left);
  assert.ok(model.state.crashed);
});

test('restart in place: after a crash, where it happened and facing the same way; a manual reset goes to the start', () => {
  let heading = 0;
  class Turned extends Parked {
    override reset(at: Vec3, h = 0) { super.reset(at); heading = h; }
  }
  const model = new Turned();
  const session = new FlightSession(map, model);
  session.restartInPlace = true;
  const crashAt = (x: number, z: number) => Object.assign(model.state, {
    position: [x, 0, z], orientation: fromAxisAngle([0, 1, 0], 1), crashed: true,
  });
  crashAt(30, 50);
  run(session, CRASH_RESET + 0.1);
  assert.deepEqual([model.state.position[0], model.state.position[2]], [30, 50]);
  assert.ok(Math.abs(heading - 1) < 1e-9 && !model.state.crashed);
  session.reset();
  assert.deepEqual([model.state.position[0], model.state.position[2]], [map.start[0], map.start[2]]);
  session.restartInPlace = false;
  crashAt(30, 50);
  run(session, CRASH_RESET + 0.1);
  assert.deepEqual([model.state.position[0], model.state.position[2]], [map.start[0], map.start[2]]);
});

test('restart in place resets to start on inWater or worldSea crashes, but stays on paved streamed surfaces', () => {
  const model = new Parked();
  const session = new FlightSession(map, model);
  session.restartInPlace = true;
  Object.assign(model.state, { position: [30, 0, 50], crashed: true, inWater: true });
  run(session, CRASH_RESET + 0.1);
  assert.deepEqual([model.state.position[0], model.state.position[2]], [map.start[0], map.start[2]]);

  const world = new WorldGround({ lat: 42.1, lon: -70.7, elevation: 0 });
  const seaSession = new FlightSession({ ...map, world }, model);
  seaSession.restartInPlace = true;
  Object.assign(model.state, { position: [30, 0, 50], crashed: true, inWater: false });
  run(seaSession, CRASH_RESET + 0.1);
  assert.deepEqual([model.state.position[0], model.state.position[2]], [map.start[0], map.start[2]]);

  world.setSurface('apron', () => 'asphalt');
  Object.assign(model.state, { position: [30, 0, 50], crashed: true, inWater: false });
  run(seaSession, CRASH_RESET + 0.1);
  assert.deepEqual([model.state.position[0], model.state.position[2]], [30, 50]);
});

test('restart in place under a bridge: on the street under it, not on the deck over it; on a roof, on the roof', () => {
  const model = new Parked();
  const deck = { kind: 'building' as const, x: 30, z: 50, width: 40, length: 40, top: 9, bottom: 7, surface: 'concrete' as const };
  const roof = { kind: 'building' as const, x: 120, z: 50, width: 20, length: 20, top: 12, surface: 'concrete' as const };
  const session = new FlightSession({ ...map, structures: [...map.structures, deck, roof] }, model);
  session.restartInPlace = true;
  const crashAt = (x: number, y: number, z: number) => {
    Object.assign(model.state, { position: [x, y, z], crashed: true });
    run(session, CRASH_RESET + 0.1);
    return model.state.position.map((v) => Math.round(v * 100) / 100);
  };
  assert.deepEqual(crashAt(30, 3, 50), [30, 0, 50]); // flown under the deck
  assert.deepEqual(crashAt(30, 9.2, 50), [30, 9, 50]); // crashed on the deck
  assert.deepEqual(crashAt(120, 12.1, 50), [120, 12, 50]); // on a roof
  assert.deepEqual(crashAt(129.9, 4, 50), [129.9, 12, 50]); // sunk into the roof's edge: inside it is no place to stand
});

test('the assist level: the menu choice holds until the flight mode switch is moved; the last touched wins', () => {
  const model: Parked & { assist?: AssistLevel } = new Parked();
  model.assist = 'acro';
  const session = new FlightSession(map, model);
  session.assist = 'easy';
  const at = (flightMode: number) => session.update(1 / 60, { ...NEUTRAL, aux: { flightMode } }, true);
  at(2); at(2); // a switch left in acro does not override the menu
  assert.equal(model.assist, 'easy');
  assert.equal(session.status.assistBySwitch, false);
  at(1); // moved: sport
  assert.equal(model.assist, 'sport');
  assert.equal(session.status.assistBySwitch, true);
  session.assist = 'trainer'; // picked in the menu again
  at(1);
  assert.equal(model.assist, 'trainer');
  assert.equal(session.status.assistBySwitch, false);
});

test('mapAnchor and anchorToWorld resolve named airfield spots and local offsets', () => {
  const runway = mapAnchor(map, 'mainRunway');
  assert.deepEqual(runway.position, [70, 0, -300]);
  assert.equal(runway.heading, 0);

  const fallback = mapAnchor(map, 'unknown');
  assert.deepEqual(fallback.position, map.start);

  const rotated = { position: [10, 0, 20] as Vec3, heading: Math.PI / 2 }; // facing +x
  const pt = anchorToWorld(rotated, [5, 12, 30], () => 2);
  assert.ok(Math.abs(pt[0] - 40) < 1e-6); // forward 30 along +x
  assert.ok(Math.abs(pt[1] - 14) < 1e-6); // ground 2 + agl 12
  assert.ok(Math.abs(pt[2] - 15) < 1e-6); // right 5 is -z when facing +x
});

test('airborne SpawnOptions starts airplanes, quads and helicopters in flight at height and speed', () => {
  const heading = Math.PI / 2; // facing +x
  const plane = new ComponentAirplane(CADET);
  plane.reset([0, 0, 0], heading, { agl: 30, speed: 14 });
  assert.equal(plane.state.onGround, false);
  assert.equal(plane.state.position[1], 30);
  assert.ok(Math.abs(plane.state.velocity[0] - 14) < 1e-6);
  assert.ok((plane.state.power?.rpm ?? 0) > 1000);

  const quad = new Quadcopter(WHOOP);
  quad.reset([0, 0, 0], 0, { agl: 15, speed: 5 });
  assert.equal(quad.state.onGround, false);
  assert.equal(quad.state.position[1], 15);
  assert.ok(Math.abs(quad.state.velocity[2] - 5) < 1e-6);

  const heli = new Helicopter(SPORT_450);
  heli.reset([0, 0, 0], 0, { agl: 10, speed: 6 });
  assert.equal(heli.state.onGround, false);
  assert.equal(heli.state.position[1], 10);
  assert.ok(Math.abs(heli.state.velocity[2] - 6) < 1e-6);
  assert.ok((heli.state.rotor?.rpm ?? 0) > 0.9);

  const session = new FlightSession(map, plane);
  session.resetTo([70, 0, -300], 0, { agl: 25, speed: 12 });
  assert.equal(plane.state.onGround, false);
  assert.ok(Math.abs(plane.state.position[1] - 25.05) < 1e-6); // runway top 0.05 + 25 agl
});

test('swapAircraft keeps the place, heading, height and speed', () => {
  const session = new FlightSession(map, new ComponentAirplane(CADET));
  const [x, , z] = map.start;
  session.resetTo([x + 40, 0, z + 30], Math.PI / 2, { agl: 25, speed: 18 });
  const ground = session.sim.world.heightAt(x + 40, z + 30);
  const next = new ComponentAirplane(CADET);
  session.swapAircraft(next);
  assert.equal(session.aircraft, next);
  const s = next.state;
  assert.ok(Math.abs(s.position[0] - (x + 40)) < 1e-6 && Math.abs(s.position[2] - (z + 30)) < 1e-6);
  assert.ok(Math.abs(s.position[1] - ground - 25) < 0.5, `height ${s.position[1] - ground}`);
  assert.ok(Math.abs(Math.hypot(...s.velocity) - 18) < 0.5);
  assert.ok(s.velocity[0] > 17, 'flies along the same heading (+x)');
  assert.equal(s.onGround, false);
});

test('swapAircraft puts a crashed aircraft back on the ground where it was', () => {
  const model = new Parked();
  const session = new FlightSession(map, model);
  model.state.crashed = true;
  model.state.position = [map.start[0] + 10, map.start[1] + 5, map.start[2]];
  const next = new Parked();
  session.swapAircraft(next);
  assert.equal(next.state.position[0], map.start[0] + 10);
  assert.equal(next.state.position[1], session.sim.world.heightAt(map.start[0] + 10, map.start[2]));
});

test('an aircraft with its own start (drones) starts and resets there, distance from it', () => {
  const session = new FlightSession(map, new Parked());
  session.startAt = map.spots!.drone;
  session.reset();
  const [x, , z] = map.spots!.drone!.position;
  assert.equal(session.aircraft.state.position[0], x);
  assert.equal(session.aircraft.state.position[2], z);
  assert.equal(session.status.distance, 0);
  session.setMap(map);
  assert.equal(session.startAt, undefined, 'another map clears it');
  assert.equal(session.aircraft.state.position[0], map.start[0]);
});

test('drone starts are clear of buildings and trees', async () => {
  const { MARSHFIELD } = await import('../src/marshfield.ts');
  const { withBuildings } = await import('../src/buildings.ts');
  const { MARSHFIELD_BUILDINGS } = await import('./marshfieldBuildings.ts');
  for (const m of [map, withBuildings(MARSHFIELD, MARSHFIELD_BUILDINGS)]) {
    const [x, , z] = m.spots!.drone!.position;
    for (const s of m.structures) {
      if (s.kind === 'runway' || s.kind === 'taxiway' || s.kind === 'apron') continue;
      assert.ok(Math.hypot(s.x - x, s.z - z) > Math.hypot(s.width, s.length) / 2 + 2, `${m.id}: clear of ${s.kind} at ${s.x}, ${s.z}`);
    }
    for (const t of m.trees) assert.ok(Math.hypot(t.x - x, t.z - z) > 4, `${m.id}: clear of a tree`);
  }
});

test('rescue, held: the easy level flies the aircraft; let go, the chosen level again', () => {
  const model = new ComponentAirplane(CADET);
  const session = new FlightSession(map, model);
  session.assist = 'acro';
  session.update(1 / 60, { ...NEUTRAL, aux: { rescue: 1 } }, true);
  assert.equal(model.assist, 'easy');
  session.update(1 / 60, { ...NEUTRAL, aux: { rescue: 0 } }, true);
  assert.equal(model.assist, 'acro');
});

test('drawn moves by the same amount every frame, whatever the steps in each', () => {
  class Steady extends Parked implements FlightModel {
    override step(_?: unknown, dt = 0) { this.state.position[2] += 15 * dt; }
  }
  const model = new Steady(), session = new FlightSession(map, model);
  model.state.velocity = [0, 0, 15];
  model.state.onGround = false;
  for (const rate of [60, 72, 90, 144]) {
    let before = session.drawn().position[2];
    for (let i = 0; i < 50; i++) {
      session.update(1 / rate, NEUTRAL, true);
      const now = session.drawn().position[2];
      assert.ok(Math.abs(now - before - 15 / rate) < 1e-9, `${rate} Hz, frame ${i}: moved ${now - before} m`);
      before = now;
    }
  }
  // Paused, it stands still; crashed, it is drawn where it lies.
  const still = session.drawn().position[2];
  session.update(1 / 60, NEUTRAL, false);
  assert.equal(session.drawn().position[2], still);
  model.state.crashed = true;
  assert.deepEqual(session.drawn().position, model.state.position);
});

test('a race\'s fly area: leaving it starts its own countdown, and at zero the race puts the pilot back', () => {
  const model = new Parked();
  const session = new FlightSession(map, model);
  let respawns = 0;
  session.respawn = () => { respawns++; return { at: [20, 0, 30], heading: 0 }; };
  session.raceArea = { polygon: [[-40, -40], [40, -40], [40, 40], [-40, 40]], countdown: 5 };
  model.state.position = [30, 10, 30];
  run(session, 1);
  assert.equal(session.status.outside, false);
  model.state.position = [50, 10, 0]; // well inside the flying area, outside the polygon
  run(session, 2.5);
  assert.ok(session.status.outside);
  assert.equal(session.status.returnIn, 3);
  model.state.position = [0, 10, 0];
  run(session, 1 / 60);
  assert.equal(session.status.returnIn, 0);
  model.state.position = [0, 10, 60];
  run(session, 5.1);
  assert.equal(respawns, 1);
  assert.deepEqual([model.state.position[0], model.state.position[2]], [20, 30]);
  assert.deepEqual(session.putBack && [session.putBack.to, session.putBack.why], ['respawn', 'outside']);
  // Without a fly area, the flying area as always.
  session.raceArea = undefined;
  model.state.position = [50, 10, 0];
  run(session, 0.1);
  assert.equal(session.status.outside, false);
});
