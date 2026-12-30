// An air start of a drone or helicopter waits for the throttle or collective instead of falling.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASSIST_LEVELS, type AssistLevel } from '../src/assist.ts';
import { createFlightModel } from '../src/aircraft.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { LESSONS, findLesson } from '../src/lessons.ts';
import { FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { TrainingRunner } from '../src/training.ts';
import { lessonAircraft } from './lessonFlight.ts';

const FRAME = 1 / 60;
const lever = (at: number): Controls => ({ ...NEUTRAL, throttle: at, aux: { collective: at } });

/** The lesson from its step `index` on, just put at that step's checkpoint, as after "Restart step". */
function startAt(lessonId: string, index: number, aircraft: string, assist: AssistLevel) {
  const lesson = findLesson(lessonId)!, model = createFlightModel(lessonAircraft(lessonId).find((a) => a.id === aircraft)!.flight!);
  const session = new FlightSession(TOWN_AIRFIELD, model);
  session.assist = assist;
  const runner = new TrainingRunner({ ...lesson, steps: lesson.steps.slice(index) }, TOWN_AIRFIELD, (x, z) => session.sim.world.heightAt(x, z));
  runner.on((e) => { if (e.type === 'spawn_requested') session.resetTo(e.spawn.at, e.spawn.heading, e.spawn.options); });
  runner.start();
  runner.restartStep();
  const frame = (sticks: Controls) => {
    const controls = runner.filterControls(sticks, model.state, FRAME);
    session.update(FRAME, controls, runner.snapshot().freeze ? 'still' : true);
    return runner.update(FRAME, model.state, controls, model.assist, model.hoverLever);
  };
  return { runner, model, frame };
}

const HOVERS = ['fpvDrone', 'rcHeli', 'realHeli'];
for (const lesson of LESSONS) lesson.steps.forEach((step, index) => {
  if (!step.checkpoint) return;
  const air = (step.checkpoint.offset?.[1] ?? 0) > 0, hovers = HOVERS.includes(lesson.track);
  const locked = step.lockControls?.some((c) => c === 'throttle' || c === 'collective') || step.autopilot?.includes('hover');
  if (!hovers || !air || step.freeze) {
    test(`${lesson.id}/${step.id} does not wait`, () => {
      const { runner } = startAt(lesson.id, index, lessonAircraft(lesson.id)[0].id, 'trainer');
      assert.equal(runner.snapshot().held, false);
    });
    return;
  }
  if (locked) return;
  const levels = lesson.requireAssist ? [lesson.requireAssist] : ASSIST_LEVELS;
  for (const { id: aircraft } of lessonAircraft(lesson.id)) for (const level of levels) test(`${lesson.id}/${step.id} waits in the air for the ${aircraft}'s lever on ${level}`, () => {
    const { model, frame } = startAt(lesson.id, index, aircraft, level);
    const from = [...model.state.position], speed = [...model.state.velocity];
    let snap = frame(lever(0));
    for (let t = 0; t < 6; t += FRAME) snap = frame(lever(0));
    assert.deepEqual([...model.state.position], from);
    assert.equal(snap.banner, 'raiseToFly');
    assert.equal(snap.controlHint?.direction, 1);
    // Up slowly, as a player does: from one frame to the next neither place nor speed jumps.
    let at = 0;
    for (let t = 0; t < 3; t += FRAME) {
      const p = [...model.state.position], v = [...model.state.velocity];
      at = Math.min(at + 0.4 * FRAME, model.hoverLever!);
      const waited = snap.held;
      snap = frame(lever(at));
      if (waited) assert.deepEqual(v, speed, 'the start speed is kept');
      const moved = Math.hypot(...model.state.position.map((x, i) => x - p[i])), sped = Math.hypot(...model.state.velocity.map((x, i) => x - v[i]));
      assert.ok(moved <= (Math.hypot(...v) + 1) * FRAME * 1.5, `moved ${moved} m in a frame`);
      assert.ok(sped < 0.5, `${sped} m/s in a frame`);
    }
    assert.equal(snap.held, false);
    assert.ok(model.state.position[1] > from[1] - 3, `fell ${from[1] - model.state.position[1]} m`);
  });
});

test('an air start with the lever already at the hover goes on at once, and shows nothing', () => {
  const steps = findLesson('fpv-drone-landing')!.steps, index = steps.findIndex((s) => s.id === 'approach');
  const { model, frame } = startAt('fpv-drone-landing', index, lessonAircraft('fpv-drone-landing')[0].id, 'trainer');
  const snap = frame(lever(model.hoverLever!));
  assert.equal(snap.held, false);
  assert.notEqual(snap.banner, 'raiseToFly');
});
