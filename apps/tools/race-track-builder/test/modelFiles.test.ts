import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
import { addSurface, deleteModel, describeSurfaces, importedPieces, importModel, listModels, listSurfaces, ModelInUse, registrySource, saveModel } from '../modelFiles.ts';
import { spanishNames, withName, withoutName } from '../modelNamesFile.ts';

const core = join(import.meta.dirname, '../../../../packages/core/src');
const dir = mkdtempSync(join(tmpdir(), 'model-editor-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const dirs = {
  root: dir, models: join(dir, 'packages/core/src/data/models'), registry: join(dir, 'packages/core/src/model/models.ts'), glbs: join(dir, 'glbs'), surfaces: join(dir, 'surfaces'),
  imported: join(dir, 'imported'), names: join(dir, 'modelNames.es.ts'), deleted: join(dir, '.cache/deleted-models'),
};
execFileSync('git', ['init', '-q', dir]); // the names in code are looked for with git grep
const NAMES = "export const es = {\n  // street\n  lamp: 'Farola', flag: 'Bandera',\n  // nature\n};\n";
writeFileSync(dirs.names, NAMES);
mkdirSync(dirs.models, { recursive: true });
mkdirSync(dirname(dirs.registry));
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
  assert.deepEqual(saveModel(dirs, 'slide', modelToJson(newModel('slide')), 'El slide'), { saved: 'slide', new: true });
  assert.deepEqual(saveModel(dirs, 'bench', modelToJson(newModel('bench')), 'El bench'), { saved: 'bench', new: true });
  assert.deepEqual(saveModel(dirs, 'slide', modelToJson(newModel('slide')), 'El slide'), { saved: 'slide', new: false });
  assert.deepEqual(listModels(dirs.models), [newModel('bench'), newModel('slide')]);
  assert.ok(!existsSync(dirs.glbs), 'the game draws them from their files');
  assert.deepEqual(findProp('bench')?.placement, 'object', 'a map saved next can place it');
  assert.equal(readFileSync(dirs.registry, 'utf8'), registrySource(['bench', 'slide']));
  assert.deepEqual(spanishNames(readFileSync(dirs.names, 'utf8')), { lamp: 'Farola', flag: 'Bandera', slide: 'El slide', bench: 'El bench' });
});

test('saveModel: refuses a wrong model, another id, a near-same name and a missing picture, writing nothing', () => {
  const before = readdirSync(dirs.models);
  assert.throws(() => saveModel(dirs, 'other', modelToJson(newModel('slide')), 'El other'), { message: 'id' });
  assert.throws(() => saveModel(dirs, 'a-b', modelToJson(newModel('a-b')), 'El a-b'), { message: 'id' });
  assert.throws(() => saveModel(dirs, 'sLide', modelToJson(newModel('sLide')), 'El sLide'), { message: 'taken' });
  assert.throws(() => saveModel(dirs, 'bad', '{"version":1,"id":"bad"}'), ModelError);
  const pictured = addMaterial(newModel('sign'), 'wood', { colour: '#ffffff', texture: { file: 'wood.png', size: 1 } }).model;
  pictured.parts = [{ id: 'b', shape: 'box', size: [1, 1, 1], material: 'wood' }];
  assert.throws(() => saveModel(dirs, 'sign', modelToJson(pictured), 'El sign'), /wood\.png/);
  assert.throws(() => saveModel(dirs, 'swing', modelToJson(newModel('swing'))), { message: 'name' });
  assert.throws(() => saveModel(dirs, 'swing', modelToJson(newModel('swing')), ' El slide '), { message: 'nameTaken' });
  assert.deepEqual(readdirSync(dirs.models), before);
  assert.deepEqual(listSurfaces(dirs.surfaces), []);
});

test('addSurface: keeps a picture and where it is from; a model with it gets glTF files; deleting that model takes both', () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]), jpg = Uint8Array.from([0xff, 0xd8, 0xff, 1]), list = join(dirs.surfaces, 'README.md');
  writeFileSync(list, '# Pictures\n');
  assert.equal(addSurface(dirs, 'bark', jpg, 'https://ambientcg.com/view?id=Bark012'), 'bark.jpg');
  assert.equal(addSurface(dirs, 'leaves', png), 'leaves.png');
  const both = '# Pictures\n- `bark.jpg`: CC0, <https://ambientcg.com/view?id=Bark012>\n- `leaves.png`: our own\n';
  assert.equal(readFileSync(list, 'utf8'), both);
  for (const [id, bytes, page, why] of [
    ['../up', png, '', 'id'], ['Bark', jpg, '', 'id'], ['bark', png, '', 'taken'], ['note', new Uint8Array(20), '', 'picture'],
    ['big', Uint8Array.from({ length: 1_000_001 }, (_, i) => jpg[i] ?? 0), '', 'large'], ['wood', jpg, 'ambientcg', 'page'], ['wood', jpg, 'https://a.b\n- x', 'page'],
  ] as const) assert.throws(() => addSurface(dirs, id, bytes, page), { message: why }, why);
  assert.deepEqual([listSurfaces(dirs.surfaces), readFileSync(list, 'utf8')], [['bark.jpg', 'leaves.png'], both]);
  writeFileSync(join(dirs.surfaces, 'sign-1.png'), 'x');
  assert.deepEqual(describeSurfaces(dirs), [
    { file: 'bark.jpg', bytes: 4, from: 'https://ambientcg.com/view?id=Bark012' }, { file: 'leaves.png', bytes: 9, from: 'own' }, { file: 'sign-1.png', bytes: 1 },
  ]);
  rmSync(join(dirs.surfaces, 'sign-1.png'));

  const bush = addMaterial(newModel('bush'), 'leaf', { colour: '#ffffff', bothSides: true, texture: { file: 'leaves.png', size: 1, cutout: true } }).model;
  saveModel(dirs, 'bush', modelToJson({ ...bush, placing: { surface: 'tree' }, parts: [{ id: 'b', shape: 'box', size: [1, 1, 1], material: 'leaf' }] }), 'El arbusto');
  assert.ok(findProp('bush')?.model && existsSync(join(dirs.glbs, 'props/bush-low.glb')), 'the game draws the picture');
  assert.ok(deleteModel(dirs, 'bush').files.includes('surfaces/leaves.png'));
  assert.equal(readFileSync(list, 'utf8'), both.split('\n').filter((l) => !l.includes('leaves')).join('\n'));
  rmSync(join(dirs.surfaces, 'bark.jpg'));
  rmSync(list);
  rmSync(dirs.glbs, { recursive: true });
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
  saveModel(dirs, 'bridge', modelToJson({ ...model, placing: { surface: 'concrete' } }), 'El bridge');
  const { length } = readFileSync(join(dirs.glbs, 'props/bridge.glb'));
  assert.ok(length > glb.length * 0.7, 'the shapes, not their boxes');
});

test('the names file: a name goes under its category, and comes out again', () => {
  const one = withName(NAMES, 'pine', "L'arbre \\ de  Nadal", 'nature');
  assert.equal(one, NAMES.replace('// nature\n', "// nature\n  pine: 'L\\'arbre \\\\ de Nadal',\n"));
  assert.equal(spanishNames(one).pine, "L'arbre \\ de Nadal");
  assert.equal(withoutName(one, 'pine'), NAMES);
  assert.equal(withoutName(NAMES, 'lamp'), NAMES.replace("lamp: 'Farola', ", ''));
  assert.equal(withoutName(NAMES, 'lam'), NAMES);
});

const write = (file: string, data: unknown) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), typeof data === 'string' ? data : JSON.stringify(data));
};
const refusal = (id: string, checked = false) => {
  try {
    deleteModel(dirs, id, checked);
  } catch (e) {
    assert.ok(e instanceof ModelInUse, String(e));
    return e.references;
  }
  assert.fail('deleted');
};

test('deleteModel: refuses while a map, course, draft, model, aircraft or import uses it, naming them', () => {
  const data = 'packages/core/src/data', used = { props: [{ kind: 'slide', at: [0, 0] }] };
  const files = [`${data}/maps/park.json`, `${data}/tracks/run.json`, 'content/drafts/maps/new.json', 'content/drafts/tracks/new.json'];
  for (const file of files) write(file, used);
  write(`${data}/tracks/other.json`, { gates: [{ kind: 'slide' }] }); // a gate's kind, not a model
  write(`${data}/models/yard.json`, { ...newModel('yard'), parts: [{ id: 'g', shape: 'group', from: 'slide', parts: newModel('slide').parts }] });
  write('apps/web/slide.ts', "import s from '../data/models/slide.json';\n");
  assert.deepEqual(refusal('slide', true), { uses: [...files, `${data}/models/yard.json`, 'apps/web/slide.ts:1'], mentions: [] });
  for (const file of [...files, `${data}/tracks/other.json`, `${data}/models/yard.json`, 'apps/web/slide.ts']) rmSync(join(dir, file));

  write(`${data}/models/cadet.json`, newModel('cadet'));
  assert.deepEqual(refusal('cadet', true).uses, ['aircraft cadet']);
  rmSync(join(dirs.models, 'cadet.json'));
  assert.ok(existsSync(join(dirs.models, 'slide.json')));
});

test('deleteModel: a mention in code stops it until it was looked at', () => {
  write('apps/web/toys.ts', "// slides\nconst toys = ['slide', 'slides'];\nconst file = 'props/slide-low.glb';\n");
  assert.deepEqual(refusal('slide'), { uses: [], mentions: ['apps/web/toys.ts:2', 'apps/web/toys.ts:3'] });
  assert.equal(deleteModel(dirs, 'slide', true).deleted, 'slide');
  rmSync(join(dir, 'apps/web/toys.ts'));
});

test('deleteModel: takes its files, its line and its name, leaves what others share, and keeps a copy', () => {
  for (const name of ['own.png', 'shared.png']) writeFileSync(join(dirs.surfaces, name), name);
  const pictured = (id: string, files: string[]) => files.reduce((m, file) => addMaterial(m, file.slice(0, -4), { colour: '#ffffff', texture: { file, size: 1 } }).model, newModel(id));
  const [sign, wall] = [pictured('sign', ['own.png', 'shared.png']), pictured('wall', ['shared.png'])];
  for (const m of [sign, wall]) writeFileSync(join(dirs.models, `${m.id}.json`), modelToJson(m));
  saveModel(dirs, 'bench', modelToJson(newModel('bench')));
  writeFileSync(dirs.names, withName(readFileSync(dirs.names, 'utf8'), 'sign', 'Letrero'));

  const { files, kept } = deleteModel(dirs, 'sign');
  assert.deepEqual(files, ['packages/core/src/data/models/sign.json', 'surfaces/own.png']);
  assert.ok(files.every((file) => !existsSync(join(dir, file)) && existsSync(join(kept, file))));
  assert.equal(readFileSync(join(kept, files[0]), 'utf8'), modelToJson(sign));
  assert.equal(readFileSync(join(kept, 'spanish-name.txt'), 'utf8'), 'Letrero\n');
  assert.deepEqual(listSurfaces(dirs.surfaces), ['shared.png']);
  assert.equal(readFileSync(dirs.registry, 'utf8'), registrySource(['bench', 'bridge', 'wall']));
  assert.ok(!Object.hasOwn(spanishNames(readFileSync(dirs.names, 'utf8')), 'sign'));

  const bridge = deleteModel(dirs, 'bridge');
  assert.ok(bridge.files.includes('imported/bridge.glb') && bridge.files.includes('glbs/props/bridge.glb'), String(bridge.files));
  assert.equal(findProp('bridge'), undefined, 'a map saved next cannot place it');
});

test('deleteModel: only a model there is, never a path', () => {
  write('packages/core/src/data/secret.json', newModel('secret'));
  for (const bad of ['', 'nothing', '../secret', '..\\secret', 'Bench', 'bench.json', '/bench']) assert.throws(() => deleteModel(dirs, bad, true), { message: 'id' }, bad);
  assert.ok(existsSync(join(dir, 'packages/core/src/data/secret.json')));
});
