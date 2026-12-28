// Every track's "Your controller" played through with the real flight model: what a player
// does on each step (docs/TRAINING.md, "The screenplay"), so every scene can be finished.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel } from '../src/aircraft.ts';
import { rotate } from '../src/math.ts';
import type { AircraftState } from '../src/flightModel.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { findLesson } from '../src/lessons.ts';
import { FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { TrainingRunner } from '../src/training.ts';
import { TUTORIALS, TUTORIAL_TRACK_IDS, tutorialAircraft } from '../src/tutorials.ts';

const FRAME = 1 / 60;

/** The player's hands on each step. */
const PLAY: Record<string, Partial<Controls>> = {
  'power-show': { throttle: 1 }, 'power-apply': { throttle: 1 },
  'yaw-show': { yaw: 0.5 }, 'yaw-right': { yaw: 0.5 }, 'yaw-left': { yaw: -0.5 },
  'pitch-show': { pitch: 0.5 }, 'pitch-up': { pitch: 0.5 }, 'pitch-down': { pitch: -0.5 },
  'roll-show': { roll: 0.5 }, 'bank-right': { roll: 0.5 }, 'bank-left': { roll: -0.5 },
  turn: { roll: 0.7, yaw: 0.2 },
  'rc-power': { throttle: 1 }, 'rc-lift': { throttle: 1, pitch: 0.6 },
  'cockpit-power': { throttle: 1 }, 'cockpit-lift': { throttle: 1, pitch: 0.3 },
  'lift-show': { throttle: 0.7 }, 'lift-apply': { throttle: 0.7 }, 'pilot-lift': { throttle: 0.7 }, 'set-down': { throttle: 0.3 },
  'tilt-forward': { pitch: -0.5 }, 'tilt-back': { pitch: 0.5 },
  'slide-right': { roll: 0.5 }, 'slide-left': { roll: -0.5 },
};

/**
 * Steers to the next ring as a beginner would, a bit of stick and no more: an airplane banks (and
 * climbs or dives a little), a helicopter or a drone turns its nose and leans forward.
 */
function steer(runner: TrainingRunner, rotor: boolean, { position, orientation, velocity }: AircraftState): Partial<Controls> {
  const ring = runner.snapshot().markers.find((m) => m.kind === 'gate' && m.state === 'active');
  if (!ring) return {};
  const nose = rotate(orientation, [0, 0, 1]);
  const [x, y, z] = ring.position, away = Math.hypot(x - position[0], z - position[2]);
  const turn = Math.atan2(x - position[0], z - position[2]) - Math.atan2(nose[0], nose[2]);
  const off = Math.max(-0.6, Math.min(0.6, 2 * Math.atan2(Math.sin(turn), Math.cos(turn))));
  if (rotor) return { yaw: off, pitch: -0.4 };
  const climb = Math.atan2(y - position[1], away) - Math.asin(velocity[1] / Math.max(1, Math.hypot(...velocity)));
  return { roll: off, pitch: Math.max(-0.4, Math.min(0.4, 2 * climb)) };
}

const TRACKS = TUTORIALS.filter(({ id }) => id.endsWith('-controller'));
test('every track opens with one', () => assert.equal(TRACKS.length, TUTORIAL_TRACK_IDS.length));

for (const headset of [true, false]) for (const tutorial of TRACKS) for (const { id: aircraft, flight } of tutorialAircraft(tutorial)) {
  const { id, track } = tutorial;
  test(`${id} can be played through on the ${aircraft}, ${headset ? 'in a headset' : 'on a screen'}, scene by scene, with keys-sized moves`, () => {
    const lesson = findLesson(id)!;
    const model = createFlightModel(flight!);
    const session = new FlightSession(TOWN_AIRFIELD, model);
    session.assist = 'trainer';
    const runner = new TrainingRunner(lesson, TOWN_AIRFIELD, (x, z) => session.sim.world.heightAt(x, z));
    runner.setHeadset(headset);
    runner.on((e) => { if (e.type === 'spawn_requested') session.resetTo(e.spawn.at, e.spawn.heading, e.spawn.options); });
    let rings = 0;
    runner.on((e) => { if (e.type === 'gate_passed') rings++; });
    session.resetTo(...(({ at, heading, options }) => [at, heading, options] as const)(runner.start()));
    const seen: string[] = [];
    for (let t = 0; t < 600; t += FRAME) {
      const snap = runner.snapshot();
      if (snap.phase === 'lesson_complete') break;
      if (seen.at(-1) !== snap.stepId) seen.push(snap.stepId);
      if (snap.stepId === 'pause') runner.notePause();
      const hands = snap.phase !== 'running' ? {} : snap.stepId.endsWith('rings') ? steer(runner, track === 'rcHeli' || track === 'realHeli' || track === 'fpvDrone', model.state) : PLAY[snap.stepId] ?? {};
      const controls = runner.filterControls({ ...NEUTRAL, ...hands }, model.state, FRAME);
      session.update(FRAME, controls, !snap.freeze);
      runner.update(FRAME, model.state, controls, model.assist);
      assert.notEqual(runner.snapshot().failKey, 'crashed', `crashed on ${snap.stepId}`);
    }
    const snap = runner.snapshot();
    assert.equal(snap.phase, 'lesson_complete', `stuck on ${snap.stepId} after ${seen.join(' → ')}`);
    assert.deepEqual(seen, lesson.steps.filter((s) => headset || !s.headsetOnly).map((s) => s.id));
    const all = lesson.steps.reduce((sum, s) => sum + (s.goal.kind === 'gateSequence' ? s.goal.gates.length : 0), 0);
    assert.equal(rings, all, 'every ring can be flown');
    assert.ok(snap.grade.passed, `score ${snap.grade.score}`);
    assert.equal(snap.attempts, 1, 'no scene timed out or failed');
  });
}

test('where pause is: a step in the headset, only told on a screen, and never twice', () => {
  const runner = new TrainingRunner(findLesson('rc-plane-controller')!, TOWN_AIRFIELD, () => 0);
  const told: string[] = [];
  runner.on((e) => { if (e.type === 'step_left_out') told.push(e.stepId); });
  runner.start();
  const now = () => runner.snapshot().stepId;
  runner.skipStep(); // hello
  assert.deepEqual([now(), told], ['power-show', ['pause']]);
  assert.equal(runner.snapshot().stepIndex, 2, 'the steps keep their numbers: saved progress stands');
  // Into the headset before moving on: it is shown there. Out of it: on with the lesson.
  runner.setHeadset(true);
  assert.equal(now(), 'pause');
  runner.setHeadset(false);
  assert.deepEqual([now(), told.length], ['power-show', 2]);
  runner.setHeadset(true);
  runner.skipStep();
  assert.equal(now(), 'power-show');
  runner.setHeadset(false);
  runner.setHeadset(true);
  assert.equal(now(), 'power-show', 'seen in the headset already');
  // Further on, going in or out changes nothing.
  runner.skipStep();
  runner.setHeadset(false);
  runner.setHeadset(true);
  assert.equal(now(), 'power-apply');
});
