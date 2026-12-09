import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AircraftState, FlightModel } from '../src/flightModel.ts';
import { fromAxisAngle, type Vec3 } from '../src/math.ts';
import { NEUTRAL } from '../src/input.ts';
import type { AssistLevel } from '../src/assist.ts';
import { TOWN_AIRFIELD as map } from '../src/town.ts';
import { CRASH_RESET, FlightSession, OUT_OF_SIGHT_RESET, OUTSIDE_RESET } from '../src/session.ts';

/** Stays wherever the test puts it. */
class Parked implements FlightModel {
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
  assert.equal(session.status.perimeter, map.perimeter.ground);
  session.span = 11; // a full-size aircraft: as far as the scenery goes
  run(session, 0.1);
  assert.equal(session.status.perimeter, map.perimeter.following);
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
    reset(at: Vec3, h = 0) { super.reset(at); heading = h; }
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
