import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controllerKey } from '../src/controllerInfo.ts';
import { validateDb, type ChannelFact, type ControllerDb, type KnownLayout } from '../src/controllers/db.ts';
import { layoutNames, mappingFromLayout, matchLayouts, type PadSeen } from '../src/controllers/match.ts';
import type { SystemInfo } from '../src/controllers/system.ts';
import {
  anyBrowserMapping, canInherit, cellOf, isAnyBrowser, layoutProblems, layoutTable, mappingsOf, resolvedChannels,
  sameAsAnyBrowser, type BrowserMapping, type LayoutDb,
} from '../src/controllers/layouts.ts';
import { asOldLayout, migrateDb } from '../src/controllers/migrate.ts';
import { SEED_DB } from '../src/controllers/seed.ts';
import { SHIPPED_DB } from '../src/controllers/shipped.ts';

const FILES: [string, ControllerDb][] = [['seed', SEED_DB], ['shipped', SHIPPED_DB]];
const meta = { status: 'guessed' as const, sources: [{ kind: 'owner' as const, at: '2026-12-24' }], editedBy: 'owner' as const, updatedAt: 1 };
const ch = (input: string, channel: number, more: Partial<ChannelFact> = {}): ChannelFact =>
  ({ input: `pad/${input}`, channel, status: 'guessed', sources: meta.sources, ...more });

/** A small controller: one layout, a mapping for any browser and one for Firefox. */
function small(firefox: ChannelFact[], anyWhen = {}, ffWhen = {}): LayoutDb {
  const input = (id: string, order: number) => ({ id: `pad/${id}`, modelId: 'pad', label: id, kind: 'button' as const, actions: [], order, ...meta });
  return {
    models: [{ id: 'pad', name: 'Pad', type: 'gamepad', ...meta }],
    inputs: [input('a', 1), input('b', 2), input('c', 3)],
    layouts: [{ id: 'pad/usb', modelId: 'pad', kind: 'usb', names: ['1234:abcd'], ...meta }],
    mappings: [
      { id: 'pad/usb/firefox', layoutId: 'pad/usb', when: { browser: 'gecko', ...ffWhen }, channels: firefox, ...meta },
      { id: 'pad/usb/any', layoutId: 'pad/usb', when: { ...anyWhen }, channels: [ch('a', 0), ch('b', 1), ch('c', 2)], ...meta },
    ],
    issues: [],
  };
}
const ff = (db: LayoutDb) => db.mappings.find((m) => m.id === 'pad/usb/firefox')!;

test('a browser mapping only says where it differs; the rest comes from the one for any browser', () => {
  const db = small([ch('b', 5)]);
  assert.deepEqual(resolvedChannels(db, ff(db)).map((c) => [c.input, c.channel]), [['pad/b', 5], ['pad/a', 0], ['pad/c', 2]]);
  assert.deepEqual(['a', 'b', 'c'].map((i) => cellOf(db, ff(db), `pad/${i}`).source), ['any', 'own', 'any']);
  const any = anyBrowserMapping(db, 'pad/usb')!;
  assert.equal(cellOf(db, any, 'pad/b').source, 'own', 'the default is its own');
});

test('an inherited input never takes a channel the browser mapping already uses', () => {
  const db = small([ch('a', 2)]); // Firefox reads A where any browser reads C
  assert.deepEqual(resolvedChannels(db, ff(db)).map((c) => [c.input, c.channel]), [['pad/a', 2], ['pad/b', 1]]);
  assert.equal(cellOf(db, ff(db), 'pad/c').source, 'none');
});

test('nothing is inherited when the counts or platform disagree, as channel numbers mean other things', () => {
  assert.equal(canInherit({ axes: 4 }, { axes: 6 }), false);
  assert.equal(canInherit({ platform: 'webxr' }, { platform: 'web' }), false);
  assert.equal(canInherit({ axes: 4, buttons: 12, browser: 'gecko' }, { axes: 4, buttons: 12 }), true);
  assert.equal(canInherit({ axes: 4, browser: 'gecko' }, {}), false, 'counts only one knows: button 0 may be channel 4 or 8');
  assert.equal(canInherit({ platform: 'electron' }, {}), true, 'the default is for every platform');
  assert.equal(canInherit({}, { platform: 'electron' }), false, 'one for the desktop app alone is not');
  const db = small([ch('b', 5)], { axes: 6 }, { axes: 4 });
  assert.deepEqual(resolvedChannels(db, ff(db)).map((c) => c.input), ['pad/b']);
  assert.equal(cellOf(db, ff(db), 'pad/a').source, 'none');
});

test('a default for every platform comes before one for a single platform, which takes from it', () => {
  const db = small([ch('b', 5)]);
  db.mappings.unshift({ ...ff(db), id: 'pad/usb/desktop', when: { platform: 'electron' }, channels: [ch('c', 9)] });
  assert.equal(anyBrowserMapping(db, 'pad/usb')!.id, 'pad/usb/any');
  assert.deepEqual(resolvedChannels(db, db.mappings[0]!).map((c) => [c.input, c.channel]), [['pad/c', 9], ['pad/a', 0], ['pad/b', 1]]);
  assert.deepEqual(layoutProblems(db), []);
});

test('an input a browser does not report is not taken from the default', () => {
  const db = small([ch('b', 5)]);
  ff(db).absent = ['pad/c'];
  assert.deepEqual(resolvedChannels(db, ff(db)).map((c) => c.input), ['pad/b', 'pad/a']);
  assert.equal(cellOf(db, ff(db), 'pad/c').source, 'absent');
  assert.deepEqual(layoutProblems(db), []);
  ff(db).absent = ['pad/b', 'hotas/a'];
  assert.deepEqual(layoutProblems(db), ['mapping pad/usb/firefox: input pad/b is both mapped and absent', "mapping pad/usb/firefox: absent input hotas/a is not this controller's"]);
});

test('a hat\'s two ways share a channel, and nothing else does', () => {
  const read = (own: ChannelFact, any: ChannelFact) => {
    const db = small([own]);
    db.mappings[1]!.channels = [any];
    return resolvedChannels(db, ff(db)).map((c) => c.input);
  };
  assert.deepEqual(read(ch('a', 9, { hat: 'x' }), ch('b', 9, { hat: 'y' })), ['pad/a', 'pad/b']);
  assert.deepEqual(read(ch('a', 9, { hat: 'x' }), ch('b', 9, { hat: 'x' })), ['pad/a']);
  assert.deepEqual(read(ch('a', 9), ch('b', 9, { hat: 'y' })), ['pad/a'], 'mapped without its way, it has the whole channel');
});

test('problems: a shipped mapping whose default is not shipped, and a layout without names', () => {
  const db = small([ch('b', 5)]);
  ff(db).status = 'shipped';
  assert.deepEqual(layoutProblems(db), ['mapping pad/usb/firefox: shipped, but takes inputs from pad/usb/any, which is not']);
  db.mappings[1]!.status = 'shipped';
  assert.deepEqual(layoutProblems(db), []);
  db.layouts[0]!.names = [];
  assert.equal(layoutProblems(db).length, 2, 'neither mapping is ever found');
});

test('a browser cell that says what any browser says is shown as the default', () => {
  const db = small([ch('a', 0), ch('b', 5), ch('c', 2, { sign: -1 })]);
  assert.deepEqual(['a', 'b', 'c'].map((i) => sameAsAnyBrowser(db, ff(db), `pad/${i}`)), [true, false, false]);
});

test('the table lists the inputs in order and the mapping for any browser first', () => {
  const db = small([ch('b', 5)]);
  const t = layoutTable(db, 'pad/usb');
  assert.deepEqual(t.inputs.map((i) => i.label), ['a', 'b', 'c']);
  assert.deepEqual(t.mappings.map((m) => m.id), ['pad/usb/any', 'pad/usb/firefox']);
  assert.deepEqual(t.cells.map((row) => row.map((c) => c.source)), [['own', 'any'], ['own', 'own'], ['own', 'any']]);
  assert.deepEqual(mappingsOf(db, 'nothing'), []);
});

test('problems: a second mapping for any browser, a missing layout, another controller\'s input', () => {
  const db = small([ch('b', 5)]);
  assert.deepEqual(layoutProblems(db), []);
  const bad: LayoutDb = {
    ...db,
    mappings: [...db.mappings,
      { ...db.mappings[1]!, id: 'pad/usb/any-2' },
      { ...db.mappings[1]!, id: 'x', layoutId: 'gone' },
      { ...db.mappings[0]!, id: 'pad/usb/other', channels: [{ ...ch('a', 0), input: 'hotas/a' }] }],
  };
  assert.deepEqual(layoutProblems(bad).sort(), ['layout pad/usb: pad/usb/any and pad/usb/any-2 are for the same browsers', 'layout pad/usb: pad/usb/firefox and pad/usb/other are for the same browsers', 'mapping pad/usb/other: no input hotas/a', 'mapping x: no layout gone']);
});

/** The moved database as the old matcher reads it. */
const asMatched = (old: ControllerDb, db: LayoutDb): ControllerDb => ({
  ...old, layouts: db.mappings.map((m) => asOldLayout(db.layouts.find((l) => l.id === m.layoutId)!, m, resolvedChannels(db, m))),
});

for (const [name, old] of FILES) {
  test(`moving ${name}.json keeps every controller, input, action, issue and name, with no problems`, () => {
    assert.ok(validateDb(old).ok);
    const db = migrateDb(old);
    assert.deepEqual(layoutProblems(db), []);
    assert.deepEqual([db.models, db.inputs, db.issues], [old.models, old.inputs, old.issues]);
    for (const c of old.connections) {
      const { names, ...rest } = db.layouts.find((l) => l.id === c.id)!;
      assert.deepEqual(rest, c, 'a connection is a layout with every field');
      const before = old.layouts.filter((l) => l.connectionId === c.id).flatMap((l) => layoutNames(l.match));
      assert.deepEqual(new Set(names), new Set(before), 'every name its layouts matched');
    }
  });
}

test('nothing in the seed was tried on a controller: its mappings stay for the browsers they name', () => {
  const db = migrateDb(SEED_DB);
  assert.deepEqual(db.mappings.map((m) => [m.id, m.channels]), SEED_DB.connections.flatMap((c) => SEED_DB.layouts.filter((l) => l.connectionId === c.id)).map((l) => [l.id, l.channels]));
});

test('the mapping tried in Chrome becomes the one for any browser, and what repeats it goes', () => {
  const db = migrateDb(SHIPPED_DB);
  const of = (id: string) => mappingsOf(db, id).map((m) => [m.id.slice(id.length + 1), m.when, m.channels.length]);
  assert.deepEqual(of('radiomaster-pocket/usb'), [['classic-chromium-windows', { standard: false, axes: 8, buttons: 24 }, 10]]);
  assert.deepEqual(of('thrustmaster-tflight-hotas-one/usb'), [['chromium-windows-web', { standard: false, axes: 10, buttons: 15 }, 22]]);
  assert.deepEqual(of('xbox-one-game-controller-ptj3id/usb'), [['telemetry', { standard: true, axes: 4, buttons: 17 }, 21]]);
  // Bluetooth is a layout of its own; Android numbers the channels its own way in both browsers.
  assert.deepEqual(of('radiomaster-pocket/bluetooth').map(([id]) => id), ['chromium-windows-web', 'chromium-android-web', 'gecko-android-web']);
});

test('a browser that differs keeps only what differs; Chromium on the same system follows Chrome', () => {
  const old = (id: string, browser: string, platform: 'web' | 'electron', b: number, tested = true): KnownLayout => ({
    ...meta, id: `pad/usb/${id}`, connectionId: 'pad/usb', channels: [ch('a', 0), ch('b', b)],
    match: { key: '1234:abcd', browser, os: 'windows', platform, axes: 2, buttons: 8 },
    ...(tested && { status: 'tested' as const, tested: { by: 'owner', browser, os: 'windows', platform, at: '2026-12-24' } }),
  });
  const base = small([]);
  const db = migrateDb({
    models: base.models, inputs: base.inputs, issues: [], connections: [{ id: 'pad/usb', modelId: 'pad', kind: 'usb', ...meta }],
    layouts: [old('desktop', 'chromium', 'electron', 7), old('firefox', 'gecko', 'web', 5), old('chrome', 'chromium', 'web', 1)],
  });
  assert.deepEqual(db.mappings.map((m) => [m.id, m.when, m.channels.map((c) => c.channel)]), [
    ['pad/usb/chrome', { axes: 2, buttons: 8 }, [0, 1]],
    ['pad/usb/firefox', { browser: 'gecko', os: 'windows', platform: 'web', axes: 2, buttons: 8 }, [5]],
  ]);
  assert.deepEqual(layoutProblems(db), []);
});

/** Not kept as they were: a guess never tried, and the desktop app's own pitch, which now follows Chrome's. */
const LEFT = ['radiomaster-pocket/bluetooth/elrs-ble', 'radiomaster-pocket/bluetooth/chromium-windows-electron'];
test('after moving, a controller known here still is, and one known exactly flies the same', () => {
  const old = SHIPPED_DB, now = asMatched(old, migrateDb(old));
  const ids = [...new Set(old.layouts.flatMap((l) => layoutNames(l.match)))];
  const counts = old.layouts.map((l) => ({ standard: l.match.standard ?? false, axes: l.match.axes ?? 8, buttons: l.match.buttons ?? 16 }));
  const browsers = [['chrome', 'chromium'], ['firefox', 'gecko'], ['safari', 'webkit']] as const;
  /** Inputs and channels; where a throttle was left when it was recorded says nothing. */
  const flown = (db: ControllerDb, l: KnownLayout) => Object.entries(mappingFromLayout(db, l, 2)).map(([k, b]) => [k, b.channel, b.sign, b.hat, b.step, b.opposite?.channel]);
  for (const id of ids) for (const c of counts) for (const [browser, engine] of browsers) {
    for (const os of ['windows', 'android', 'macos', 'linux']) for (const platform of ['web', 'electron', 'webxr'] as const) {
      const pad: PadSeen = { key: controllerKey(id), id, ...c }, sys: SystemInfo = { browser, engine, version: 140, os, platform };
      const before = matchLayouts(old, pad, sys)[0], after = matchLayouts(now, pad, sys)[0];
      if (!before) continue;
      const where = `${id}, ${c.axes} axes, ${browser} ${os} ${platform}`;
      assert.equal(after?.model.id, before.model.id, where);
      if (before.quality !== 'exact' || LEFT.includes(before.layout.id)) continue;
      assert.equal(after!.quality, 'exact', where);
      assert.deepEqual(flown(now, after!.layout), flown(old, before.layout), where);
    }
  }
});

test('asOldLayout gives the layout\'s first name as the key', () => {
  const db = small([ch('b', 5)]);
  const l: KnownLayout = asOldLayout(db.layouts[0]!, ff(db), ff(db).channels);
  assert.deepEqual(l.match, { key: '1234:abcd', browser: 'gecko' });
  assert.equal(l.connectionId, 'pad/usb');
});
