// The RC airplane lessons after "How to fly", flown through with the real flight model by a careful
// beginner: practice one thing at a time with the rest held, then all of it alone, which is graded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASSIST_LEVELS } from '../src/assist.ts';
import { createFlightModel } from '../src/aircraft.ts';
import type { AircraftState } from '../src/flightModel.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { findLesson } from '../src/lessons.ts';
import { rotate } from '../src/math.ts';
import { FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { TrainingRunner, type LessonStep, type TrainingSnapshot } from '../src/training.ts';
import { findTutorial, tutorialAircraft } from '../src/tutorials.ts';
import { flyLesson } from './lessonFlight.ts';

const FRAME = 1 / 60;
const LESSONS = ['rc-plane-controls', 'rc-plane-takeoff', 'rc-plane-turns', 'rc-plane-landing'];
const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));

/** The first step after "all of it, on your own". */
const firstAlone = (steps: readonly LessonStep[]) => steps.findIndex((s) => s.after?.textKey === 'allYours') + 1;

/** What the player does now: flies at what the step shows, no better than someone learning. */
function hands(snap: TrainingSnapshot, s: AircraftState, height: number): Partial<Controls> {
  const [x, y, z] = s.position, nose = rotate(s.orientation, [0, 0, 1]);
  const speed = Math.hypot(...s.velocity), step = snap.stepId;
  const aim = snap.markers.find((m) => (m.kind === 'gate' && m.state === 'active') || m.kind === 'orb')?.position;
  const off = (tx: number, tz: number) => {
    const turn = Math.atan2(tx - x, tz - z) - Math.atan2(nose[0], nose[2]);
    return Math.atan2(Math.sin(turn), Math.cos(turn));
  };
  /** Climb or dive towards a height, m above. */
  const climb = (up: number, away: number) => clamp(2 * (Math.atan2(up, away) - Math.asin(s.velocity[1] / Math.max(1, speed))), 0.4);
  const cruise = Math.max(0, Math.min(1, 0.6 + 0.1 * (14 - speed)));
  if (step === 'roll-ahead') return { throttle: speed < 3.5 ? 0.35 : 0.1 };
  if (step === 'steer' || step === 'taxi-gates-rc') return { yaw: aim ? clamp(2 * off(aim[0], aim[2]), 1) : 0, throttle: speed < 3 ? 0.35 : 0.1 };
  if (step.startsWith('stop-in-box')) return { yaw: clamp(2 * off(0, z + 12), 1), throttle: z < 25 && speed < 2 ? 0.25 : 0 };
  if (step === 'roll-out') return { throttle: 1 };
  if (step === 'liftoff' || step === 'climb-gates') return { throttle: 1, pitch: 0.4 };
  if (step === 'solo-takeoff') return s.onGround
    ? { throttle: 1, yaw: clamp(2 * off(0, z + 25), 0.6), pitch: speed > 9 ? 0.4 : 0 }
    : { throttle: 0.85, roll: aim ? clamp(2 * off(aim[0], aim[2]), 0.5) : 0, pitch: aim ? climb(aim[1] - y, Math.hypot(aim[0] - x, aim[2] - z)) : 0.3 };
  if (step === 'level-out') return { throttle: 1 };
  if (step === 'power-back') return { throttle: 0.5 };
  if (step === 'solo-level') return { throttle: height < 25 ? 1 : 0.5, pitch: climb(28 - height, 60), roll: clamp(2 * off(0, z + 100), 0.4) };
  if (step === 'descend') return { throttle: aim && height > aim[1] + (aim[2] - z) * -0.02 ? 0.15 : 0.6 };
  if (step === 'cut-power') return { throttle: 0 };
  if (step === 'flare' || step === 'touchdown') return { throttle: 0, roll: clamp(2 * off(0, z + 40), 0.4), pitch: s.onGround ? 0 : climb(height < 2.5 ? -1 : -8, 60) };
  if (step === 'approach-gates' && aim) return { throttle: speed < 11 ? 0.5 : 0, roll: clamp(2 * off(aim[0], aim[2]), 0.4), pitch: climb(aim[1] - y, Math.hypot(aim[0] - x, aim[2] - z)) };
  return aim ? { throttle: cruise, roll: clamp(2 * off(aim[0], aim[2]), 0.8), pitch: climb(aim[1] - y, Math.hypot(aim[0] - x, aim[2] - z)) } : { throttle: cruise };
}

for (const id of LESSONS) for (const level of ASSIST_LEVELS) for (const { id: aircraft, flight } of tutorialAircraft(findTutorial(id)!)) {
  test(`${id} can be flown through on the ${aircraft} on ${level}`, () => {
    const lesson = findLesson(id)!, model = createFlightModel(flight!), session = new FlightSession(TOWN_AIRFIELD, model);
    session.assist = level;
    const ground = (x: number, z: number) => session.sim.world.heightAt(x, z);
    const runner = new TrainingRunner(lesson, TOWN_AIRFIELD, ground);
    runner.on((e) => { if (e.type === 'spawn_requested') session.resetTo(e.spawn.at, e.spawn.heading, e.spawn.options); });
    const spawn = runner.start();
    session.resetTo(spawn.at, spawn.heading, spawn.options);
    const log: string[] = [];
    // Acro has nothing to level it: flying alone there takes a pilot. The practice works at every level.
    const alone = firstAlone(lesson.steps), last = level === 'acro' ? lesson.steps[alone - 1].id : undefined;
    let missed = 0;
    runner.on((e) => { if (e.type === 'step_completed' && e.stepIndex < alone) missed += runner.snapshot().markers.filter((m) => m.state === 'warning').length; });
    for (let t = 0; t < 240 && runner.snapshot().phase !== 'lesson_complete'; t += FRAME) {
      const snap = runner.snapshot(), s = model.state;
      if (last && snap.stepId === last && snap.phase === 'step_complete') break;
      const height = s.position[1] - ground(s.position[0], s.position[2]);
      const line = `${snap.stepId}/${snap.phase}${snap.failKey ? ` ${snap.failKey}` : ''}`;
      if (!log.at(-1)?.startsWith(line)) log.push(`${line} at ${s.position.map((v) => v.toFixed(0))} ${Math.hypot(...s.velocity).toFixed(1)} m/s`);
      const controls = runner.filterControls({ ...NEUTRAL, ...hands(snap, s, height) }, s, FRAME);
      session.update(FRAME, controls, true);
      runner.update(FRAME, s, controls, model.assist);
    }
    const { phase, attempts, grade } = runner.snapshot(), story = log.join('\n  ');
    assert.equal(phase, last ? 'step_complete' : 'lesson_complete', story);
    // Sport does not level the wings: a landing may take a second go there.
    assert.ok(attempts <= (level === 'sport' ? 2 : 1), story);
    assert.equal(missed, 0, `a ring missed in the practice\n  ${story}`);
    if (last) return;
    assert.ok(grade.passed, `${grade.score} %: ${JSON.stringify(grade.breakdown)}\n  ${story}`);
  });
}

// However much less power the player gives, one flight goes from the first ring to a stop on the strip.
for (const { id: aircraft, flight } of tutorialAircraft(findTutorial('rc-plane-landing')!)) for (const throttle of [0, 0.15, 0.3, 0.5]) for (const pull of [0, 0.3, 1]) {
  test(`the landing's practice is one flight on the ${aircraft} with power ${throttle} and ${pull} of the stick back`, () => {
    const model = createFlightModel(flight!), session = new FlightSession(TOWN_AIRFIELD, model);
    session.assist = 'trainer';
    const ground = (x: number, z: number) => session.sim.world.heightAt(x, z);
    const runner = new TrainingRunner(findLesson('rc-plane-landing')!, TOWN_AIRFIELD, ground);
    const spawn = runner.start();
    session.resetTo(spawn.at, spawn.heading, spawn.options);
    let moved = false; // the first cut: only to fly it alone
    runner.on((e) => { if (e.type === 'spawn_requested') moved = true; });
    for (let t = 0; t < 60 && !moved; t += FRAME) {
      const s = model.state, { stepId } = runner.snapshot(), low = s.position[1] - ground(s.position[0], s.position[2]) < 3;
      const controls = runner.filterControls({ ...NEUTRAL, throttle: stepId === 'descend' ? throttle : 0, pitch: stepId === 'flare' && low ? pull : 0 }, s, FRAME);
      session.update(FRAME, controls, true);
      runner.update(FRAME, s, controls, model.assist);
    }
    assert.ok(moved);
    assert.equal(runner.snapshot().stepId, 'approach-gates');
    assert.equal(runner.snapshot().attempts, 1);
  });
}

test('only what is flown alone is graded, and every control handed over is said', () => {
  for (const id of LESSONS) {
    const { steps } = findLesson(id)!;
    const points = (i: number) => {
      const step = steps[i], { goal } = step;
      const paths = (step.markers ?? []).reduce((sum, m) => sum + (m.kind === 'path' ? m.weight ?? 0 : 0), 0);
      return paths + ('weight' in goal && goal.weight !== undefined ? goal.weight : step.scoreWeight ?? 10);
    };
    const alone = firstAlone(steps);
    assert.ok(alone > 0 && steps[alone].teleportOnEnter, id);
    for (let i = 0; i < steps.length; i++) {
      assert.equal(points(i) > 0, i >= alone, `${id}/${steps[i].id}: ${points(i)} points`);
      if (i >= alone) assert.ok(!steps[i].lockControls && !steps[i].autopilot, `${id}/${steps[i].id} is the player's`);
      else if (i > 0) {
        const held = (k: number) => steps[k].lockControls ?? [];
        if (held(i - 1).some((c) => !held(i).includes(c))) assert.ok(steps[i - 1].after, `${id}/${steps[i].id}: a control comes back unsaid`);
      }
    }
  }
});

// The Cadet lifts off and climbs on power alone: that is not the player's doing, and a late pull still gets them on.
for (const { id: aircraft } of tutorialAircraft(findTutorial('rc-plane-takeoff')!)) {
  const fly = (pitch: (stepId: string, time: number) => number, limit = 40) =>
    flyLesson('rc-plane-takeoff', aircraft, 'trainer', ({ step, time }) => ({ throttle: 1, pitch: pitch(step.id, time) }), { limit, until: 'climb-gates' });
  test(`the takeoff's practice is not passed by power alone on the ${aircraft}`, () => {
    const { at, phase, story } = fly(() => 0);
    assert.equal(at, 'liftoff', story);
    assert.notEqual(phase, 'step_complete', story);
    assert.match(story, /liftoff\/failed notByHand/);
  });
  test(`the rings after it are not passed by letting go on the ${aircraft}`, () => {
    const { at, phase, story } = fly((id) => (id === 'liftoff' ? 0.3 : 0));
    assert.equal(at, 'climb-gates', story);
    assert.notEqual(phase, 'step_complete', story);
    assert.match(story, /climb-gates\/failed notByHand/);
  });
  for (const late of [1, 3, 5]) test(`a pull ${late} s late still passes the takeoff's practice on the ${aircraft}`, () => {
    const { at, phase, story } = fly((id, time) => (id !== 'liftoff' || time > late ? 0.4 : 0));
    assert.equal(at, 'climb-gates', story);
    assert.equal(phase, 'step_complete', story);
  });
}
