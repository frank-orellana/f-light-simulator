import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseModel } from '../../../../packages/core/src/model/model.ts';
import { treeSolids } from '../../../../packages/core/src/trees.ts';
import { piecesOf } from './modelFiles.ts';
import { treeLevels, treeMeshes } from './treeSet.ts';

const library = (id: string) => {
  const model = parseModel(JSON.parse(readFileSync(join(import.meta.dirname, '../../../../packages/core/src/data/models', `${id}.json`), 'utf8')));
  return { model, pieces: piecesOf(model) };
};
const triangles = ({ meshes }: ReturnType<typeof treeMeshes>) => meshes.reduce((sum, m) => sum + m.index.length / 3, 0);
const maple = library('mapleTree');

test("a library tree's levels are the set's, medium and ultra too once a part names them", () => {
  const levels = treeLevels('round', { model: 'mapleTree' }, maple, () => 0);
  assert.deepEqual(levels.map(([level]) => level), ['low', 'high']);
  assert.ok(triangles(levels[0][1]) < triangles(levels[1][1]));
  const more = maple.model.parts.map((part) => part.detail === 'high' ? { ...part, detail: ['high' as const, 'ultra' as const] } : part);
  const parts = [...more, { ...more.find((part) => part.detail !== 'low')!, detail: 'ultra' as const }];
  assert.deepEqual(treeLevels('round', { model: 'mapleTree' }, { ...maple, model: { ...maple.model, parts } }, () => 0).map(([level]) => level), ['low', 'high', 'ultra']);
});

test('a tree whose lower level is no lighter has one level', () => {
  const parts = maple.model.parts.filter((part) => part.detail !== 'low').map((part) => ({ ...part, detail: undefined }));
  assert.deepEqual(treeLevels('round', { model: 'mapleTree' }, { ...maple, model: { ...maple.model, parts } }, () => 0).map(([level]) => level), ['high']);
});

test('any model stands on the ground, as tall and wide as its set says', () => {
  const size = (source: object) => {
    const at = treeMeshes('tall', { model: 'mapleTree', ...source }, maple, () => 0).meshes.flatMap((m) => m.index.map((i) => m.at[i]));
    return { top: Math.max(...at.map((p) => p[1])), foot: Math.min(...at.map((p) => p[1])), wide: Math.max(...at.map((p) => p[0])) };
  };
  const own = size({}), half = size({ tall: 0.5 }), sunk = size({ sink: 0.3 });
  assert.ok(Math.abs(own.top - treeSolids('tall').height) < 1e-6 && Math.abs(own.foot) < 0.05);
  assert.ok(Math.abs(half.top - 0.5) < 1e-6 && Math.abs(half.wide / own.wide - 0.5 / own.top) < 1e-6);
  assert.ok(Math.abs(sunk.top - own.top) < 1e-6 && sunk.foot < 0);
});

test('a model with no leaves is refused, with the materials to choose from', () => {
  assert.throws(() => treeMeshes('round', { model: 'mapleTree', leaves: [] }, maple, () => 0), /name their materials in "leaves"/);
});
