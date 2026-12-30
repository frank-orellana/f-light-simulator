import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AircraftState } from '../src/flightModel.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { fromAxisAngle, type Vec3 } from '../src/math.ts';
import { TOWN_AIRFIELD as map } from '../src/town.ts';
import { controlScene } from '../src/lessons/controller.ts';
import {
  END_DARK, END_SECONDS, FADE_HOLD_SECONDS, FADE_SECONDS, FAIL_RESET_DELAY, HELP_SECONDS, LOOK_SECONDS, MEET_THROW, READ_SECONDS, STEP_COMPLETE_PAUSE, TrainingRunner, resolveSpawnPose,
  type LessonDefinition, type TrainingEvent,
} from '../src/training.ts';

function makeState(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    position: [0, 0, -40],
    velocity: [0, 0, 0],
    orientation: fromAxisAngle([0, 1, 0], 0),
    rates: [0, 0, 0],
    onGround: true,
    crashed: false,
    ...overrides,
  };
}

const flatGround = () => 0;

test('TrainingRunner advances through sequential control, gateSequence, altitude and landing steps', () => {
  const lesson: LessonDefinition = {
    id: 'test-lesson',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip' },
    steps: [
      {
        id: 'sticks',
        promptKey: 'sticks',
        hintAfter: 2,
        goal: {
          kind: 'all',
          sequential: true,
          goals: [
            { kind: 'control', control: 'roll', absMin: 0.5 },
            { kind: 'control', control: 'pitch', absMin: 0.5 },
          ],
        },
      },
      {
        id: 'gates',
        promptKey: 'gates',
        goal: {
          kind: 'gateSequence',
          gates: [
            { at: [0, 2, 20], radius: 5 },
            { at: [0, 10, 60], radius: 6 },
          ],
        },
      },
      {
        id: 'climb',
        promptKey: 'climb',
        goal: { kind: 'altitude', minAgl: 20, maxAgl: 40, holdSeconds: 1 },
      },
      {
        id: 'land',
        promptKey: 'land',
        goal: {
          kind: 'landing',
          zone: { center: [0, 0, 50], shape: 'rect', size: [12, 0, 60] },
          stopSpeed: 1,
          holdSeconds: 0.5,
        },
      },
    ],
  };

  const events: TrainingEvent[] = [];
  const runner = new TrainingRunner(lesson, map, flatGround, 'next-lesson');
  runner.on((e) => events.push(e));
  const initialSpawn = runner.start();
  assert.deepEqual(initialSpawn.at, [0, 0, -40]);

  // Step 0: stuck hint appears after hintAfter seconds.
  let snap = runner.update(2.1, makeState(), NEUTRAL);
  assert.equal(snap.stepIndex, 0);
  assert.equal(snap.hintKey, 'sticks.hint');

  // Move roll, then pitch.
  snap = runner.update(0.1, makeState(), { ...NEUTRAL, roll: 0.7 });
  assert.equal(snap.stepIndex, 0);
  assert.equal(snap.stepProgress, 0.5);
  snap = runner.update(0.1, makeState(), { ...NEUTRAL, pitch: -0.8 });
  assert.equal(snap.phase, 'step_complete');

  // Wait through step transition pause -> enters step 1 (gates).
  snap = runner.update(STEP_COMPLETE_PAUSE + 0.1, makeState(), NEUTRAL);
  assert.equal(snap.stepIndex, 1);
  assert.equal(snap.phase, 'running');

  // Step 1: prime prevPos before gate 0 (rcStrip is [0, 0, -40], so gate 0 is at z = -20, gate 1 at z = 20).
  snap = runner.update(0.1, makeState({ position: [0, 2, -25], onGround: false }), NEUTRAL);
  const gates = snap.markers.filter((m) => m.kind === 'gate');
  assert.equal(gates.length, 2);
  assert.equal(gates[0].state, 'active');
  assert.equal(gates[1].state, 'next');
  assert.ok(snap.markers.some((m) => m.kind === 'guide'));

  // Cross gate 0 cleanly in one fast step (no tunneling).
  snap = runner.update(0.1, makeState({ position: [0, 2, -15], onGround: false }), NEUTRAL);
  assert.equal(snap.promptParams.gatesDone, 1);
  assert.ok(events.some((e) => e.type === 'gate_passed' && e.gateIndex === 0));

  // Flying backwards through gate 1 does NOT count (directional default true): fly wide around it first.
  runner.update(0.1, makeState({ position: [20, 10, 25], onGround: false }), NEUTRAL);
  runner.update(0.1, makeState({ position: [0, 10, 25], onGround: false }), NEUTRAL);
  snap = runner.update(0.1, makeState({ position: [0, 10, 15], onGround: false }), NEUTRAL);
  assert.equal(snap.promptParams.gatesDone, 1);

  // Cross gate 1 forward -> step completes.
  snap = runner.update(0.1, makeState({ position: [0, 10, 25], onGround: false }), NEUTRAL);
  assert.equal(snap.phase, 'step_complete');

  // Enter step 2 (altitude hold).
  snap = runner.update(STEP_COMPLETE_PAUSE + 0.1, makeState({ position: [0, 25, 25], onGround: false }), NEUTRAL);
  assert.equal(snap.stepIndex, 2);
  snap = runner.update(0.6, makeState({ position: [0, 25, 25], onGround: false }), NEUTRAL);
  assert.ok(snap.stepProgress > 0.5 && snap.stepProgress < 1);
  snap = runner.update(0.5, makeState({ position: [0, 25, 25], onGround: false }), NEUTRAL);
  assert.equal(snap.phase, 'step_complete');

  // Enter step 3 (landing inside rect at z = -40 + 50 = 10).
  runner.update(STEP_COMPLETE_PAUSE + 0.1, makeState({ position: [0, 10, 5], onGround: false }), NEUTRAL);
  // Airborne above zone.
  runner.update(0.1, makeState({ position: [0, 3, 8], velocity: [0, -1, 5], onGround: false }), NEUTRAL);
  // Touch down softly and slow down.
  runner.update(0.1, makeState({ position: [0, 0, 10], velocity: [0, -0.5, 0.5], onGround: true }), NEUTRAL);
  snap = runner.update(0.6, makeState({ position: [0, 0, 10], velocity: [0, 0, 0.2], onGround: true }), NEUTRAL);

  assert.equal(snap.phase, 'lesson_complete');
  assert.equal(snap.nextTutorialId, 'next-lesson');
  assert.ok(events.some((e) => e.type === 'lesson_completed' && e.tutorialId === 'test-lesson'));

  // Its last second: flown on and darkening, whatever happens in it; graded already. Then the result.
  const { grade, elapsed } = snap, sent = events.length;
  assert.deepEqual([snap.resultShown, snap.fade], [false, 0]);
  const airborne = makeState({ position: [0, 9, 10], velocity: [0, -3, 10], onGround: false });
  assert.equal(runner.filterControls({ ...NEUTRAL, roll: 1 }, airborne, 0.02).roll, 0, 'held level in the air');
  let dark = 0;
  for (let t = 0.02; t < END_SECONDS - 0.01; t += 0.02) {
    snap = runner.update(0.02, makeState({ position: [0, 0, 300], crashed: true }), NEUTRAL);
    assert.ok(!snap.resultShown && snap.fade > dark && snap.fade < END_DARK, `at ${t.toFixed(2)} s`);
    dark = snap.fade;
  }
  for (let i = 0; i < 3; i++) snap = runner.update(0.02, makeState({ crashed: true }), NEUTRAL);
  assert.deepEqual([snap.resultShown, snap.fade], [true, END_DARK]);
  assert.deepEqual([snap.grade, snap.elapsed, events.length], [grade, elapsed, sent]);
  runner.start();
  assert.deepEqual([runner.snapshot().resultShown, runner.snapshot().fade], [false, 0]);
});

test('crashing or failing resets to the current step checkpoint and increments attempts', () => {
  const lesson: LessonDefinition = {
    id: 'checkpoint-test',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip' },
    steps: [
      {
        id: 'step-a',
        promptKey: 'a',
        goal: { kind: 'takeoff', minAgl: 1 },
      },
      {
        id: 'step-b',
        promptKey: 'b',
        checkpoint: { anchor: 'rcStrip', offset: [0, 30, 0], speed: 14 },
        teleportOnEnter: true,
        goal: { kind: 'altitude', minAgl: 50 },
      },
    ],
  };

  const spawns: Vec3[] = [];
  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.on((e) => { if (e.type === 'spawn_requested') spawns.push(e.spawn.at); });
  runner.start();

  // Complete step 0 -> advance to step 1 (teleports to checkpoint).
  runner.update(0.1, makeState({ position: [0, 5, -40], onGround: false }), NEUTRAL);
  runner.update(STEP_COMPLETE_PAUSE + 0.1, makeState({ position: [0, 5, -40], onGround: false }), NEUTRAL);
  assert.equal(runner.snapshot().stepIndex, 1);
  assert.equal(spawns.length, 2);

  // Crash during step 1 -> enters failed state, then auto-resets to step 1 checkpoint.
  let snap = runner.update(0.1, makeState({ crashed: true }), NEUTRAL);
  assert.equal(snap.phase, 'failed');
  assert.equal(snap.failKey, 'crashed');
  snap = runner.update(FAIL_RESET_DELAY + 0.1, makeState({ crashed: true }), NEUTRAL);
  assert.equal(snap.phase, 'running');
  assert.equal(snap.stepIndex, 1);
  assert.equal(snap.attempts, 2);
  assert.equal(spawns.length, 3);
  assert.deepEqual(runner.currentCheckpoint().options, { agl: 30, speed: 14 });
});

test('hover goal checks cylinder, altitude, speed and yawRelativeToPilot, and heading tracks signed turns', () => {
  const lesson: LessonDefinition = {
    id: 'hover-turn',
    track: 'rcHeli',
    recommendedView: 'ground',
    requireAssist: 'acro',
    spawn: { anchor: 'rcPad' },
    steps: [
      {
        id: 'hover',
        promptKey: 'hover',
        goal: {
          kind: 'hover',
          center: [0, 0, 0],
          radius: 4,
          minAgl: 1,
          maxAgl: 3,
          maxSpeed: 1.5,
          yawRelativeToPilot: 0, // tail-in: nose points away from pilot [-12, 1.7, -30] -> [0, 0, -10]
          yawTolerance: 0.4,
          holdSeconds: 1,
        },
      },
      {
        id: 'turn',
        promptKey: 'turn',
        goal: { kind: 'heading', turnDelta: Math.PI }, // 180 deg right turn
      },
    ],
  };

  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();

  // Vector from pilot (-12, -30) to rcPad (0, -10) is (+12, +20) -> heading atan2(12, 20) ≈ 0.54 rad.
  const tailInHeading = Math.atan2(12, 20);
  // Wrong assist emits warningKey.
  let snap = runner.update(0.5, makeState({
    position: [0, 2, -10],
    orientation: fromAxisAngle([0, 1, 0], tailInHeading),
    onGround: false,
  }), NEUTRAL, 'trainer');
  assert.equal(snap.warningKey, 'assistMismatch');
  assert.equal(snap.markers[0].kind, 'volume');
  assert.ok((snap.markers[0].progress ?? 0) >= 0.49);

  // Finish hover hold in required assist.
  snap = runner.update(0.6, makeState({
    position: [0, 2, -10],
    orientation: fromAxisAngle([0, 1, 0], tailInHeading),
    onGround: false,
  }), NEUTRAL, 'acro');
  assert.equal(snap.warningKey, null);
  assert.equal(snap.phase, 'step_complete');

  // Advance to turn step and rotate right in 60-degree increments across wrap.
  runner.update(STEP_COMPLETE_PAUSE + 0.1, makeState({ onGround: false }), NEUTRAL, 'acro');
  for (let deg = 0; deg <= 190; deg += 60) {
    snap = runner.update(0.1, makeState({
      position: [0, 10, 0],
      orientation: fromAxisAngle([0, 1, 0], deg * Math.PI / 180),
      onGround: false,
    }), NEUTRAL, 'acro');
  }
  assert.equal(snap.phase, 'lesson_complete');
});

test('resolveSpawnPose applies anchor heading, local offsets and airborne speed', () => {
  const spawn = resolveSpawnPose(map, { anchor: 'mainRunway', offset: [0, 90, -800], speed: 38 }, flatGround);
  assert.deepEqual(spawn.at, [70, 0, -1100]);
  assert.equal(spawn.heading, 0);
  assert.deepEqual(spawn.options, { agl: 90, speed: 38 });
});

test('a step that asks for less power says so, and nothing once it is there', () => {
  const runner = new TrainingRunner({
    id: 'ease-test', track: 'rcPlane', recommendedView: 'ground', spawn: { anchor: 'rcStrip' },
    steps: [{ id: 'ease', promptKey: 'ease', goal: { kind: 'control', control: 'throttle', min: 0.35, max: 0.7, holdSeconds: 5 } }],
  }, map, flatGround);
  runner.start();
  const cue = (throttle: number) => runner.update(0.1, makeState(), { ...NEUTRAL, throttle }).liveCue?.key;
  assert.deepEqual([1, 0.5, 0.1].map(cue), ['lessThrottle', undefined, 'moreThrottle']);
});

test('"hold it" and "braking" show only inside the ring or box', () => {
  const at = (track: 'rcPlane' | 'fpvDrone', goal: LessonDefinition['steps'][number]['goal'], z: number, state: Partial<AircraftState>) => {
    const runner = new TrainingRunner({ id: 'where-test', track, recommendedView: 'ground', spawn: { anchor: 'rcStrip' }, steps: [{ id: 'only', promptKey: 'only', goal }] }, map, flatGround);
    runner.start();
    return runner.update(0.1, makeState({ position: [0, state.onGround ? 0 : 3, z], ...state }), NEUTRAL).liveCue?.key;
  };
  // The box is from z = 40 to 70, the ring round z = 55.
  const box: LessonDefinition['steps'][number]['goal'] = { kind: 'landing', zone: { center: [0, 0, 95], shape: 'rect', size: [12, 0, 30] } };
  assert.deepEqual([0, 55].map((z) => at('rcPlane', box, z, { onGround: true, velocity: [0, 0, 5] })), [undefined, 'braking']);
  const ring: LessonDefinition['steps'][number]['goal'] = { kind: 'hover', center: [0, 0, 95], radius: 5, minAgl: 2, maxAgl: 6, maxSpeed: 2, holdSeconds: 9 };
  assert.deepEqual([0, 55].map((z) => at('fpvDrone', ring, z, { onGround: false })), [undefined, 'holdHover']);
});

test('stopped past the zone fails at once, though within the margin; still rolling there does not', () => {
  const zone = { center: [0, 0, 95] as Vec3, shape: 'rect' as const, size: [12, 0, 30] as Vec3 };
  const runner = new TrainingRunner({
    id: 'past-test', track: 'rcPlane', recommendedView: 'ground', spawn: { anchor: 'rcStrip' },
    steps: [{ id: 'stop', promptKey: 'stop', goal: { kind: 'zone', zone, maxSpeed: 1, holdSeconds: 0.5 }, fail: [{ kind: 'overshoot', zone, margin: 8 }] }],
  }, map, flatGround);
  runner.start();
  // The zone ends at z = 70.
  assert.equal(runner.update(0.1, makeState({ position: [0, 0, 73], velocity: [0, 0, 2] }), NEUTRAL).phase, 'running');
  assert.equal(runner.update(0.1, makeState({ position: [0, 0, 74], velocity: [0, 0, 0] }), NEUTRAL).phase, 'failed');
});

test('overshoot fail restarts the step at its checkpoint, and step view/callout propagate to snapshot', () => {
  const stopZone = { center: [0, 0, 95] as Vec3, shape: 'rect' as const, size: [12, 0, 30] as Vec3 };
  const lesson: LessonDefinition = {
    id: 'overshoot-test',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip' },
    steps: [
      {
        id: 'rudder',
        promptKey: 'rudder',
        view: 'chase',
        callout: 'rudder',
        goal: { kind: 'control', control: 'yaw', absMin: 0.5 },
      },
      {
        id: 'stop',
        promptKey: 'stop',
        checkpoint: { anchor: 'rcStrip', offset: [0, 0, 50] },
        goal: { kind: 'zone', zone: stopZone, maxSpeed: 1, holdSeconds: 0.5 },
        fail: [{ kind: 'overshoot', zone: stopZone, margin: 4, reasonKey: 'overshotBox' }],
      },
    ],
  };

  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();
  let snap = runner.snapshot();
  assert.equal(snap.view, 'chase');
  assert.equal(snap.partCallout, 'rudder');

  // Complete step 0 -> step 1 switches back to recommendedView ('ground') and clears callout.
  runner.update(0.1, makeState(), { ...NEUTRAL, yaw: 0.7 });
  snap = runner.update(STEP_COMPLETE_PAUSE + 0.1, makeState(), NEUTRAL);
  assert.equal(snap.stepIndex, 1);
  assert.equal(snap.view, 'ground');
  assert.equal(snap.partCallout, null);

  // Roll past far end of stopZone: rcStrip z=-40 + center 95 + halfLen 15 + margin 4 = +74.
  snap = runner.update(0.1, makeState({ position: [0, 0, 76], velocity: [0, 0, 5] }), NEUTRAL);
  assert.equal(snap.phase, 'failed');
  assert.equal(snap.failKey, 'overshotBox');
  assert.equal(snap.failResetIn, FAIL_RESET_DELAY);

  // Countdown ticks down cleanly in whole seconds.
  snap = runner.update(1.5, makeState({ position: [0, 0, 76] }), NEUTRAL);
  assert.equal(snap.phase, 'failed');
  assert.equal(snap.failResetIn, FAIL_RESET_DELAY - 1);

  // Auto-resets to step 1 checkpoint [0, 0, 10] after FAIL_RESET_DELAY.
  snap = runner.update(FAIL_RESET_DELAY, makeState({ position: [0, 0, 76] }), NEUTRAL);
  assert.equal(snap.phase, 'running');
  assert.equal(snap.failResetIn, 0);
  assert.equal(snap.attempts, 2);
  assert.deepEqual(runner.currentCheckpoint().at, [0, 0, 10]);
});

test('lockControls neutralises locked axes while letting other controls pass through', () => {
  const lesson: LessonDefinition = {
    id: 'lock-test',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip' },
    steps: [
      {
        id: 'rudder',
        promptKey: 'rudder',
        lockControls: ['throttle'],
        goal: { kind: 'control', control: 'yaw', absMin: 0.5 },
      },
      {
        id: 'taxi',
        promptKey: 'taxi',
        goal: { kind: 'control', control: 'throttle', min: 0.3 },
      },
    ],
  };
  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();

  const input: Controls = { roll: 0.2, pitch: -0.3, yaw: 0.8, throttle: 0.9 };
  const filtered = runner.filterControls(input);
  assert.equal(filtered.throttle, 0);
  assert.equal(filtered.yaw, 0.8);
  assert.equal(filtered.roll, 0.2);

  // Advance to step 1 (unlocked) -> throttle passes through untouched.
  runner.update(0.1, makeState(), filtered);
  runner.update(STEP_COMPLETE_PAUSE + 0.1, makeState(), filtered);
  assert.equal(runner.filterControls(input).throttle, 0.9);
});

test('speedGuide reports low, ok and high states and emits tooFast warning above warnAbove', () => {
  const lesson: LessonDefinition = {
    id: 'speed-guide-test',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip' },
    steps: [
      {
        id: 'taxi',
        promptKey: 'taxi',
        speedGuide: { min: 2, max: 5, warnAbove: 6 },
        goal: { kind: 'zone', zone: { center: [0, 0, 100], shape: 'circle', size: [5, 0, 5] } },
      },
    ],
  };
  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();

  let snap = runner.update(0.1, makeState({ velocity: [0, 0, 1] }), NEUTRAL);
  assert.equal(snap.speedState, 'low');
  assert.equal(snap.warningKey, null);

  snap = runner.update(0.1, makeState({ velocity: [0, 0, 3.5] }), NEUTRAL);
  assert.equal(snap.speedState, 'ok');
  assert.equal(snap.warningKey, null);

  snap = runner.update(0.1, makeState({ velocity: [0, 0, 7] }), NEUTRAL);
  assert.equal(snap.speedState, 'high');
  assert.equal(snap.warningKey, 'tooFast');
});

test('path boxes, forgiving rings, lateral trackGuide and weighted 70% grading work together', () => {
  const lesson: LessonDefinition = {
    id: 'graded-test',
    track: 'rcPlane',
    recommendedView: 'ground',
    passScore: 70,
    spawn: { anchor: 'rcStrip' },
    steps: [
      {
        id: 'taxi',
        promptKey: 'taxi',
        trackGuide: { softOffset: 2.5, warnOffset: 5, control: 'yaw' },
        markers: [
          { kind: 'path', points: [[0, 0, 10], [0, 0, 20], [0, 0, 40]], hitRadius: 4, weight: 30, labelKey: 'boxes' },
        ],
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 40,
          labelKey: 'rings',
          gates: [
            { at: [0, 1, 20], radius: 5 },
            { at: [0, 1, 40], radius: 5 },
          ],
        },
      },
      {
        id: 'stop',
        promptKey: 'stop',
        scoreWeight: 30,
        scoreLabelKey: 'stopBox',
        goal: { kind: 'zone', zone: { center: [0, 0, 50], shape: 'circle', size: [8, 0, 8] } },
      },
    ],
  };

  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();

  // Drifting right (+3.5 m) triggers gentle steer-left cue; +6 m triggers warn + steerLeft warning.
  let snap = runner.update(0.1, makeState({ position: [3.5, 0, -35] }), NEUTRAL);
  assert.deepEqual(snap.steerCue, { control: 'yaw', direction: -1, severity: 'gentle' });
  snap = runner.update(0.1, makeState({ position: [6.0, 0, -35] }), NEUTRAL);
  assert.deepEqual(snap.steerCue, { control: 'yaw', direction: -1, severity: 'warn' });
  assert.equal(snap.warningKey, 'steerLeft');

  // Hit box 0 (midpoint z = -40 + 15 = -25) and pass ring 0 (z = -20) cleanly.
  runner.update(0.1, makeState({ position: [0, 1, -25] }), NEUTRAL);
  snap = runner.update(0.1, makeState({ position: [0, 1, -18] }), NEUTRAL);
  const pathMarker = snap.markers.find((m) => m.kind === 'path');
  assert.equal(pathMarker?.pointsState?.[0], 'passed');
  assert.equal(pathMarker?.pointsState?.[1], 'pending');
  // Passed ring stays visible in green ('passed') briefly instead of vanishing immediately.
  assert.ok(snap.markers.some((m) => m.kind === 'gate' && m.state === 'passed'));

  // Miss box 1 (midpoint z = -10) and ring 1 (z = 0) by rolling wide at x = 10 -> box 1 turns 'missed' (orange).
  runner.update(0.1, makeState({ position: [10, 1, -5] }), NEUTRAL);
  snap = runner.update(0.1, makeState({ position: [10, 1, 2] }), NEUTRAL);
  assert.equal(snap.markers.find((m) => m.kind === 'path')?.pointsState?.[1], 'missed');
  assert.equal(snap.phase, 'step_complete');

  // Complete step 1 (stop box at z = 10): 1/2 boxes (15) + 1/2 rings (20) + stopBox (30) = 65% -> NOT passed (< 70%).
  runner.update(STEP_COMPLETE_PAUSE + 0.1, makeState({ position: [0, 0, 10] }), NEUTRAL);
  snap = runner.update(0.1, makeState({ position: [0, 0, 10] }), NEUTRAL);
  assert.equal(snap.phase, 'lesson_complete');
  assert.equal(snap.grade.score, 65);
  assert.equal(snap.grade.passed, false);

  // Replay and hit both boxes + both rings + stop box -> 100% -> PASSED!
  runner.start();
  runner.update(0.1, makeState({ position: [0, 1, -25] }), NEUTRAL);
  runner.update(0.1, makeState({ position: [0, 1, -15] }), NEUTRAL);
  runner.update(0.1, makeState({ position: [0, 1, -10] }), NEUTRAL);
  runner.update(0.1, makeState({ position: [0, 1, 5] }), NEUTRAL);
  runner.update(STEP_COMPLETE_PAUSE + 0.1, makeState({ position: [0, 0, 10] }), NEUTRAL);
  snap = runner.update(0.1, makeState({ position: [0, 0, 10] }), NEUTRAL);
  assert.equal(snap.grade.score, 100);
  assert.equal(snap.grade.passed, true);
});

test('pursuit goal moves an orb along a spline with adaptive pacing and completes once captured long enough', () => {
  const lesson: LessonDefinition = {
    id: 'pursuit-test',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip', offset: [0, 30, 0], speed: 12 },
    steps: [
      {
        id: 'follow',
        promptKey: 'follow',
        goal: {
          kind: 'pursuit',
          waypoints: [[0, 30, 0], [0, 30, 60], [-60, 30, 60], [-60, 30, 0]],
          baseSpeed: 12,
          captureRadius: 20,
          targetSeconds: 1.0,
          weight: 100,
        },
      },
    ],
  };

  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();

  // Start far behind -> orb slows down, progress stays 0, orb + glowing guide line emitted.
  let snap = runner.update(0.2, makeState({ position: [0, 30, -100], onGround: false }), NEUTRAL);
  const orb = snap.markers.find((m) => m.kind === 'orb');
  const guide = snap.markers.find((m) => m.kind === 'guide');
  assert.ok(orb && guide && (guide.points?.length ?? 0) >= 10);
  assert.equal(orb.state, 'active');
  assert.equal(snap.stepProgress, 0);
  assert.equal(snap.liveCue?.key, 'followOrb');

  // Stay right on the orb's position for 1.0 s -> orb turns green ('passed') and step completes.
  for (let i = 0; i < 12 && snap.phase === 'running'; i++) {
    const curOrb = snap.markers.find((m) => m.kind === 'orb')!;
    snap = runner.update(0.1, makeState({ position: [...curOrb.position], onGround: false }), NEUTRAL);
  }
  assert.equal(snap.phase, 'lesson_complete');
  assert.equal(snap.grade.score, 100);
  assert.equal(snap.grade.passed, true);
});

test('gateSequence emits a smooth 3D guide path and liveCue responds to throttle, altitude and heading', () => {
  const lesson: LessonDefinition = {
    id: 'guide-cue-test',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip' },
    steps: [
      {
        id: 'climb',
        promptKey: 'climb',
        controlHint: { control: 'pitch', direction: 1 },
        goal: {
          kind: 'gateSequence',
          gates: [
            { at: [0, 20, 100], radius: 10 },
            { at: [0, 35, 180], radius: 12 },
          ],
        },
      },
      {
        id: 'level',
        promptKey: 'level',
        goal: { kind: 'altitude', minAgl: 20, maxAgl: 45, holdSeconds: 2 },
      },
    ],
  };

  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();

  // Airborne below the first climb gate with low throttle -> asks for more throttle + emits guide line.
  let snap = runner.update(0.1, makeState({ position: [0, 5, -20], onGround: false }), { ...NEUTRAL, throttle: 0.3 });
  const guide = snap.markers.find((m) => m.kind === 'guide');
  assert.ok(guide && (guide.points?.length ?? 0) >= 10);
  assert.equal(snap.liveCue?.key, 'moreThrottle');

  // With plenty of throttle but flat climb rate -> asks to pull back to climb.
  snap = runner.update(0.1, makeState({ position: [0, 5, -15], velocity: [0, 0, 14], onGround: false }), { ...NEUTRAL, throttle: 0.85 });
  assert.equal(snap.liveCue?.key, 'pullUp');

  // Skip to altitude step: too low asks to climb higher, inside band says hold level.
  runner.skipStep();
  snap = runner.update(0.1, makeState({ position: [0, 10, 100], onGround: false }), NEUTRAL);
  assert.equal(snap.liveCue?.key, 'climbHigher');
  snap = runner.update(0.1, makeState({ position: [0, 30, 100], onGround: false }), NEUTRAL);
  assert.equal(snap.liveCue?.key, 'holdLevel');
  assert.equal(snap.liveCue?.tone, 'ok');
});

test('crossing a step gate keeps markers visible through step_complete and ground guides start near wheel level', () => {
  const lesson: LessonDefinition = {
    id: 'continuity-test',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip' },
    steps: [
      {
        id: 'roll',
        promptKey: 'roll',
        goal: { kind: 'gateSequence', gates: [{ at: [0, 1.4, 30], radius: 5.5 }] },
      },
      {
        id: 'liftoff',
        promptKey: 'liftoff',
        guidePath: [[0, 0.2, 22], [0, 4, 65], [0, 14, 100]],
        goal: { kind: 'takeoff', minAgl: 2.5 },
      },
      {
        id: 'climb',
        promptKey: 'climb',
        goal: { kind: 'gateSequence', gates: [{ at: [0, 14, 100], radius: 11 }] },
      },
    ],
  };

  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();

  // Initial guide path for a ground strip gate should start 1 m ahead of spawn near wheel level (<= 0.3 m AGL)
  // AND already show the upcoming climb gate + chained climb guide BEFORE crossing gate 0.
  let snap = runner.update(0.1, makeState({ position: [0, 0, -40], onGround: true }), NEUTRAL);
  const startGuide = snap.markers.find((m) => m.kind === 'guide');
  assert.ok(startGuide && startGuide.points && startGuide.points.length >= 10);
  assert.ok(Math.abs(startGuide.points[0][2] - -39) < 0.05, `guide should start 1 m ahead of spawn (z=-39), got ${startGuide.points[0][2]}`);
  assert.ok(startGuide.points[0][1] <= 0.3, `ground guide should start near wheel level, got ${startGuide.points[0][1]}`);
  const endY = startGuide.points[startGuide.points.length - 1][1];
  assert.ok(endY >= 12, `chained guide should already climb toward upcoming gate (got endY=${endY})`);
  const activeGate = snap.markers.find((m) => m.kind === 'gate' && m.state === 'active');
  const nextGate = snap.markers.find((m) => m.kind === 'gate' && m.state === 'next');
  assert.ok(activeGate?.arch, 'ground-level gate should be flagged as a standing arch');
  assert.equal(activeGate?.groundY, 0);
  assert.ok(nextGate && !nextGate.arch, 'sky gate above ground should remain a full ring');

  // Cross gate 0 at z = -10 -> enters step_complete, course guide stays identical (not deleted or reshaped).
  snap = runner.update(0.1, makeState({ position: [0, 0, -5], onGround: true }), NEUTRAL);
  assert.equal(snap.phase, 'step_complete');
  const stepDoneGuide = snap.markers.find((m) => m.kind === 'guide');
  assert.deepEqual(stepDoneGuide?.points, startGuide.points);
  assert.ok(snap.markers.some((m) => m.kind === 'gate' && m.state === 'next'), 'upcoming climb gate should preview');

  // Entering step 1 keeps the exact same continuous course guide (nothing deleted behind us).
  snap = runner.update(STEP_COMPLETE_PAUSE + 0.1, makeState({ position: [0, 0, 5], onGround: true }), NEUTRAL);
  assert.equal(snap.stepIndex, 1);
  assert.deepEqual(snap.markers.find((m) => m.kind === 'guide')?.points, startGuide.points);
  assert.ok(snap.markers.some((m) => m.kind === 'gate' && m.state === 'next'));
});

test('trackGuide measures lateral drift against curved guidePath polylines on turning taxiways', () => {
  const lesson: LessonDefinition = {
    id: 'curved-taxi-test',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcTaxi' },
    steps: [
      {
        id: 'taxi-turn',
        promptKey: 'taxi',
        trackGuide: { softOffset: 2.5, warnOffset: 4.5, control: 'yaw' },
        guidePath: [[0, 0.16, 15], [0, 0.16, 35], [4, 0.16, 42], [14, 0.16, 42]],
        goal: { kind: 'gateSequence', gates: [{ at: [10, 1.8, 42], radius: 5, headingOffset: Math.PI / 2 }] },
      },
    ],
  };
  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();

  // Centered on the eastbound connector (world [-8.5, 0, 12], far east of spawn x=-17) -> no lateral drift!
  let snap = runner.update(0.1, makeState({ position: [-8.5, 0, 12], onGround: true }), NEUTRAL);
  assert.equal(snap.steerCue, null);

  // Drifting south of the eastbound connector (to the right of eastbound travel, z=8.5 -> +3.5 m right) -> steerLeft (-1).
  snap = runner.update(0.1, makeState({ position: [-8.5, 0, 8.5], onGround: true }), NEUTRAL);
  assert.deepEqual(snap.steerCue, { control: 'yaw', direction: -1, severity: 'gentle' });

  // Drifting north of the eastbound connector (to the left of eastbound travel, z=17.5 -> -5.5 m left) -> warn steerRight (+1).
  snap = runner.update(0.1, makeState({ position: [-8.5, 0, 17.5], onGround: true }), NEUTRAL);
  assert.deepEqual(snap.steerCue, { control: 'yaw', direction: 1, severity: 'warn' });
});

test('helicopter liveCue guides hover yaw orientation, pedal turns, and collective touchdown safely', () => {
  const rotor = { rpm: 1, engine: 1, governor: true, lowRpm: false, highRpm: false, vortexRing: false, lowG: false };
  const lesson: LessonDefinition = {
    id: 'heli-cue-test',
    track: 'rcHeli',
    recommendedView: 'ground',
    spawn: { anchor: 'rcPad' },
    steps: [
      {
        id: 'orient',
        promptKey: 'orient',
        goal: {
          kind: 'hover',
          center: [0, 0, 0],
          radius: 10,
          minAgl: 2,
          maxAgl: 6,
          maxSpeed: 2,
          yawRelativeToPilot: -Math.PI / 2,
          yawTolerance: 0.4,
          holdSeconds: 1,
        },
      },
      {
        id: 'turn',
        promptKey: 'turn',
        goal: { kind: 'heading', turnDelta: -Math.PI / 2 },
      },
      {
        id: 'land',
        promptKey: 'land',
        goal: {
          kind: 'landing',
          zone: { center: [0, 0, 0], shape: 'circle', size: [10, 0, 10] },
          maxThrottle: 0.3,
          holdSeconds: 0.5,
        },
      },
    ],
  };

  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();

  // At right height over rcPad [0, 3, -10] facing north (heading 0) instead of side-left -> yawLeft cue!
  let snap = runner.update(0.1, makeState({ position: [0, 3, -10], onGround: false, rotor }), { ...NEUTRAL, throttle: 0.45 });
  assert.equal(snap.liveCue?.key, 'yawLeft');

  // Skip to pedal turn (turnDelta -pi/2) -> asks to yaw left.
  runner.skipStep();
  snap = runner.update(0.1, makeState({ position: [0, 3, -10], onGround: false, rotor }), { ...NEUTRAL, throttle: 0.45 });
  assert.equal(snap.liveCue?.key, 'yawLeft');

  // Skip to landing: sinking too fast (-2.5 m/s) warns to raise collective; gentle descent (-0.8 m/s) is ok;
  // on skids with throttle > 0.3 asks to lower collective; throttle <= 0.3 says onSkidsOk.
  runner.skipStep();
  snap = runner.update(0.1, makeState({ position: [0, 3, -10], velocity: [0, -2.5, 0], onGround: false, rotor }), { ...NEUTRAL, throttle: 0.35 });
  assert.equal(snap.liveCue?.key, 'raiseCollective');
  assert.equal(snap.liveCue?.tone, 'warn');

  snap = runner.update(0.1, makeState({ position: [0, 2, -10], velocity: [0, -0.8, 0], onGround: false, rotor }), { ...NEUTRAL, throttle: 0.42 });
  assert.equal(snap.liveCue?.key, 'descendLower');
  assert.equal(snap.liveCue?.tone, 'ok');

  snap = runner.update(0.1, makeState({ position: [0, 1, -10], velocity: [0, 0, 0], onGround: true, rotor }), { ...NEUTRAL, throttle: 0.42 });
  assert.equal(snap.liveCue?.key, 'landedHold');

  snap = runner.update(0.1, makeState({ position: [0, 1, -10], velocity: [0, 0, 0], onGround: true, rotor }), { ...NEUTRAL, throttle: 0.2 });
  assert.equal(snap.liveCue?.key, 'onSkidsOk');
  assert.equal(snap.liveCue?.tone, 'ok');
});

test('FPV drone liveCue uses throttle power for gates and safe sink-rate/disarm cues for landing', () => {
  const lesson: LessonDefinition = {
    id: 'fpv-cue-test',
    track: 'fpvDrone',
    recommendedView: 'cockpit',
    spawn: { anchor: 'rcPad' },
    steps: [
      {
        id: 'gate',
        promptKey: 'gate',
        goal: { kind: 'gateSequence', gates: [{ at: [0, 12, 30], radius: 7 }] },
      },
      {
        id: 'land',
        promptKey: 'land',
        goal: {
          kind: 'landing',
          zone: { center: [0, 0, 0], shape: 'circle', size: [7, 0, 7] },
          maxThrottle: 0.1,
          holdSeconds: 0.5,
        },
      },
    ],
  };

  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();

  // Below gate by >5.5 m on an FPV drone -> asks for morePower (NOT airplane pullUp / 60% throttle!).
  let snap = runner.update(0.1, makeState({ position: [0, 3, -5], onGround: false }), { ...NEUTRAL, throttle: 0.22 });
  assert.equal(snap.liveCue?.key, 'morePower');

  // Skip to landing: fast drop warns morePower, landed with throttle > 0.1 asks cutThrottle, 0 throttle says disarmedOk.
  runner.skipStep();
  snap = runner.update(0.1, makeState({ position: [0, 3, -10], velocity: [0, -3.2, 0], onGround: false }), { ...NEUTRAL, throttle: 0.1 });
  assert.equal(snap.liveCue?.key, 'morePower');
  assert.equal(snap.liveCue?.tone, 'warn');

  snap = runner.update(0.1, makeState({ position: [0, 0, -10], velocity: [0, 0, 0], onGround: true }), { ...NEUTRAL, throttle: 0.2 });
  assert.equal(snap.liveCue?.key, 'cutThrottle');

  snap = runner.update(0.1, makeState({ position: [0, 0, -10], velocity: [0, 0, 0], onGround: true }), { ...NEUTRAL, throttle: 0 });
  assert.equal(snap.liveCue?.key, 'disarmedOk');
  assert.equal(snap.liveCue?.tone, 'ok');
});

test('skipIntro starts after the intro steps, which are then not graded', async () => {
  const { RC_PLANE_LESSONS } = await import('../src/lessons/rcPlane.ts');
  const lesson = RC_PLANE_LESSONS.find((l) => l.id === 'rc-plane-controller')!;
  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.skipIntro = true;
  runner.start();
  const snap = runner.snapshot();
  // Past meeting each control: the turn, in the air, where its scene starts.
  assert.equal(snap.stepId, 'turn');
  assert.equal(snap.pilot, null);
  assert.deepEqual(runner.currentCheckpoint().options, { agl: 60, speed: 15 });
  // Only the RC pilot's power step is left under controls: the skipped ones are not graded.
  assert.equal(snap.grade.breakdown.find((item) => item.labelKey === 'controls')?.possible, 5);

  const full = new TrainingRunner(lesson, map, flatGround);
  full.start();
  assert.equal(full.snapshot().stepId, 'start');
  assert.ok(full.snapshot().pilot, 'the pilot stands beside the airplane');
});

test('a controller-lesson beat: banner, freeze, tag, the after line, a faded scene change and a timeout back to the scene start', () => {
  const air = { anchor: 'rcStrip', offset: [0, 60, 0] as Vec3, speed: 15 };
  const lesson: LessonDefinition = {
    id: 'beat-test',
    track: 'rcPlane',
    recommendedView: 'ground',
    hud: 'minimal',
    spawn: { anchor: 'rcStrip' },
    steps: [
      {
        id: 'show', promptKey: 'show', banner: 'b.show', freeze: true, sceneStart: true,
        tag: { part: 'rudder', textKey: 'b.tail' },
        goal: { kind: 'control', control: 'yaw', absMin: MEET_THROW },
      },
      {
        id: 'apply', promptKey: 'apply', banner: 'b.right', autopilot: ['speed', 'height'],
        after: { textKey: 'b.good', seconds: 2 },
        goal: { kind: 'control', control: 'yaw', min: MEET_THROW, holdSeconds: 0.5 },
      },
      {
        id: 'air', promptKey: 'air', banner: 'b.air', sceneStart: true, fade: true,
        checkpoint: air, teleportOnEnter: true,
        goal: { kind: 'control', control: 'roll', min: MEET_THROW },
        fail: [{ kind: 'timeout', seconds: 90 }],
      },
      {
        id: 'later', promptKey: 'later',
        goal: { kind: 'control', control: 'pitch', min: MEET_THROW },
        fail: [{ kind: 'timeout', seconds: 90 }],
      },
    ],
  };
  const right: Controls = { ...NEUTRAL, yaw: 0.5 };
  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();
  const ground = makeState();

  // Show: the world paused, the banner and the tag up, until the stick moves.
  let snap = runner.update(0.5, ground, NEUTRAL);
  assert.equal(snap.banner, 'b.show');
  assert.equal(snap.freeze, true);
  assert.deepEqual(snap.tag, { part: 'rudder', textKey: 'b.tail' });
  assert.equal(snap.hud, 'minimal');
  assert.equal(snap.fade, 0);
  runner.update(0.1, ground, right);
  runner.update(STEP_COMPLETE_PAUSE + 0.01, ground, right);

  // Apply: the world runs, the autopilot holds the rest; held right, the after line shows for its seconds.
  snap = runner.update(0.1, ground, right);
  assert.equal(snap.stepId, 'apply');
  assert.equal(snap.freeze, false);
  assert.deepEqual(snap.autopilot, ['speed', 'height']);
  snap = runner.update(0.5, ground, right);
  assert.equal(snap.phase, 'step_complete');
  assert.equal(snap.banner, 'b.good');
  assert.equal(snap.fade, 0);
  // Into the next scene: the view darkens over the last FADE_SECONDS, stays dark a moment, then clears.
  const frames = (seconds: number, state = ground) => {
    for (let t = 0; t < seconds - 1e-6; t += 0.01) snap = runner.update(0.01, state, NEUTRAL);
  };
  snap = runner.update(2, ground, right);
  frames(FADE_SECONDS / 2);
  assert.ok(snap.fade > 0.4 && snap.fade < 0.6, `half dark, got ${snap.fade}`);
  frames(FADE_SECONDS / 2);
  assert.equal(snap.stepId, 'apply');
  assert.equal(snap.fade, 1, 'black is drawn before anything moves');
  frames(0.02);
  assert.equal(snap.stepId, 'air');
  assert.equal(snap.fade, 1);
  frames(FADE_HOLD_SECONDS * 0.8);
  assert.equal(snap.fade, 1, 'still dark while held');
  frames(FADE_HOLD_SECONDS * 0.2 + FADE_SECONDS / 2);
  assert.ok(Math.abs(snap.fade - 0.5) < 0.1, `half clear, got ${snap.fade}`);

  // A timeout late in the scene goes back to its start, faded, at its checkpoint.
  runner.update(0.1, makeState({ position: [0, 60, 0], onGround: false }), { ...NEUTRAL, roll: 0.5 });
  runner.update(STEP_COMPLETE_PAUSE + 0.01, ground, NEUTRAL);
  assert.equal(runner.snapshot().stepId, 'later');
  snap = runner.update(90, makeState({ position: [0, 60, 0], onGround: false }), NEUTRAL);
  assert.equal(snap.phase, 'failed');
  assert.equal(snap.failKey, 'timeout');
  frames(FAIL_RESET_DELAY + 0.03);
  assert.equal(snap.stepId, 'air');
  assert.equal(snap.fade, 1);
  assert.deepEqual(runner.currentCheckpoint().options, { agl: 60, speed: 15 });
});

test('a scene change fades out and in whoever asks for it, and long frames make it later, not a jump', () => {
  const step = (id: string, fade: boolean) => ({
    id, promptKey: id, goal: { kind: 'control' as const, control: 'yaw' as const, min: MEET_THROW },
    ...(fade ? { fade, sceneStart: true, teleportOnEnter: true, checkpoint: { anchor: 'rcStrip' as const } } : {}),
  });
  const lesson: LessonDefinition = {
    id: 'x', track: 'rcPlane', recommendedView: 'ground', spawn: { anchor: 'rcStrip' },
    steps: [step('a', false), step('b', true), step('c', false)],
  };
  for (const to of ['next', 'retry', 'start'] as const) {
    const runner = new TrainingRunner(lesson, map, flatGround);
    runner.start();
    const from = runner.snapshot().stepId;
    let last = 0, moved = -1, darkFor = 0;
    runner.on((e) => { if (e.type === 'spawn_requested') moved = last; });
    runner.goTo(to);
    assert.equal(runner.snapshot().stepId, from, 'nothing moves yet');
    for (let i = 0; i < 90; i++) {
      // Every fifth frame is long, and so are the first six at the new place.
      const long = i % 5 === 0 || (moved >= 0 && darkFor < 6);
      const { fade } = runner.update(long ? 0.1 : 1 / 72, makeState(), NEUTRAL);
      assert.ok(Math.abs(fade - last) < 0.13, `${to}: frame ${i} from ${last} to ${fade}`);
      if (moved >= 0 && fade === 1) darkFor++;
      last = fade;
    }
    assert.equal(moved, 1, `${to}: moved while black`);
    assert.ok(darkFor >= 8, `${to}: waits for steady frames, got ${darkFor}`);
    assert.equal(last, 0);
    assert.equal(runner.snapshot().stepId, to === 'next' ? 'b' : 'a');
  }
  // To a step of the same scene: at once.
  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();
  runner.skipStep();
  for (let i = 0; i < 30; i++) runner.update(1 / 72, makeState(), NEUTRAL);
  const { fade } = runner.snapshot();
  runner.goTo('next');
  assert.equal(runner.snapshot().stepId, 'c');
  assert.ok(fade > 0 && fade < 1);
  assert.ok(Math.abs(runner.update(1 / 72, makeState(), NEUTRAL).fade - fade) < 0.13, 'the fade in goes on in the next step');
});

test('meeting the controls: a player already making the next move goes on once the line is read, and help comes after 5 s without it', () => {
  const steps = controlScene({
    control: 'yaw', at: { anchor: 'rcStrip', offset: [0, 40, 0], speed: 15 }, fail: [], autopilot: ['speed'],
    promptKey: 'yaw', banner: 'b.show', seen: 'b.seen', moves: [
      { id: 'right', banner: 'b.right', direction: 1, after: 'b.notice', weight: 1 },
      { id: 'left', banner: 'b.left', direction: -1, weight: 1 },
    ],
  });
  const lesson: LessonDefinition = { id: 'x', track: 'rcPlane', recommendedView: 'ground', hud: 'minimal', spawn: { anchor: 'rcStrip' }, steps };
  const runner = new TrainingRunner(lesson, map, flatGround);
  runner.start();
  const hold = (yaw: number, seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += 0.05) runner.update(0.05, makeState(), { ...NEUTRAL, yaw });
    return runner.snapshot();
  };
  assert.equal(hold(0, HELP_SECONDS - 0.2).helpInFront, false);
  assert.equal(hold(0, 0.3).helpInFront, true);
  assert.equal(hold(1, 0.1).helpInFront, false, 'back while it is done');
  hold(1, LOOK_SECONDS);
  assert.equal(hold(1, HELP_SECONDS + 0.1).helpInFront, true, 'one way done and held: the other is asked for');
  assert.equal(hold(-1, LOOK_SECONDS + 0.05).phase, 'step_complete');
  assert.equal(runner.snapshot().helpInFront, false);

  // The next move asks for right: still held left, the line stays; right, it goes on once read.
  assert.equal(hold(-1, READ_SECONDS + 0.2).stepId, 'yaw-show');
  assert.equal(hold(1, 0.1).stepId, 'right');
  assert.equal(hold(1, READ_SECONDS - 0.2).phase, 'running', 'its message is readable, though done');
  assert.equal(hold(1, 0.3).phase, 'step_complete');
  assert.equal(hold(-1, READ_SECONDS - 0.2).stepId, 'right');
  assert.equal(hold(-1, 0.3).stepId, 'left');
});
