import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT } from '../src/aircraft.ts';
import { CHECKLISTS, checklistFor } from '../src/checklists.ts';
import { KEY_ACTIONS } from '../src/keys.ts';
import type { AircraftState } from '../src/flightModel.ts';
import { NEUTRAL } from '../src/input.ts';
import { CHECKLIST_ITEM_READ, CHECKLIST_ITEM_SHOW, checklistItemChecked, checklistSteps } from '../src/lessons/checklist.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { STEP_COMPLETE_PAUSE, TrainingRunner, type LessonDefinition } from '../src/training.ts';

test('checklists: the full-size aircraft have one, RC models and drones none', () => {
  const kinds = Object.fromEntries(AIRCRAFT.map((a) => [a.id, checklistFor(a.category, a.flight?.look.cockpit.cabin)]));
  assert.equal(kinds.tourer, 'airplane');
  assert.equal(kinds.heliPiston, 'helicopter');
  assert.equal(kinds.cadet, undefined);
  assert.equal(kinds.whoop, undefined);
});

test('checklists: ids are unique in each phase and every key is a key action', () => {
  for (const phases of Object.values(CHECKLISTS)) {
    assert.equal(new Set(phases.map((p) => p.id)).size, phases.length);
    for (const p of phases) {
      assert.equal(new Set(p.items.map((i) => i.id)).size, p.items.length, p.id);
      for (const i of p.items) if ('key' in i) assert.ok((KEY_ACTIONS as readonly string[]).includes(i.key), i.key);
    }
  }
});

test('a checklist phase as training steps: seen items wait for the controls, the others are read', () => {
  const steps = checklistSteps('airplane', 'beforeTakeoff');
  assert.deepEqual(steps.map((s) => s.promptKey), CHECKLISTS.airplane[0].items.map((i) => `checklist.airplane.beforeTakeoff.${i.id}`));
  assert.ok(steps.every((s) => s.scoreWeight === 0), 'not graded');
  assert.ok(checklistItemChecked('airplane', 'flaps') && !checklistItemChecked('airplane', 'trim'));
  assert.deepEqual(checklistSteps('airplane', 'nope'), []);

  const lesson: LessonDefinition = { id: 't', track: 'realPlane', recommendedView: 'cockpit', spawn: { anchor: 'mainRunway' }, steps };
  const runner = new TrainingRunner(lesson, TOWN_AIRFIELD, () => 0);
  runner.start();
  const parked: AircraftState = { position: [0, 0, 0], velocity: [0, 0, 0], orientation: [0, 0, 0, 1], rates: [0, 0, 0], onGround: true, crashed: false };
  const tick = (seconds: number, controls = NEUTRAL) => {
    let snap = runner.update(0, parked, controls);
    for (let t = 0; t < seconds; t += 0.05) snap = runner.update(0.05, parked, controls);
    return snap;
  };
  const next = () => tick(STEP_COMPLETE_PAUSE + 0.1);
  // Engine running and parking brake off already: each shows for a moment, then passes.
  assert.equal(tick(CHECKLIST_ITEM_SHOW + 0.1).phase, 'step_complete');
  next();
  assert.equal(tick(CHECKLIST_ITEM_SHOW + 0.1).phase, 'step_complete');
  next();
  // Flaps at full: not done until they come up to a notch.
  const flapsDown = { ...NEUTRAL, aux: { flaps: 1 } };
  assert.equal(tick(3, flapsDown).phase, 'running');
  assert.equal(tick(CHECKLIST_ITEM_SHOW + 0.1, { ...NEUTRAL, aux: { flaps: 1 / 3 } }).phase, 'step_complete');
  next();
  // Trim cannot be seen: read for a few seconds.
  assert.equal(tick(CHECKLIST_ITEM_READ - 0.5).phase, 'running');
  assert.equal(tick(0.6).phase, 'step_complete');
});
