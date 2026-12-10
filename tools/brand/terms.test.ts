import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findBrandTerms } from './terms.ts';

test('brand terms: whole names found in any case, ordinary words left alone', () => {
  const found = (s: string) => findBrandTerms(s).map((f) => f.term.toLowerCase());
  assert.deepEqual(found('A Robinson R22 Beta II'), ['robinson', 'r22']);
  assert.deepEqual(found('the T-REX 450 and a trex'), ['t-rex', 'trex']);
  assert.deepEqual(found('built by Airbus, ex-Eurocopter'), ['airbus', 'eurocopter']);
  assert.deepEqual(found('BELL 206 JetRanger'), ['bell 206', 'jetranger']);
  // Not brand names: CSS, an icon, parts of longer words.
  assert.deepEqual(found('align-items: center; .bell-icon; fr220 r220; goblins; Alignment'), []);
  assert.deepEqual(found('Piston Trainer, 450 Electric Sport'), []);
});
