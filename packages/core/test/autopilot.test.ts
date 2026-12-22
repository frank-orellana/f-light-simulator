import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, findAircraft } from '../src/aircraft.ts';
import { NEUTRAL } from '../src/input.ts';
import { FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { TrainingRunner, type LessonDefinition } from '../src/training.ts';

const FRAME = 1 / 60;

/** Flies an RC trainer from 60 m up at 15 m/s with the given holds; yaw: the player's rudder. */
function fly(holds: LessonDefinition['steps'][number]['autopilot'], seconds: number, yaw = 0, id = 'cadet') {
  const lesson: LessonDefinition = {
    id: 'autopilot-test', track: 'rcPlane', recommendedView: 'ground',
    spawn: { anchor: 'rcStrip', offset: [0, 60, 0], speed: 15 },
    steps: [{ id: 'hold', promptKey: 'hold', autopilot: holds, goal: { kind: 'wait', seconds: 1000 } }],
  };
  const model = createFlightModel(findAircraft(id)!.flight!);
  const session = new FlightSession(TOWN_AIRFIELD, model);
  session.assist = 'acro'; // the autopilot flies on the rescue switch, whatever the player chose
  const runner = new TrainingRunner(lesson, TOWN_AIRFIELD, (x, z) => session.sim.world.heightAt(x, z));
  const spawn = runner.start();
  session.resetTo(spawn.at, spawn.heading, spawn.options);
  const start = model.state.position[1];
  let lowest = Infinity, highest = -Infinity, slowest = Infinity, fastest = 0, steepest = 0;
  for (let t = 0; t < seconds; t += FRAME) {
    const controls = runner.filterControls({ ...NEUTRAL, yaw, throttle: 0 }, model.state, FRAME);
    session.update(FRAME, controls, true);
    runner.update(FRAME, model.state, controls, model.assist);
    const s = model.state;
    assert.equal(s.crashed, false, `crashed at ${t.toFixed(1)} s`);
    if (t > 10) {
      lowest = Math.min(lowest, s.position[1]); highest = Math.max(highest, s.position[1]);
      const v = Math.hypot(...s.velocity);
      slowest = Math.min(slowest, v); fastest = Math.max(fastest, v);
    }
    const right = 2 * (s.orientation[0] * s.orientation[1] + s.orientation[3] * s.orientation[2]);
    steepest = Math.max(steepest, Math.abs(right));
  }
  return { start, lowest, highest, slowest, fastest, steepest };
}

for (const id of ['cadet', 'cadetModel']) test(`the autopilot holds the ${id} level at its height and speed for a minute`, () => {
  const r = fly(['speed', 'height', 'wings'], 60, 0, id);
  assert.ok(r.lowest > r.start - 6 && r.highest < r.start + 6, `height ${r.lowest.toFixed(1)}..${r.highest.toFixed(1)} from ${r.start.toFixed(1)}`);
  assert.ok(r.slowest > 12 && r.fastest < 18, `speed ${r.slowest.toFixed(1)}..${r.fastest.toFixed(1)}`);
});

for (const id of ['cadet', 'cadetModel']) test(`with the player on the ${id}'s rudder, the autopilot still keeps the height`, () => {
  const r = fly(['speed', 'height', 'wings'], 40, 0.6, id);
  assert.ok(r.lowest > r.start - 10 && r.highest < r.start + 10, `height ${r.lowest.toFixed(1)}..${r.highest.toFixed(1)} from ${r.start.toFixed(1)}`);
});
