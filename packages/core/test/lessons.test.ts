import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, findAircraft } from '../src/aircraft.ts';
import { LESSONS, findLesson, nextLessonInTrack } from '../src/lessons.ts';
import { FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { TrainingRunner, resolveSpawnPose } from '../src/training.ts';
import {
  TUTORIALS,
  TUTORIAL_TRACK_IDS,
  defaultTutorialAircraft,
  findTutorial,
  tutorialsIn,
} from '../src/tutorials.ts';

test('every tutorial in data/tutorials.json has an authored lesson with valid spawns and 100-point grading', () => {
  assert.equal(LESSONS.length, TUTORIALS.length);
  for (const spec of TUTORIALS) {
    const lesson = findLesson(spec.id);
    assert.ok(lesson, `missing authored lesson for ${spec.id}`);
    assert.equal(lesson.track, spec.track);
    assert.ok(lesson.steps.length > 0, `lesson ${lesson.id} must have at least one step`);

    const aircraftId = defaultTutorialAircraft(spec);
    assert.ok(aircraftId, `lesson ${lesson.id} must have a default aircraft`);
    const aircraft = findAircraft(aircraftId);
    assert.ok(aircraft?.flight, `lesson ${lesson.id} default aircraft must have a flight model`);

    const model = createFlightModel(aircraft.flight);
    const session = new FlightSession(TOWN_AIRFIELD, model);
    const groundAt = (x: number, z: number) => session.sim.world.heightAt(x, z);
    const runner = new TrainingRunner(
      lesson,
      TOWN_AIRFIELD,
      groundAt,
      nextLessonInTrack(lesson.id),
    );

    const spawn = runner.start();
    session.resetTo(spawn.at, spawn.heading, spawn.options);
    assert.equal(model.state.crashed, false, `${lesson.id} crashed on initial spawn`);
    if (lesson.spawn.offset && lesson.spawn.offset[1] > 0) {
      assert.equal(model.state.onGround, false, `${lesson.id} airborne spawn should not be on ground`);
    } else {
      assert.equal(model.state.onGround, true, `${lesson.id} ground spawn should be on ground`);
    }

    // Verify every step checkpoint spawns cleanly without crashing and sums to 100 possible points.
    for (const step of lesson.steps) {
      if (step.checkpoint) {
        const cp = resolveSpawnPose(TOWN_AIRFIELD, step.checkpoint, groundAt);
        session.resetTo(cp.at, cp.heading, cp.options);
        assert.equal(model.state.crashed, false, `${lesson.id}/${step.id} checkpoint crashed`);
      }
      runner.skipStep();
    }
    const grade = runner.snapshot().grade;
    assert.ok(grade, `${lesson.id} should produce a grade on completion`);
    const totalPossible = grade.breakdown.reduce((sum, item) => sum + item.possible, 0);
    assert.equal(totalPossible, 100, `${lesson.id} score weights should sum to 100 (got ${totalPossible})`);
  }
});

test('playable tracks are linked sequentially and coming-soon lessons are skipped by nextLessonInTrack', () => {
  for (const track of TUTORIAL_TRACK_IDS) {
    const specs = tutorialsIn(track);
    assert.ok(specs.length >= 3, `track ${track} should have lessons`);
    for (let i = 0; i < specs.length; i++) {
      assert.equal(findTutorial(specs[i].id)?.track, track);
      const nextPlayable = specs.slice(i + 1).find((s) => !s.comingSoon)?.id ?? null;
      assert.equal(nextLessonInTrack(specs[i].id), nextPlayable);
    }
  }
});

test('rc-plane-landing has a smooth monotonic approach guide and rc-plane-turns orb starts ahead of the previous gate', () => {
  const landing = findLesson('rc-plane-landing')!;
  const runner = new TrainingRunner(landing, TOWN_AIRFIELD, () => 0);
  runner.start();
  const guide = runner.snapshot().markers.find((m) => m.kind === 'guide');
  assert.ok(guide?.points && guide.points.length >= 15);
  for (let i = 1; i < guide.points.length; i++) {
    assert.ok(
      guide.points[i][2] > guide.points[i - 1][2],
      `rc-plane-landing guide must progress monotonically forward (index ${i}: ${guide.points[i - 1][2]} -> ${guide.points[i][2]})`,
    );
  }
  assert.ok(guide.points[guide.points.length - 1][2] - guide.points[0][2] >= 240, 'landing approach should have ample length');

  // Verify rc-plane-turns pursuit orb spawns directly in front of fly-back's final gate.
  const turns = findLesson('rc-plane-turns')!;
  const flyBack = turns.steps[1].goal;
  const oval = turns.steps[2].goal;
  assert.equal(flyBack.kind, 'gateSequence');
  assert.equal(oval.kind, 'pursuit');
  const lastGate = flyBack.gates[flyBack.gates.length - 1];
  const h = lastGate.headingOffset ?? 0;
  const dx = oval.waypoints[0][0] - lastGate.at[0];
  const dz = oval.waypoints[0][2] - lastGate.at[2];
  const forwardDot = dx * Math.sin(h) + dz * Math.cos(h);
  const dist = Math.hypot(dx, dz);
  assert.ok(forwardDot > 15 && dist < 50, `orb should start ahead of last gate (forwardDot=${forwardDot.toFixed(1)}, dist=${dist.toFixed(1)})`);
});

test('rc-plane-controls taxi step emits a continuous guide tube starting 1 m ahead of spawn into the stop box', () => {
  const controls = findLesson('rc-plane-controls')!;
  const runner = new TrainingRunner(controls, TOWN_AIRFIELD, () => 0);
  runner.start();
  // Skip the 3 control-check steps (rudder, elevator, ailerons) into step 3 (taxi-gates).
  runner.skipStep();
  runner.skipStep();
  runner.skipStep();
  const snap = runner.snapshot();
  assert.equal(snap.stepId, 'taxi-gates');
  const guide = snap.markers.find((m) => m.kind === 'guide');
  assert.ok(guide?.points && guide.points.length >= 10, 'taxiing lesson should emit a guide tube');
  const spawn = resolveSpawnPose(TOWN_AIRFIELD, controls.steps[3].checkpoint ?? controls.spawn, () => 0);
  const expectedStartX = spawn.at[0] + Math.sin(spawn.heading);
  const expectedStartZ = spawn.at[2] + Math.cos(spawn.heading);
  assert.ok(
    Math.hypot(guide.points[0][0] - expectedStartX, guide.points[0][2] - expectedStartZ) < 0.05,
    `taxi guide should start 1 m ahead of spawn (${expectedStartX}, ${expectedStartZ}), got (${guide.points[0][0]}, ${guide.points[0][2]})`,
  );
  const last = guide.points[guide.points.length - 1];
  assert.ok(last[2] > spawn.at[2] + 90, `taxi guide should reach into the stop box (got end z=${last[2]})`);
});
