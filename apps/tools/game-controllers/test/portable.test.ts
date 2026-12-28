import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ControllerDb } from '@f-light/core/controllers/db';
import { en } from '../src/i18n/locales/en.ts';
import { blobFromDataUrl, checksToImport, entriesToImport, makePortableFile, parsePortableFile, withoutImportedImage } from '../src/portable.ts';
import { fromTelemetry } from '../src/records.ts';
import type { Seen } from '../src/api.ts';

const tr = en.controllerDb;
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** A controller as the dev screen makes one from telemetry: model, layout, inputs, mapping. */
function controller(name: string) {
  const row: Seen = {
    key: name, installs: 3, lastAt: 0, ids: [name], detectedType: 'gamepad', modelId: null,
    saved: [{ controllerType: 'gamepad', installs: 3, axes: 4, layout: { roll: { channel: 0 }, pitch: { channel: 1 } } }],
  };
  return fromTelemetry(row, 'usb', undefined);
}
function database(): ControllerDb {
  const a = controller('Alpha Pad');
  const b = controller('Bravo Stick');
  return {
    models: [{ ...a.model, image: { mime: 'image/png', updatedAt: 1 } }, b.model],
    inputs: [...a.inputs, ...b.inputs],
    layouts: [a.layout, b.layout],
    mappings: [a.mapping, b.mapping],
    issues: [],
  };
}

test('makePortableFile: the whole database, or one controller with what belongs to it', () => {
  const db = database();
  const [alpha, bravo] = db.models;
  const whole = makePortableFile(db, 'database', undefined, { [alpha.id]: { mime: 'image/png', dataUrl: PNG }, gone: { mime: 'image/png', dataUrl: PNG } });
  assert.deepEqual([whole.format, whole.version, whole.scope], ['f-light-controller-database', 2, 'database']);
  assert.equal(whole.db, db);
  assert.deepEqual(Object.keys(whole.images), [alpha.id]); // images of models not in the file are left out
  const one = makePortableFile(db, 'controller', bravo.id);
  assert.deepEqual(one.db.models.map((m) => m.id), [bravo.id]);
  assert.ok(one.db.inputs.length > 0 && one.db.inputs.every((i) => i.modelId === bravo.id));
  assert.deepEqual(one.db.layouts.map((l) => l.modelId), [bravo.id]);
  assert.deepEqual(one.db.mappings.map((m) => m.layoutId), [one.db.layouts[0].id]);
  assert.throws(() => makePortableFile(db, 'controller', 'nobody'), { message: tr.portableNotFound });
});

test('parsePortableFile: a file made here reads back as it was', () => {
  const db = database();
  const file = makePortableFile(db, 'database', undefined, { [db.models[0].id]: { mime: 'image/png', dataUrl: PNG } });
  const back = parsePortableFile(JSON.stringify(file));
  assert.deepEqual(back.db.models.map((m) => m.id), db.models.map((m) => m.id));
  assert.equal(back.db.inputs.length, db.inputs.length);
  assert.deepEqual(back.images, file.images);
});

test('parsePortableFile: refuses what is not a controller file, or has bad data or images', () => {
  const db = database();
  const [alpha, bravo] = db.models;
  const image = { [alpha.id]: { mime: 'image/png', dataUrl: PNG } };
  const good = makePortableFile(db, 'database', undefined, image);
  const refuses = (value: unknown, message: string) =>
    assert.throws(() => parsePortableFile(typeof value === 'string' ? value : JSON.stringify(value)), (e: Error) => e.message.startsWith(message));
  refuses('{not json', tr.portableInvalidJson);
  refuses([], tr.portableInvalidFile);
  refuses('null', tr.portableInvalidFile);
  refuses({ ...good, format: 'other' }, tr.portableUnsupported);
  refuses({ ...good, version: 1 }, tr.portableUnsupported);
  refuses({ ...good, scope: 'everything' }, tr.portableUnsupported);
  refuses({ ...good, db: { models: 'no' } }, tr.portableInvalidData);
  refuses({ ...good, scope: 'controller' }, tr.portableOneController);
  refuses({ ...good, images: [] }, tr.portableImagesInvalid);
  refuses({ ...good, images: { ...image, nobody: image[alpha.id] } }, tr.portableImageInvalid);
  refuses({ ...good, images: { [alpha.id]: { mime: 'image/svg+xml', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' } } }, tr.portableImageInvalid);
  refuses({ ...good, images: { [alpha.id]: { mime: 'image/png', dataUrl: 'data:image/jpeg;base64,AAAA' } } }, tr.portableImageInvalid);
  refuses({ ...good, images: { [alpha.id]: { mime: 'image/png', dataUrl: 'javascript:alert(1)' } } }, tr.portableImageInvalid);
  refuses({ ...good, images: {} }, tr.portableImageMissing(alpha.name));
  assert.equal(parsePortableFile(JSON.stringify(makePortableFile(db, 'controller', bravo.id))).db.models.length, 1);
});

test('entriesToImport: records not here yet are imported, the rest counted as skipped', () => {
  const db = database();
  const current: ControllerDb = { ...db, models: [db.models[0]], inputs: db.inputs.filter((i) => i.modelId === db.models[0].id) };
  const { entries, skipped } = entriesToImport(makePortableFile(db, 'database'), current);
  const kinds = entries.map((e) => e.kind);
  assert.ok(entries.some((e) => e.value.id === db.models[1].id));
  assert.ok(!entries.some((e) => e.value.id === db.models[0].id));
  assert.equal(entries.length, 1 + db.inputs.filter((i) => i.modelId === db.models[1].id).length);
  assert.equal(skipped, 1 + current.inputs.length + db.layouts.length + db.mappings.length);
  assert.ok(kinds.every((k) => typeof k === 'string'));
});

test('withoutImportedImage: the model without its image, the original untouched', () => {
  const model = database().models[0];
  const copy = withoutImportedImage(model);
  assert.equal('image' in copy, false);
  assert.deepEqual(model.image, { mime: 'image/png', updatedAt: 1 });
  assert.equal(copy.id, model.id);
});

test('blobFromDataUrl: a data URL back to its bytes and type', async () => {
  const blob = await blobFromDataUrl(PNG);
  assert.equal(blob.type, 'image/png');
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())].slice(0, 4), [0x89, 0x50, 0x4e, 0x47]);
});

test('checks go in a whole database\'s file and come back; a file without them still reads', () => {
  const db = database();
  db.models[0] = withoutImportedImage(db.models[0]);
  const tested = { by: 'me', browser: 'firefox 162', os: 'windows', platform: 'web' as const, at: '2026-12-27' };
  const layoutId = db.layouts[0].id;
  const check = { id: `${layoutId}/firefox-windows`, layoutId, system: 'firefox-windows' as const, updatedAt: 1,
    inputs: [{ input: db.inputs.find((i) => i.modelId === db.models[0].id)!.id, result: 'right' as const, mapped: [{ channel: 0 }], tested }] };
  const own = { checks: [check, { ...check, id: 'gone/usb/firefox-windows', layoutId: 'gone/usb' }], answers: [{ id: 'q', answer: 'right' as const, tested, updatedAt: 1 }], owned: [{ id: db.models[1].id, have: true, updatedAt: 1 }] };
  const text = JSON.stringify(makePortableFile(db, 'database', undefined, {}, own));
  const back = parsePortableFile(text);
  assert.deepEqual(back.checks, { ...own, checks: [check] }, 'one about a layout no longer there is left out');
  assert.deepEqual(checksToImport(back, null).map((e) => e.kind), ['check', 'answer', 'owned']);
  assert.deepEqual(checksToImport(back, { checks: [check], answers: [], owned: [] }).map((e) => e.kind), ['answer', 'owned']);
  const without = parsePortableFile(JSON.stringify(makePortableFile(db, 'database')));
  assert.deepEqual([without.checks, checksToImport(without, null)], [undefined, []]);
  assert.equal(makePortableFile(db, 'controller', db.models[0].id, {}, own).checks, undefined);
  assert.throws(() => parsePortableFile(text.replace('"right"', '"fine"')));
});
