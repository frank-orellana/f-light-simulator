import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT } from '../src/aircraft.ts';
import { CHECKLISTS, checklistFor } from '../src/checklists.ts';
import { KEY_ACTIONS } from '../src/keys.ts';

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
