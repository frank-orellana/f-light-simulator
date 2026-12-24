import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDb, type ChannelFact, type ControllerDb, type KnownLayout } from '../src/controllers/db.ts';
import { layoutNames, matchLayouts, type PadSeen } from '../src/controllers/match.ts';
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
  assert.equal(canInherit({ axes: 4, browser: 'gecko' }, {}), true, 'left out is any');
  const db = small([ch('b', 5)], { axes: 6 }, { axes: 4 });
  assert.deepEqual(resolvedChannels(db, ff(db)).map((c) => c.input), ['pad/b']);
  assert.equal(cellOf(db, ff(db), 'pad/a').source, 'none');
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
  assert.deepEqual(layoutProblems(bad).sort(), ['layout pad/usb: 2 mappings for any browser', 'mapping pad/usb/other: no input hotas/a', 'mapping x: no layout gone']);
});

for (const [name, old] of FILES) {
  test(`moving ${name}.json keeps every record and fact`, () => {
    assert.ok(validateDb(old).ok);
    const db = migrateDb(old);
    assert.deepEqual(layoutProblems(db), []);
    assert.equal(db.layouts.length, old.connections.length);
    assert.equal(db.mappings.length, old.layouts.length);
    assert.deepEqual(db.models, old.models);
    assert.deepEqual(db.inputs, old.inputs);
    assert.deepEqual(db.issues, old.issues);
    for (const c of old.connections) {
      const { names, ...rest } = db.layouts.find((l) => l.id === c.id)!;
      assert.deepEqual(rest, c, 'a connection is a layout with every field');
      const before = old.layouts.filter((l) => l.connectionId === c.id).flatMap((l) => layoutNames(l.match));
      assert.deepEqual(new Set(names), new Set(before), 'every name its layouts matched');
    }
    for (const l of old.layouts) {
      const m = db.mappings.find((x) => x.id === l.id)!;
      assert.equal(m.layoutId, l.connectionId);
      assert.deepEqual(m.channels, l.channels, 'every channel, with its status and sources');
      const { key: _k, ids: _i, ...when } = l.match;
      assert.deepEqual(m.when, when);
      assert.deepEqual({ ...m, layoutId: undefined, when: undefined, connectionId: undefined, match: undefined, channels: undefined },
        { ...l, layoutId: undefined, when: undefined, connectionId: undefined, match: undefined, channels: undefined });
      // Nothing in today's files gains an input from the mapping for any browser.
      assert.equal(resolvedChannels(db, m).length, m.channels.length, m.id);
    }
  });

  test(`after moving ${name}.json, each mapping matches its own browser as it did`, () => {
    const db = migrateDb(old);
    const asOld: ControllerDb = {
      ...old,
      layouts: db.mappings.map((m) => asOldLayout(db.layouts.find((l) => l.id === m.layoutId)!, m, resolvedChannels(db, m))),
    };
    for (const l of old.layouts) {
      const w = l.match;
      const sys: SystemInfo = { browser: w.browser ?? 'chrome', engine: w.browser ?? 'chromium', version: w.minVersion ?? 140, os: w.os ?? 'windows', platform: w.platform ?? 'web' };
      const pad: PadSeen = { key: w.key, id: w.ids?.[0] ?? w.key, standard: w.standard ?? false, axes: w.axes ?? 8, buttons: w.buttons ?? 16 };
      const before = matchLayouts(old, pad, sys)[0]!;
      const after = matchLayouts(asOld, pad, sys)[0]!;
      assert.equal(after.layout.id, before.layout.id, `${l.id} in ${sys.browser} ${sys.os}`);
      assert.deepEqual(after.layout.channels, before.layout.channels);
    }
  });
}

test('a name now names the layout in every browser: a name seen only with one mapping reaches the others', () => {
  const pocketUsb = migrateDb(SHIPPED_DB).layouts.find((l) => l.id === 'radiomaster-pocket/usb')!;
  assert.ok(pocketUsb.names.includes('EdgeTX Radiomaster Pocket Joystick'));
  assert.ok(pocketUsb.names.includes('1209:4f54'));
  assert.ok(migrateDb(SHIPPED_DB).mappings.filter((m: BrowserMapping) => m.layoutId === pocketUsb.id && isAnyBrowser(m.when)).length === 1);
});

test('asOldLayout gives the layout\'s first name as the key', () => {
  const db = small([ch('b', 5)]);
  const l: KnownLayout = asOldLayout(db.layouts[0]!, ff(db), ff(db).channels);
  assert.deepEqual(l.match, { key: '1234:abcd', browser: 'gecko' });
  assert.equal(l.connectionId, 'pad/usb');
});
