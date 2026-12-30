// Flies a whole training lesson with the real flight model and hands given by a test, at any assist
// level: proof that the lesson can be passed, and that doing nothing does not pass it.
import assert from 'node:assert/strict';
import type { AssistLevel } from '../src/assist.ts';
import { createFlightModel } from '../src/aircraft.ts';
import type { AircraftState } from '../src/flightModel.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { findLesson } from '../src/lessons.ts';
import { FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { TrainingRunner, type LessonStep, type TrainingSnapshot } from '../src/training.ts';
import { findTutorial, tutorialAircraft } from '../src/tutorials.ts';

const FRAME = 1 / 60;

/** The first step after "all of it, on your own". */
export const firstAlone = (steps: readonly LessonStep[]) => steps.findIndex((s) => s.after?.textKey === 'allYours') + 1;

export interface Moment {
  snap: TrainingSnapshot; step: LessonStep; s: AircraftState; dt: number;
  /** Height above the ground, m, and seconds in this step. */
  height: number; time: number;
  /** The level that flies: any hold in the air levels it as `easy` does. */
  level: AssistLevel;
}
export type Hands = (now: Moment) => Partial<Controls>;

export const lessonAircraft = (id: string) => tutorialAircraft(findTutorial(id)!);

/** Flies the lesson, or from a restart of the step `from`, until it is complete, or for `limit` s, or to the end of the step `until`. */
export function flyLesson(id: string, aircraft: string, assist: AssistLevel, hands: Hands, { limit = 400, until = '', from = '', raises = true } = {}) {
  const whole = findLesson(id)!, lesson = from ? { ...whole, steps: whole.steps.slice(whole.steps.findIndex((s) => s.id === from)) } : whole;
  const { flight } = lessonAircraft(id).find((a) => a.id === aircraft)!;
  const model = createFlightModel(flight!), session = new FlightSession(TOWN_AIRFIELD, model);
  session.assist = assist;
  const ground = (x: number, z: number) => session.sim.world.heightAt(x, z);
  const runner = new TrainingRunner(lesson, TOWN_AIRFIELD, ground), log: string[] = [];
  const alone = firstAlone(lesson.steps);
  let missed = 0, time = 0, stepId = '';
  runner.on((e) => {
    if (e.type === 'spawn_requested') session.resetTo(e.spawn.at, e.spawn.heading, e.spawn.options);
    if (e.type === 'step_completed' && e.stepIndex < alone) missed += runner.snapshot().markers.filter((m) => m.state === 'warning').length;
  });
  const spawn = runner.start();
  session.resetTo(spawn.at, spawn.heading, spawn.options);
  if (from) runner.restartStep();
  for (let t = 0; t < limit && runner.snapshot().phase !== 'lesson_complete'; t += FRAME) {
    const snap = runner.snapshot(), s = model.state;
    if (until && snap.stepId === until && snap.phase === 'step_complete') break;
    if (snap.stepId !== stepId) { stepId = snap.stepId; time = 0; }
    time += FRAME;
    const step = lesson.steps.find((l) => l.id === stepId)!, height = s.position[1] - ground(s.position[0], s.position[2]);
    const line = `${snap.stepId}/${snap.phase}${snap.failKey ? ` ${snap.failKey}` : ''}`;
    if (!log.at(-1)?.startsWith(`${line} at`)) log.push(`${line} at ${s.position.map((v) => v.toFixed(0))} ${Math.hypot(...s.velocity).toFixed(1)} m/s, ${t.toFixed(0)} s`);
    const level = step.autopilot?.length && !s.onGround ? 'easy' : assist;
    const moved = { ...NEUTRAL, ...hands({ snap, step, s, dt: FRAME, height, time, level }) };
    // Put in the air, it waits for the lever: hands that do something raise it to where it hovers.
    if (snap.held && raises) Object.assign(moved, { throttle: model.hoverLever, aux: { collective: model.hoverLever } });
    const controls = runner.filterControls(moved, s, FRAME);
    session.update(FRAME, controls, snap.freeze ? 'still' : true);
    runner.update(FRAME, s, controls, model.assist, model.hoverLever);
  }
  const { phase, attempts, grade, stepId: at } = runner.snapshot();
  return { phase, attempts, grade, at, missed, story: log.join('\n  '), alone };
}

/** Flown to a pass, at once and with no ring missed in the practice; on `acro` only the practice, if `aloneOnAcro` is not set. */
export function assertFlown(id: string, aircraft: string, assist: AssistLevel, hands: Hands, { attempts = 1, aloneOnAcro = false } = {}) {
  const steps = findLesson(id)!.steps, until = assist === 'acro' && !aloneOnAcro ? steps[firstAlone(steps) - 1].id : '';
  const flown = flyLesson(id, aircraft, assist, hands, { until });
  assert.equal(flown.phase, until ? 'step_complete' : 'lesson_complete', flown.story);
  assert.ok(flown.attempts <= attempts, `${flown.attempts} attempts\n  ${flown.story}`);
  assert.equal(flown.missed, 0, `a ring missed in the practice\n  ${flown.story}`);
  if (!until) assert.ok(flown.grade.passed, `${flown.grade.score} %: ${JSON.stringify(flown.grade.breakdown)}\n  ${flown.story}`);
}

/** Nothing touched: not even the practice's last step is reached. */
export function assertNotPassedByWaiting(id: string, aircraft: string, assist: AssistLevel) {
  const flown = flyLesson(id, aircraft, assist, () => ({}), { limit: 180, raises: false });
  assert.notEqual(flown.phase, 'lesson_complete', flown.story);
  assert.ok(findLesson(id)!.steps.findIndex((s) => s.id === flown.at) < flown.alone, `the practice passes with nothing done\n  ${flown.story}`);
}

/** The first step alone waits for the player: with every control let go, nothing falls. */
export function assertAloneWaits(id: string, aircraft: string) {
  const lesson = findLesson(id)!, { flight } = lessonAircraft(id).find((a) => a.id === aircraft)!;
  const model = createFlightModel(flight!), session = new FlightSession(TOWN_AIRFIELD, model), index = firstAlone(lesson.steps);
  const runner = new TrainingRunner({ ...lesson, steps: lesson.steps.slice(index) }, TOWN_AIRFIELD, (x, z) => session.sim.world.heightAt(x, z));
  runner.start();
  const { at, heading, options } = runner.currentCheckpoint();
  session.resetTo(at, heading, options);
  for (let t = 0; t < 10; t += FRAME) {
    session.update(FRAME, NEUTRAL, runner.snapshot().freeze ? 'still' : true);
    runner.update(FRAME, model.state, NEUTRAL, model.assist, model.hoverLever);
    assert.equal(runner.snapshot().failKey, null, `${id}/${lesson.steps[index].id} after ${t.toFixed(1)} s`);
  }
}

/** Only what is flown alone is graded, 100 points in all, and every control handed over is said. */
export function assertPracticeThenAlone(id: string) {
  const { steps } = findLesson(id)!, alone = firstAlone(steps);
  const points = (step: LessonStep) => (step.markers ?? []).reduce((sum, m) => sum + (m.kind === 'path' ? m.weight ?? 0 : 0), 0)
    + ('weight' in step.goal && step.goal.weight !== undefined ? step.goal.weight : step.scoreWeight ?? 10);
  assert.ok(alone > 0 && steps[alone].teleportOnEnter, id);
  steps.forEach((step, i) => {
    assert.equal(points(step) > 0, i >= alone, `${id}/${step.id}: ${points(step)} points`);
    if (i >= alone) { assert.ok(!step.lockControls && !step.autopilot, `${id}/${step.id} is the player's`); return; }
    if (i === 0) return;
    assert.ok(!step.teleportOnEnter && !step.fade, `${id}/${step.id}: the practice is one flight`);
    const held = (k: number) => steps[k].lockControls ?? [];
    if (held(i - 1).some((c) => !held(i).includes(c))) assert.ok(steps[i - 1].after, `${id}/${step.id}: a control comes back unsaid`);
  });
}
