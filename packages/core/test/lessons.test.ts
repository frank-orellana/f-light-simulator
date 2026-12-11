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
