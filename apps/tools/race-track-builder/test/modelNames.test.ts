import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS } from '../../../../packages/core/src/model/models.ts';
import gameTrees from '../../asset-pipeline/tree-sets/game-models.json' with { type: 'json' };
import { withGameKind } from '../src/forestTrees.ts';
import { es } from '../src/i18n/modelNames.es.ts';

test('every built-in model has a Spanish name, and no two share one', () => {
  assert.deepEqual(Object.keys(es).sort(), MODELS.map((m) => m.id).sort());
  assert.equal(new Set(Object.values(es)).size, MODELS.length);
});

test('a tree of the game\'s forests has its kind there after its name', () => {
  assert.equal(withGameKind('mapleTree', 'Maple tree'), 'Maple tree (round)');
  assert.equal(withGameKind('blackOak', 'Black oak'), 'Black oak');
  const named = Object.fromEntries(MODELS.filter((m) => withGameKind(m.id, '') !== '').map((m) => [m.id, withGameKind(m.id, '')]));
  assert.deepEqual(named, Object.fromEntries(Object.entries(gameTrees.kinds).map(([kind, { model }]) => [model, ` (${kind})`])));
});
