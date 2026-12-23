// The RC airplane's "Your controller" played through with the real flight model: what a player
// does on each step (docs/TRAINING.md, "The screenplay"), so every scene can be finished.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, findAircraft } from '../src/aircraft.ts';
import { rotate, type Quat, type Vec3 } from '../src/math.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { findLesson } from '../src/lessons.ts';
import { FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { TrainingRunner } from '../src/training.ts';

const FRAME = 1 / 60;

/** The player's hands on each step. */
const PLAY: Record<string, Partial<Controls>> = {
  'power-show': { throttle: 1 }, 'power-apply': { throttle: 1 },
  'yaw-show': { yaw: 0.5 }, 'yaw-right': { yaw: 0.5 }, 'yaw-left': { yaw: -0.5 },
  'pitch-show': { pitch: 0.5 }, 'pitch-up': { pitch: 0.5 }, 'pitch-down': { pitch: -0.5 },
  'roll-show': { roll: 0.5 }, 'bank-right': { roll: 0.5 }, 'bank-left': { roll: -0.5 },
  turn: { roll: 0.7, yaw: 0.2 },
  'rc-power': { throttle: 1 }, 'rc-lift': { throttle: 1, pitch: 0.6 },
};

/** Steers to the next ring as a beginner would, a bit of bank and no more; the lesson flies the rest. */
function steer(runner: TrainingRunner, position: Vec3, orientation: Quat): Partial<Controls> {
  const ring = runner.snapshot().markers.find((m) => m.kind === 'gate' && m.state === 'active');
  if (!ring) return {};
  const nose = rotate(orientation, [0, 0, 1]);
  const off = Math.atan2(ring.position[0] - position[0], ring.position[2] - position[2]) - Math.atan2(nose[0], nose[2]);
  return { roll: Math.max(-0.6, Math.min(0.6, 2 * Math.atan2(Math.sin(off), Math.cos(off)))) };
}

test(`rc-plane-controller can be played through on the Cadet, scene by scene, with keys-sized moves`, () => {
  const lesson = findLesson('rc-plane-controller')!;
  const model = createFlightModel(findAircraft('cadet')!.flight!);
  const session = new FlightSession(TOWN_AIRFIELD, model);
  session.assist = 'trainer';
  const runner = new TrainingRunner(lesson, TOWN_AIRFIELD, (x, z) => session.sim.world.heightAt(x, z));
  runner.on((e) => { if (e.type === 'spawn_requested') session.resetTo(e.spawn.at, e.spawn.heading, e.spawn.options); });
  let rings = 0;
  runner.on((e) => { if (e.type === 'gate_passed' && runner.snapshot().stepId === 'rc-rings') rings++; });
  runner.start();
  const seen: string[] = [];
  for (let t = 0; t < 600; t += FRAME) {
    const snap = runner.snapshot();
    if (snap.phase === 'lesson_complete') break;
    if (seen.at(-1) !== snap.stepId) seen.push(snap.stepId);
    if (snap.stepId === 'pause') runner.notePause();
    if (snap.stepId === 'rings' && snap.phase === 'running') { runner.skipStep(); continue; } // steering a course: not scripted
    const hands = snap.phase !== 'running' ? {} : snap.stepId === 'rc-rings' ? steer(runner, model.state.position, model.state.orientation) : PLAY[snap.stepId] ?? {};
    const controls = runner.filterControls({ ...NEUTRAL, ...hands }, model.state, FRAME);
    session.update(FRAME, controls, !snap.freeze);
    runner.update(FRAME, model.state, controls, model.assist);
    assert.notEqual(runner.snapshot().failKey, 'crashed', `crashed on ${snap.stepId}`);
  }
  const snap = runner.snapshot();
  assert.equal(snap.phase, 'lesson_complete', `stuck on ${snap.stepId} after ${seen.join(' → ')}`);
  assert.deepEqual(seen, lesson.steps.map((s) => s.id));
  assert.equal(rings, 3, 'every ring of the RC pilot can be flown');
  assert.ok(snap.grade.passed, `score ${snap.grade.score}`);
  assert.equal(snap.attempts, 1, 'no scene timed out or failed');
});
