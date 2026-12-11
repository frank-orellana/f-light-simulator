import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CADET } from '../src/aircraft.ts';
import { ComponentAirplane } from '../src/airplane.ts';
import { LESSONS, findLesson, nextLessonInTrack } from '../src/lessons.ts';
import { FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { TrainingRunner } from '../src/training.ts';
import { findTutorial, tutorialsIn } from '../src/tutorials.ts';

test('every authored lesson matches a valid TutorialSpec, has steps, and spawns cleanly on TOWN_AIRFIELD', () => {
  assert.ok(LESSONS.length >= 4);
  for (const lesson of LESSONS) {
    const spec = findTutorial(lesson.id);
    assert.ok(spec, `lesson ${lesson.id} must exist in data/tutorials.json`);
    assert.equal(lesson.track, spec.track);
    assert.ok(lesson.steps.length > 0, `lesson ${lesson.id} must have at least one step`);

    const model = new ComponentAirplane(CADET);
    const session = new FlightSession(TOWN_AIRFIELD, model);
    const runner = new TrainingRunner(
      lesson,
      TOWN_AIRFIELD,
      (x, z) => session.sim.world.heightAt(x, z),
      nextLessonInTrack(lesson.id),
    );
    const spawn = runner.start();
    session.resetTo(spawn.at, spawn.heading, spawn.options);
    assert.equal(model.state.crashed, false);
    if (lesson.spawn.offset && lesson.spawn.offset[1] > 0) {
      assert.equal(model.state.onGround, false);
    } else {
      assert.equal(model.state.onGround, true);
    }
  }
});

test('all 4 RC plane lessons are authored and linked sequentially', () => {
  const rcIds = tutorialsIn('rcPlane').map((t) => t.id);
  for (const id of rcIds) assert.ok(findLesson(id), `missing lesson for ${id}`);
  assert.equal(nextLessonInTrack('rc-plane-controls'), 'rc-plane-takeoff');
  assert.equal(nextLessonInTrack('rc-plane-takeoff'), 'rc-plane-turns');
  assert.equal(nextLessonInTrack('rc-plane-turns'), 'rc-plane-landing');
  assert.equal(nextLessonInTrack('rc-plane-landing'), null);
});
