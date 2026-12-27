import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { addMaterial, newModel } from '@f-light/core/model/edits';
import { MODEL_ID, modelToJson } from '@f-light/core/model/modelJson';
// ModelError by the same path as modelFiles.ts takes it: by the package's name it may load as a second
// copy of the module (through node_modules' link, if pnpm relinks it mid-run), and assert.throws's
// instanceof then fails (the audit of 2026-12-22).
import { ModelError } from '../../../../packages/core/src/model/model.ts';
import { MODELS } from '../../../../packages/core/src/model/models.ts';
import { findProp } from '../../../../packages/core/src/props.ts';
import { modelGlb } from '../../asset-pipeline/models/glb.ts';
import { importedPieces, importModel, listModels, listSurfaces, registrySource, saveModel } from '../modelFiles.ts';

const core = join(import.meta.dirname, '../../../../packages/core/src');
const dir = mkdtempSync(join(tmpdir(), 'model-editor-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const dirs = { models: join(dir, 'models'), registry: join(dir, 'models.ts'), glbs: join(dir, 'glbs'), surfaces: join(dir, 'surfaces'), imported: join(dir, 'imported') };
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
  assert.ok(!existsSync(dirs.glbs), 'the game draws them from their files');
  assert.deepEqual(findProp('bench')?.placement, 'object', 'a map saved next can place it');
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

test('importModel: keeps the file, gives a model that saves with its true shapes, and the credit its licence asks for', () => {
  const glb = modelGlb(MODELS.find((m) => m.id === 'footbridge')!, 'high', () => new Uint8Array());
  const about = { origin: 'polypizza', licence: 'CC-BY-4.0', author: 'Someone', url: 'https://example.com/bridge' } as const;
  assert.throws(() => importModel(dirs, 'bridge', glb, about), { message: 'credit' });
  assert.throws(() => importModel(dirs, 'Slide', glb, { ...about, title: 'Bridge' }), { message: 'id' });
  assert.throws(() => importModel(dirs, 'slide', glb, { ...about, title: 'Bridge' }), { message: 'taken' });
  assert.throws(() => importModel(dirs, 'bridge', glb.subarray(0, 10), { ...about, title: 'Bridge' }), /not a \.glb/);
  assert.equal(importedPieces(dirs, 'bridge.glb'), undefined);

  const model = importModel(dirs, 'bridge', glb, { ...about, title: 'Bridge' });
  assert.equal(model.source.credit, '"Bridge" by Someone (https://example.com/bridge), CC BY 4.0, changed');
  assert.ok(!listModels(dirs.models).some((m) => (m as { id: string }).id === 'bridge'), 'not saved yet');
  assert.ok(Object.keys(importedPieces(dirs, 'bridge.glb')!).length);
  assert.equal(importedPieces(dirs, '../models.ts'), undefined);
  saveModel(dirs, 'bridge', modelToJson({ ...model, placing: { surface: 'concrete' } }));
  const { length } = readFileSync(join(dirs.glbs, 'props/bridge.glb'));
  assert.ok(length > glb.length * 0.7, 'the shapes, not their boxes');
});
