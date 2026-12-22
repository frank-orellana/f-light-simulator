import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { addMaterial, newModel } from '@f-light/core/model/edits';
import { MODEL_ID, modelToJson } from '@f-light/core/model/modelJson';
import { ModelError } from '@f-light/core/model/model';
import { listModels, listSurfaces, registrySource, saveModel } from '../modelFiles.ts';

const core = join(import.meta.dirname, '../../../../packages/core/src');
const dir = mkdtempSync(join(tmpdir(), 'model-editor-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const dirs = { models: join(dir, 'models'), registry: join(dir, 'models.ts'), glbs: join(dir, 'glbs'), surfaces: join(dir, 'surfaces') };
mkdirSync(dirs.models);
mkdirSync(dirs.surfaces);

test('MODEL_ID: safe as a file name and in the list', () => {
  for (const ok of ['kerb', 'tyreWall', 'slide2']) assert.ok(MODEL_ID.test(ok), ok);
  for (const bad of ['', 'Kerb', '2slide', 'a-b', '../up', 'a/b', 'a.json', 'x'.repeat(64)]) assert.ok(!MODEL_ID.test(bad), bad);
});

test('models.ts is what the editor would write for the files there are', () => {
  const ids = readdirSync(join(core, 'data/models')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
  assert.equal(readFileSync(join(core, 'model/models.ts'), 'utf8').replaceAll('\r\n', '\n'), registrySource(ids));
});

test('saveModel: writes the file, its glTF files and the list, and reads back', () => {
  assert.deepEqual(saveModel(dirs, 'slide', modelToJson(newModel('slide'))), { saved: 'slide', new: true });
  assert.deepEqual(saveModel(dirs, 'bench', modelToJson(newModel('bench'))), { saved: 'bench', new: true });
  assert.deepEqual(saveModel(dirs, 'slide', modelToJson(newModel('slide'))), { saved: 'slide', new: false });
  assert.deepEqual(listModels(dirs.models), [newModel('bench'), newModel('slide')]);
  assert.deepEqual(readdirSync(join(dirs.glbs, 'props')).sort(), ['bench-low.glb', 'bench.glb', 'slide-low.glb', 'slide.glb']);
  assert.equal(readFileSync(dirs.registry, 'utf8'), registrySource(['bench', 'slide']));
});

test('saveModel: refuses a wrong model, another id, a near-same name and a missing picture, writing nothing', () => {
  const before = readdirSync(dirs.models);
  assert.throws(() => saveModel(dirs, 'other', modelToJson(newModel('slide'))), { message: 'id' });
  assert.throws(() => saveModel(dirs, 'a-b', modelToJson(newModel('a-b'))), { message: 'id' });
  assert.throws(() => saveModel(dirs, 'sLide', modelToJson(newModel('sLide'))), { message: 'taken' });
  assert.throws(() => saveModel(dirs, 'bad', '{"version":1,"id":"bad"}'), ModelError);
  const pictured = addMaterial(newModel('sign'), 'wood', { colour: '#ffffff', texture: { file: 'wood.png', size: 1 } }).model;
  pictured.parts = [{ id: 'b', shape: 'box', size: [1, 1, 1], material: 'wood' }];
  assert.throws(() => saveModel(dirs, 'sign', modelToJson(pictured)), /wood\.png/);
  assert.deepEqual(readdirSync(dirs.models), before);
  assert.deepEqual(listSurfaces(dirs.surfaces), []);
});
