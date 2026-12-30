import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS } from '../../../../packages/core/src/model/models.ts';
import { hasSeasons, leafLook, SEASONS } from '../src/forestTrees.ts';

const looks = (id: string, season: typeof SEASONS[number]) => {
  const model = MODELS.find((m) => m.id === id)!;
  return Object.keys(model.materials).map((name) => leafLook(model, name, season)).filter((l) => l !== undefined);
};

test('every forest tree has leaves that change with the season, and none in summer', () => {
  for (const { id } of MODELS.filter(hasSeasons)) {
    for (const season of SEASONS) assert.equal(looks(id, season).length > 0, season !== 'summer', `${id} in ${season}`);
  }
});

test('in winter the broadleaf trees are bare, and the evergreens are not', () => {
  const bare = MODELS.filter((m) => hasSeasons(m) && looks(m.id, 'winter').includes('bare')).map((m) => m.id).sort();
  assert.deepEqual(bare, ['birchClump', 'birchTree', 'blackOak', 'cambridgeOak', 'forestBush', 'lombardyPoplar', 'mapleTree', 'spreadingOak', 'tallMaple', 'weepingWillow']);
});

test('only forest trees have seasons', () => {
  assert.equal(leafLook({ id: 'bonsai', category: 'nature' }, 'leaves', 'autumn'), undefined);
});
