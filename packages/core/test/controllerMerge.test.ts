import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDb, type ControllerDb, type KnownInput, type BrowserMapping } from '../src/controllers/db.ts';
import { mapChannel, putRecord, removeRecord, seedImport, withModelsOf } from '../src/controllers/edit.ts';
import { ACTION_MODE } from '../src/controllers/db.ts';
import { bestLayout, controlsFromMapping } from '../src/controllers/match.ts';
import { centredHere, readControls, type InputName } from '../src/input.ts';
import { gamepadParts, partsByChannel } from '../src/controllers/gamepadParts.ts';
import { inputsToCopy, isSharedModel, likelyDuplicates, matchInputs, mergeModels } from '../src/controllers/merge.ts';
import { layoutProblems } from '../src/controllers/layouts.ts';
import { SEED_DB } from '../src/controllers/seed.ts';

const INTO = 'thrustmaster-tflight-hotas-one';
const FROM = 'my-hotas';
const src = [{ kind: 'owner' as const, at: '2026-12-15' }];
const owner = { status: 'guessed' as const, sources: src, editedBy: 'owner' as const, updatedAt: 1 };
const input = (id: string, label: string, more: Partial<KnownInput> = {}): KnownInput =>
  ({ id: `${FROM}/${id}`, modelId: FROM, label, kind: 'button', actions: [], order: 1, ...owner, ...more });

test('the parts of a connected gamepad: by the standard layout, else by its own in the database', () => {
  assert.deepEqual([0, 3, 4, 7, 20].map((c) => partsByChannel({ standard: true, axes: 4 }).get(c)), ['left-x', 'right-y', 'a', 'y', 'guide']);
  assert.equal(partsByChannel({ standard: false, axes: 4 }).size, 0, 'nothing known, nothing guessed');
  const layout = SEED_DB.mappings.find((l) => l.layoutId.startsWith('xinput-gamepad/'))!;
  const moved = { ...layout, channels: layout.channels.map((c) => ({ ...c, channel: c.channel + 2 })) };
  const parts = partsByChannel({ standard: false, axes: 6 }, { db: SEED_DB, modelId: 'xinput-gamepad', mapping: moved });
  assert.equal(parts.get(2), 'left-x');
  assert.equal(parts.get(0), undefined);
});

/** The seed with a second entry for its HOTAS, set up by hand. */
function withDuplicate(): ControllerDb {
  const db: ControllerDb = JSON.parse(JSON.stringify(SEED_DB));
  db.models.push({ id: FROM, name: 'My Hotas', type: 'flightstick', ...owner });
  db.inputs.push(input('b2', 'Button F2 (2)', { short: 'F2' }), input('button-b3-9', 'Button B3 (9)'), input('button-13', 'Button Prev (13)'),
    input('stick-x', 'Stick', { kind: 'stick', short: 'Stick' }));
  db.layouts.push({ id: `${FROM}/usb`, modelId: FROM, kind: 'usb', names: ['044f:b68d', '044f-b68d-T.Flight Hotas One'], ...owner });
  const layout: BrowserMapping = {
    id: `${FROM}/usb/here`, layoutId: `${FROM}/usb`, when: { axes: 10, buttons: 15 }, ...owner,
    channels: [{ input: `${FROM}/button-b3-9`, channel: 18, status: 'guessed', sources: src }, { input: `${FROM}/button-13`, channel: 22, sign: -1, status: 'guessed', sources: src }],
  };
  db.mappings.push(layout);
  db.issues.push({ id: 'x', title: 'x', modelIds: [FROM, INTO], state: 'open', ...owner });
  return db;
}

test('merging: inputs are matched by id, label and button number', () => {
  const m = matchInputs(withDuplicate(), FROM, INTO);
  assert.equal(m[`${FROM}/b2`], `${INTO}/b2`);
  assert.equal(m[`${FROM}/button-b3-9`], `${INTO}/b9`);
  assert.equal(m[`${FROM}/button-13`], null);
});

test('merging: mappings, names, new inputs and issues move over, valid at every step, and nothing is left behind', () => {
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

  const layout = db.mappings.find((l) => l.id === `${INTO}/usb/pc`)!; // it had one for any browser, empty
  assert.deepEqual(layout.when, { axes: 10, buttons: 15 });
  assert.ok(db.layouts.find((l) => l.id === `${INTO}/usb`)!.names.includes('044f-b68d-T.Flight Hotas One'));
  assert.deepEqual(layout.channels.map((c) => [c.input, c.channel, c.sign]), [[`${INTO}/b9`, 18, undefined], [`${INTO}/button-13`, 22, -1]]);
  assert.deepEqual(db.issues.find((i) => i.id === 'x')!.modelIds, [INTO]);
  assert.equal(db.layouts.filter((c) => c.modelId === INTO).length, 1, 'the layout of the same kind is shared');

  const b2 = db.inputs.find((i) => i.id === `${INTO}/b2`)!;
  assert.equal(b2.label, 'Button F2 (2)', 'what the owner wrote wins over a guess of the seed');
  assert.ok(b2.actions.length, 'and keeps the actions only the other had');
  const x = db.inputs.find((i) => i.id === `${INTO}/stick-x`)!;
  assert.equal(x.label, 'Stick (left/right)', 'a looked up fact wins over a guess');
  assert.equal(x.short, 'Stick', 'filled in from the other');
});

test('merging: two controls cannot become one input', () => {
  const db = withDuplicate();
  const both = { ...matchInputs(db, FROM, INTO), [`${FROM}/button-13`]: `${INTO}/b9` };
  const m = mergeModels(db, FROM, INTO, both).find((e) => e.kind === 'mapping')!.value as BrowserMapping;
  assert.equal(new Set(m.channels.map((c) => c.input)).size, 2);
});

test('merging: two mappings for the same browsers become one when they agree, else the layout stays apart', () => {
  const merged = (channels: [string, number][], when = { axes: 10, buttons: 15 }) => {
    let db = withDuplicate();
    const theirs = db.mappings.find((m) => m.id === `${INTO}/usb/pc`)!;
    theirs.when = when;
    theirs.channels = channels.map(([id, channel]) => ({ input: `${INTO}/${id}`, channel, status: 'tested', tested: { by: 'me', browser: 'edge 160', os: 'windows', platform: 'web', at: '2026-12-24' }, sources: src }));
    for (const e of mergeModels(db, FROM, INTO, matchInputs(db, FROM, INTO))) { const r = putRecord(db, e); assert.ok(r.ok); db = r.value; }
    db = removeRecord(db, 'model', FROM).db;
    assert.ok(validateDb(db).ok);
    assert.deepEqual(layoutProblems(db), []);
    return db.mappings.filter((m) => m.layoutId.startsWith(`${INTO}/`)).map((m) => [m.layoutId, m.channels.map((c) => c.channel)]);
  };
  assert.deepEqual(merged([['b1', 10], ['b9', 18]]), [[`${INTO}/usb`, [10, 18, 22]]], 'one, with what only the other had');
  assert.deepEqual(merged([['b9', 17]]), [[`${INTO}/usb`, [17]], [`${INTO}/usb-2`, [18, 22]]], 'B9 elsewhere: both kept');
  assert.deepEqual(merged([['b9', 18]], { axes: 8, buttons: 15 }), [[`${INTO}/usb`, [18]], [`${INTO}/usb-2`, [18, 22]]], 'other counts: channels mean other things');
});

test('merging: a browser mapping moves whole, as it may get another default', () => {
  const db = withDuplicate();
  const any = db.mappings.at(-1)!;
  db.mappings.push({ ...any, id: `${FROM}/usb/firefox`, when: { ...any.when, browser: 'gecko' }, channels: [{ ...any.channels[0]!, channel: 17 }] });
  const out = mergeModels(db, FROM, INTO, matchInputs(db, FROM, INTO)).filter((e) => e.kind === 'mapping').map((e) => e.value as BrowserMapping);
  assert.deepEqual(out.map((m) => [m.when.browser, m.channels.map((c) => c.channel)]), [[undefined, [18, 22]], ['gecko', [17, 22]]]);
});

test('two inputs can each have one way of a hat; the same way has one input', () => {
  const fact = (id: string, hat: 'x' | 'y') => ({ input: id, channel: 9, hat, status: 'guessed' as const, sources: src });
  const both = mapChannel([fact('m/side', 'x')], fact('m/up', 'y'));
  assert.deepEqual([both.channels.length, both.replaced], [2, []]);
  assert.deepEqual(mapChannel(both.channels, fact('m/other', 'x')).replaced, ['m/side']);
});

test('an id many controllers share never makes two entries duplicates', () => {
  const db = withDuplicate();
  db.layouts.find((l) => l.id === `${FROM}/usb`)!.names = ['xinput'];
  assert.deepEqual(likelyDuplicates(db, FROM), []);
  assert.deepEqual(likelyDuplicates(db, 'xinput-gamepad'), []);
  assert.equal(isSharedModel(db, 'xinput-gamepad'), true);
  assert.equal(isSharedModel(db, INTO), false);
});

const XINPUT = 'xinput-gamepad', XBOX = 'xbox-one';
/** The seed with an Xbox One pad whose inputs a player's setup named by number. */
function withXbox(): ControllerDb {
  const db: ControllerDb = JSON.parse(JSON.stringify(SEED_DB));
  db.models.push({ id: XBOX, name: 'Xbox One Game Controller', type: 'gamepad', ...owner });
  const named: [string, string, number][] = [['axis-1', 'Axis 1', 0], ['axis-2', 'Axis 2', 1], ['button-a', 'Button A', 4], ['button-6', 'Button 6', 9], ['button-7', 'Left Trigger', 10], ['button-13', 'D-PAD UP', 16]];
  for (const [id, label] of named) db.inputs.push({ ...input(id, label), id: `${XBOX}/${id}`, modelId: XBOX, actions: [{ name: 'view', status: 'guessed', sources: src }] });
  db.layouts.push({ id: `${XBOX}/usb`, modelId: XBOX, kind: 'usb', names: ['Xbox One Game Controller'], ...owner });
  db.mappings.push({ id: `${XBOX}/usb/here`, layoutId: `${XBOX}/usb`, when: { standard: true, axes: 4, buttons: 17 }, ...owner,
    channels: named.map(([id,, channel]) => ({ input: `${XBOX}/${id}`, channel, status: 'guessed' as const, sources: src })) });
  return db;
}
const partsOf = (db: ControllerDb, id: string) => [...gamepadParts(db, id).values()];

test('a gamepad\'s inputs are known by their part, however they are named', () => {
  const db = withXbox();
  assert.deepEqual(partsOf(db, XBOX), ['left-x', 'left-y', 'a', 'rb', 'lt', 'up']);
  assert.equal(new Set(partsOf(db, XINPUT)).size, 20);
  assert.equal(gamepadParts(db, 'nintendo-switch-pro').get('nintendo-switch-pro/b'), 'a', 'by place, not by the letter on it');
  assert.equal(gamepadParts(db, INTO).size, 0, 'only gamepads');
  const m = matchInputs(db, XINPUT, XBOX);
  assert.deepEqual([m[`${XINPUT}/rb`], m[`${XINPUT}/lt`], m[`${XINPUT}/x`]], [`${XBOX}/button-6`, `${XBOX}/button-7`, null]);
});

test('copying inputs adds only the parts a gamepad lacks, once', () => {
  const db = withXbox();
  const added = inputsToCopy(db, XINPUT, XBOX, src[0]);
  assert.equal(added.length, 14);
  assert.ok(added.every((i) => i.status === 'guessed' && i.modelId === XBOX));
  db.inputs.push(...added);
  assert.ok(validateDb(db).ok);
  assert.equal(new Set(partsOf(db, XBOX)).size, 20);
  assert.deepEqual(inputsToCopy(db, XINPUT, XBOX, src[0]), []);
});

test('the shared Xbox-style entry merges into a product, its doubled inputs as one, and loading the seed does not bring it back', () => {
  let db = withXbox();
  // The doubles an older copy left: no channel, another name.
  for (const [id, label] of [['button-6', 'Button 6'], ['button-x', 'Button X']]) db.inputs.push({ ...input(id, label), id: `${XINPUT}/${id}`, modelId: XINPUT });
  for (const e of mergeModels(db, XINPUT, XBOX, matchInputs(db, XINPUT, XBOX))) {
    const r = putRecord(db, e);
    assert.ok(r.ok, r.ok ? '' : r.error);
    db = r.value;
  }
  db = removeRecord(db, 'model', XINPUT).db;
  const parts = partsOf(db, XBOX);
  assert.deepEqual([parts.length, new Set(parts).size], [20, 20]);
  const lb = db.inputs.find((i) => i.id === `${XBOX}/button-6`)!;
  assert.deepEqual([lb.label, lb.actions.map((a) => a.name)], ['Button 6', ['view']], 'what the owner chose stays over what was looked up');
  const layout = db.mappings.find((l) => l.layoutId === `${XBOX}/usb` && l.when.browser === 'gecko')!;
  assert.deepEqual(db.layouts.find((l) => l.id === layout.layoutId)!.names, ['Xbox One Game Controller', 'xinput']);
  assert.equal(layout.channels.length, 20);
  assert.equal(layout.channels.find((c) => c.channel === 9)!.input, `${XBOX}/button-6`);
  const again = seedImport(db, SEED_DB).db;
  assert.equal(again.models.some((m) => m.id === XINPUT), false);
  assert.ok(validateDb(again).ok);
});

/** The seed's Xbox-style pad with these actions, and what the game reads with one button held. */
function padWith(actions: Record<string, [InputName, (1 | -1)?][]>) {
  const db: ControllerDb = JSON.parse(JSON.stringify(SEED_DB));
  for (const i of db.inputs) {
    if (i.modelId === XINPUT) i.actions = (actions[i.id.slice(XINPUT.length + 1)] ?? []).map(([name, way]) => ({ name, ...(way && { way }), status: 'guessed', sources: src }));
  }
  assert.ok(validateDb(db).ok);
  const layout = db.mappings.find((l) => l.layoutId.startsWith(`${XINPUT}/`))!;
  const mapping = controlsFromMapping(db, layout, ACTION_MODE);
  const held = (id: string) => {
    const raw = Array<number>(21).fill(0);
    raw[layout.channels.find((c) => c.input === `${XINPUT}/${id}`)!.channel] = 1;
    return readControls(raw, mapping);
  };
  return { db, mapping, held };
}
const PAD = Object.fromEntries([...gamepadParts(SEED_DB, XINPUT)].map(([id, part]) => [part, id.slice(XINPUT.length + 1)]));

test('two buttons on one control move it each way: by what the action says, else by their place', () => {
  const byPlace = padWith({ [PAD.left]: [['lookSide']], [PAD.right]: [['lookSide']], [PAD.up]: [['lookUp']], [PAD.down]: [['lookUp']], [PAD.lb]: [['yaw']], [PAD.rb]: [['yaw']] });
  assert.equal(byPlace.held(PAD.left).aux!.lookSide, -1);
  assert.equal(byPlace.held(PAD.right).aux!.lookSide, 1);
  assert.equal(byPlace.held(PAD.up).aux!.lookUp, 1);
  assert.equal(byPlace.held(PAD.down).aux!.lookUp, -1);
  assert.equal(byPlace.held(PAD.lb).yaw, -1);
  assert.equal(byPlace.held(PAD.rb).yaw, 1);
  const said = padWith({ [PAD.left]: [['lookSide', 1]], [PAD.right]: [['lookSide', -1]] });
  assert.equal(said.held(PAD.left).aux!.lookSide, 1, 'the action says the other way');
  assert.equal(said.held(PAD.right).aux!.lookSide, -1);
  const alone = padWith({ [PAD.left]: [['lookSide']], [PAD.lb]: [['yaw']] });
  assert.equal(alone.held(PAD.left).aux!.lookSide, -1, 'one button alone looks its way');
  assert.equal(alone.mapping.yaw, undefined, 'a stick control needs both');
});

test('flaps on two buttons go down on the one that says so, whichever comes first', () => {
  const { mapping } = padWith({ [PAD.lb]: [['flaps', -1]], [PAD.rb]: [['flaps', 1]] });
  assert.deepEqual([mapping.flaps?.channel, mapping.flaps?.opposite?.channel, mapping.flaps?.step], [9, 8, true]);
  const steps = {};
  const raw = Array<number>(21).fill(0);
  readControls(raw, mapping, steps);
  raw[9] = 1;
  assert.ok(readControls(raw, mapping, steps).aux!.flaps! > 0);
  raw[9] = 0; raw[8] = 1;
  assert.equal(readControls(raw, mapping, steps).aux!.flaps, 0);
});

test('merging can fill the other mappings from one of them, only where they have nothing', () => {
  let db = withXbox();
  const source = db.mappings.find((l) => l.layoutId.startsWith(`${XINPUT}/`))!;
  const kept = db.mappings.find((l) => l.layoutId.startsWith(`${XBOX}/`))!;
  const before = kept.channels;
  for (const e of mergeModels(db, XINPUT, XBOX, matchInputs(db, XINPUT, XBOX), { mapping: source.id, note: src[0] })) {
    const r = putRecord(db, e);
    assert.ok(r.ok, r.ok ? '' : r.error);
    db = r.value;
  }
  const now = db.mappings.find((l) => l.id === kept.id)!;
  assert.deepEqual(now.channels.slice(0, before.length), before, 'its own mappings stay');
  assert.equal(now.channels.length, 20);
  assert.ok(now.channels.slice(before.length).every((c) => c.status === 'guessed' && c.input.startsWith(`${XBOX}/`)));
});

test('one controller under another name in Firefox: one layout with both names, in the game too', () => {
  const db: ControllerDb = JSON.parse(JSON.stringify(SEED_DB));
  const shared = db.mappings.find((m) => m.layoutId === 'xinput-gamepad/usb')!;
  const NAME = 'Xbox One Game Controller (STANDARD GAMEPAD)';
  const mine = (id: string) => id.replace(XINPUT, 'mine');
  // Over the built-in entry for Firefox, which it now stands for.
  const local: ControllerDb = {
    models: [{ ...db.models.find((m) => m.id === XINPUT)!, id: 'mine' }], issues: [],
    inputs: db.inputs.filter((i) => i.modelId === XINPUT).map((i) => ({ ...i, id: mine(i.id), modelId: 'mine' })),
    layouts: [{ id: 'mine/usb', modelId: 'mine', kind: 'usb', names: [NAME, 'xinput'], ...owner }],
    mappings: [{ ...shared, id: 'mine/usb/any', layoutId: 'mine/usb', status: 'shipped', when: { standard: true, axes: 4, buttons: 17 }, channels: shared.channels.map((c) => ({ ...c, input: mine(c.input) })) }],
  };
  const both = withModelsOf(local, db);
  assert.ok(validateDb(both).ok);
  for (const [id, browser, engine] of [['xinput', 'firefox', 'gecko'], [NAME, 'chrome', 'chromium']]) {
    const best = bestLayout(both, { key: id, id, standard: true, axes: 4, buttons: 17 }, { browser, engine, version: 160, os: 'windows', platform: 'web' }, true);
    assert.equal(best?.model.id, 'mine');
    assert.equal(best?.quality, 'exact', 'any browser is this one too: no mapping to add for it');
  }
  assert.equal(seedImport(local, db).db.models.some((m) => m.id === XINPUT), false, 'the looked-up data does not bring the other back');
});

test('one worn stick\'s rest is not everyone\'s centre; each player centres their own', () => {
  const db: ControllerDb = JSON.parse(JSON.stringify(SEED_DB));
  const l = db.mappings.find((x) => x.layoutId === 'xinput-gamepad/usb')!;
  l.channels = l.channels.map((c) => (c.channel === 0 ? { ...c, rest: 0.443 } : c));
  const m = controlsFromMapping(db, l, ACTION_MODE);
  const at = (x: number) => [x, 0, 0, 0, ...Array<number>(17).fill(0)];
  assert.equal(readControls(at(0), m).yaw, 0, 'a healthy stick flies straight');
  const mine = centredHere(at(0.443), m);
  assert.equal(readControls(at(0.443), mine).yaw, 0, 'the worn one, once centred');
  assert.deepEqual([readControls(at(-1), mine).yaw, readControls(at(1), mine).yaw], [-1, 1], 'with its full travel');
  assert.equal(centredHere(at(0.95), m).yaw?.rest, 0, 'held to one side: not a centre');
});

test('rescue on a button works while held; the gear a press', () => {
  const db: ControllerDb = JSON.parse(JSON.stringify(SEED_DB));
  const l = db.mappings.find((x) => x.layoutId === 'xinput-gamepad/usb')!;
  const on = (channel: number, name: InputName) => {
    db.inputs.find((i) => i.id === l.channels.find((c) => c.channel === channel)!.input)!.actions = [{ name, status: 'guessed', sources: src }];
  };
  for (const i of db.inputs) i.actions = [];
  on(5, 'rescue'); on(6, 'gear');
  const m = controlsFromMapping(db, l, ACTION_MODE);
  assert.equal(m.rescue?.step, undefined);
  assert.equal(m.gear?.step, true);
});
