import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchCatalogue, usesOf, wordsOfId } from '../src/model/catalogue.ts';
import { modelMeshes, trianglesOf } from '../src/model/mesh.ts';
import { modelToJson } from '../src/model/modelJson.ts';
import { MODEL_CATEGORIES, MODEL_THEMES, parseModel } from '../src/model/model.ts';
import { MODELS } from '../src/model/models.ts';

test('wordsOfId: an id as people read it', () => {
  assert.deepEqual(['kerb', 'crawlTunnel', 'brakeBoard3', 'fpvPilot'].map(wordsOfId), ['Kerb', 'Crawl tunnel', 'Brake board 3', 'FPV pilot']);
});

test('searchCatalogue: every word, in any order, accent or capital; the closest names first', () => {
  const list = [
    { id: 'oakTree', name: 'Árbol', category: 'nature', categoryName: 'Naturaleza' }, { id: 'armchair', name: 'Armchair', category: 'indoor' },
    { id: 'chair', name: 'Chair', category: 'indoor' }, { id: 'officeChair', name: 'Office chair', category: 'indoor' },
  ] as const;
  const found = (query: string, category?: 'indoor' | 'nature') => searchCatalogue(list, query, category).map((e) => e.id);
  assert.deepEqual(found('chair'), ['chair', 'officeChair', 'armchair']);
  assert.deepEqual(found('CHAIR off'), ['officeChair']);
  assert.deepEqual(found('arbol'), ['oakTree']);
  assert.deepEqual(found('oak'), ['oakTree'], 'by its id in any language');
  assert.deepEqual(found('natura'), ['oakTree'], 'by its category');
  assert.deepEqual(found('', 'nature'), ['oakTree']);
  assert.deepEqual(found('chair', 'nature'), []);
  assert.equal(found('').length, 4);
});

test('every built-in model has a category, kept in its file; an unknown one is a problem', () => {
  for (const m of MODELS) assert.ok(m.category && MODEL_CATEGORIES.includes(m.category), m.id);
  const kerb = MODELS.find((m) => m.id === 'kerb')!;
  assert.equal(parseModel(JSON.parse(modelToJson(kerb))).category, 'racetrack');
  assert.throws(() => parseModel({ ...kerb, category: 'toys' }), /category/);
});

test('the sets: each has models enough for a map, kept in their files; an unknown one is a problem', () => {
  for (const theme of MODEL_THEMES) assert.ok(MODELS.filter((m) => m.themes?.includes(theme)).length >= 15, theme);
  const gate = MODELS.find((m) => m.id === 'toriiGate')!;
  assert.deepEqual(parseModel(JSON.parse(modelToJson(gate))).themes, ['japaneseGarden']);
  assert.throws(() => parseModel({ ...gate, themes: ['toys'] }), /themes/);
});

test('usesOf: the places that have a model, each once', () => {
  const placed = (...kinds: string[]) => ({ objects: kinds.map((kind, i) => ({ id: `o${i}`, kind, position: [0, 0, 0] as [number, number, number], heading: 0 })) });
  const uses = usesOf([{ name: 'Town', objects: placed('kerb', 'kerb', 'bench') }, { name: 'Karting', objects: placed('kerb') }, { name: 'Empty' }]);
  assert.deepEqual([...uses], [['kerb', ['Town', 'Karting']], ['bench', ['Town']]]);
});

test('minigolf lanes join: the same width and felt height at each open end', () => {
  // Low lane 6 cm, high lane 66 cm; the ramp goes from one to the other.
  const feltAt = (id: string, end: number) => {
    const parts = modelMeshes(MODELS.find((m) => m.id === id)!, 'high').filter((m) => m.part === 'felt');
    let top = 0, half = 0;
    for (const { positions } of parts) for (let i = 0; i < positions.length; i += 3) {
      if (Math.abs(positions[i + 2] - end) < 1e-6) { top = Math.max(top, positions[i + 1]); half = Math.max(half, positions[i]); }
    }
    return [Math.round(top * 1000), Math.round(half * 1000)];
  };
  for (const id of ['golfLane', 'golfHump', 'golfDoubleHump', 'golfZigzag', 'golfPegs', 'golfTunnel', 'golfWindmill', 'golfLoop', 'golfCastle', 'golfWhale', 'golfPipes', 'golfSpinner']) {
    assert.deepEqual([feltAt(id, -1.2), feltAt(id, 1.2)], [[60, 500], [60, 500]], id);
  }
  assert.deepEqual([feltAt('golfRamp', -1.2), feltAt('golfRamp', 1.2), feltAt('golfLaneHigh', 1.2)], [[60, 500], [660, 500], [660, 500]]);
});

test('trianglesOf: counts as modelMeshes draws, by part, copies and groups included', () => {
  for (const m of MODELS) for (const detail of ['high', 'low'] as const) {
    assert.equal(trianglesOf(m, detail).get(''), modelMeshes(m, detail).filter((x) => x.seen !== 'never').reduce((n, x) => n + x.indices.length / 3, 0), `${m.id} ${detail}`);
  }
  const kerb = trianglesOf(MODELS.find((m) => m.id === 'kerb')!, 'high');
  assert.deepEqual([...kerb], [['section/block', 48], ['section', 48], ['', 48]]);
});
