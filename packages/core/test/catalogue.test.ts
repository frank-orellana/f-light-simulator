import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchCatalogue, wordsOfId } from '../src/model/catalogue.ts';
import { modelToJson } from '../src/model/modelJson.ts';
import { MODEL_CATEGORIES, parseModel } from '../src/model/model.ts';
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
