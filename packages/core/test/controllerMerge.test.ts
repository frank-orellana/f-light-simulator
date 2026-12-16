import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDb, type ControllerDb, type KnownInput, type KnownLayout } from '../src/controllers/db.ts';
import { mapChannel, putRecord, removeRecord } from '../src/controllers/edit.ts';
import { isSharedModel, likelyDuplicates, matchInputs, mergeModels } from '../src/controllers/merge.ts';
import { SEED_DB } from '../src/controllers/seed.ts';

const INTO = 'thrustmaster-tflight-hotas-one';
const FROM = 'my-hotas';
const src = [{ kind: 'owner' as const, at: '2026-12-15' }];
const owner = { status: 'guessed' as const, sources: src, editedBy: 'owner' as const, updatedAt: 1 };
const input = (id: string, label: string, more: Partial<KnownInput> = {}): KnownInput =>
  ({ id: `${FROM}/${id}`, modelId: FROM, label, kind: 'button', actions: [], order: 1, ...owner, ...more });

/** The seed with a second entry for its HOTAS, set up by hand. */
function withDuplicate(): ControllerDb {
  const db: ControllerDb = JSON.parse(JSON.stringify(SEED_DB));
  db.models.push({ id: FROM, name: 'My Hotas', type: 'flightstick', ...owner });
  db.inputs.push(input('b2', 'Button F2 (2)', { short: 'F2' }), input('button-b3-9', 'Button B3 (9)'), input('button-13', 'Button Prev (13)'),
    input('stick-x', 'Stick', { kind: 'stick', short: 'Stick' }));
  db.connections.push({ id: `${FROM}/usb`, modelId: FROM, kind: 'usb', ...owner });
  const layout: KnownLayout = {
    id: `${FROM}/usb/here`, connectionId: `${FROM}/usb`, match: { key: '044f:b68d', ids: ['044f-b68d-T.Flight Hotas One'], axes: 10, buttons: 15 }, ...owner,
    channels: [{ input: `${FROM}/button-b3-9`, channel: 18, status: 'guessed', sources: src }, { input: `${FROM}/button-13`, channel: 22, sign: -1, status: 'guessed', sources: src }],
  };
  db.layouts.push(layout);
  db.issues.push({ id: 'x', title: 'x', modelIds: [FROM, INTO], state: 'open', ...owner });
  return db;
}

test('merging: inputs are matched by id, label and button number', () => {
  const m = matchInputs(withDuplicate(), FROM, INTO);
  assert.equal(m[`${FROM}/b2`], `${INTO}/b2`);
  assert.equal(m[`${FROM}/button-b3-9`], `${INTO}/b9`);
  assert.equal(m[`${FROM}/button-13`], null);
});

test('merging: layouts, ids, new inputs and issues move over, valid at every step, and nothing is left behind', () => {
  let db = withDuplicate();
  assert.deepEqual(likelyDuplicates(db, FROM), [INTO]);
  for (const e of mergeModels(db, FROM, INTO, matchInputs(db, FROM, INTO))) {
    const r = putRecord(db, e);
    assert.ok(r.ok, r.ok ? '' : r.error);
    db = r.value;
  }
  db = removeRecord(db, 'model', FROM).db;
  assert.ok(validateDb(db).ok);
  assert.equal(JSON.stringify(db).includes(`"${FROM}`), false);

  const layout = db.layouts.find((l) => l.id === `${INTO}/usb/here`)!;
  assert.deepEqual(layout.match.ids, ['044f-b68d-T.Flight Hotas One']);
  assert.deepEqual(layout.channels.map((c) => [c.input, c.channel, c.sign]), [[`${INTO}/b9`, 18, undefined], [`${INTO}/button-13`, 22, -1]]);
  assert.deepEqual(db.issues.find((i) => i.id === 'x')!.modelIds, [INTO]);
  assert.equal(db.connections.filter((c) => c.modelId === INTO).length, 1, 'the same kind of connection is shared');

  const b2 = db.inputs.find((i) => i.id === `${INTO}/b2`)!;
  assert.equal(b2.label, 'Button F2 (2)', 'what the owner wrote wins over a guess of the seed');
  assert.ok(b2.actions.length, 'and keeps the actions only the other had');
  const x = db.inputs.find((i) => i.id === `${INTO}/stick-x`)!;
  assert.equal(x.label, 'Stick (left/right)', 'a looked up fact wins over a guess');
  assert.equal(x.short, 'Stick', 'filled in from the other');
});

test('merging: two inputs cannot become one, and a layout replaces only an empty one for its system', () => {
  const db = withDuplicate();
  const both = { ...matchInputs(db, FROM, INTO), [`${FROM}/button-13`]: `${INTO}/b9` };
  const l = mergeModels(db, FROM, INTO, both).find((e) => e.kind === 'layout')!.value as KnownLayout;
  assert.equal(new Set(l.channels.map((c) => c.input)).size, 2);

  const twin = { ...db.layouts.at(-1)!, id: `${INTO}/usb/here`, connectionId: `${INTO}/usb` };
  const full: KnownLayout = { ...twin, channels: [{ input: `${INTO}/b1`, channel: 10, status: 'guessed', sources: src }] };
  const idWith = (t: KnownLayout) => mergeModels({ ...db, layouts: [...db.layouts, t] }, FROM, INTO, both).find((e) => e.kind === 'layout')!.value.id;
  assert.equal(idWith({ ...twin, channels: [] }), `${INTO}/usb/here`);
  assert.equal(idWith(full), `${INTO}/usb/here-2`);
});

test('two inputs can each have one way of a hat; the same way has one input', () => {
  const fact = (id: string, hat: 'x' | 'y') => ({ input: id, channel: 9, hat, status: 'guessed' as const, sources: src });
  const both = mapChannel([fact('m/side', 'x')], fact('m/up', 'y'));
  assert.deepEqual([both.channels.length, both.replaced], [2, []]);
  assert.deepEqual(mapChannel(both.channels, fact('m/other', 'x')).replaced, ['m/side']);
});

test('an id many controllers share never makes two entries duplicates', () => {
  const db = withDuplicate();
  db.layouts.find((l) => l.id === `${FROM}/usb/here`)!.match = { key: 'xinput', ids: ['xinput'] };
  assert.deepEqual(likelyDuplicates(db, FROM), []);
  assert.deepEqual(likelyDuplicates(db, 'xinput-gamepad'), []);
  assert.equal(isSharedModel(db, 'xinput-gamepad'), true);
  assert.equal(isSharedModel(db, INTO), false);
});
