import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDb, type BrowserMapping, type ChannelFact, type ControllerDb } from '../src/controllers/db.ts';
import { asAnyBrowser, mapInto, withoutRepeats } from '../src/controllers/edit.ts';
import {
  anyBrowserMapping, canInherit, cellOf, coversWhen, isAnyBrowser, layoutProblems, layoutTable, mappingNamed, mappingsOf, resolvedChannels,
  sameAsAnyBrowser, sameBrowsers,
} from '../src/controllers/layouts.ts';
import { bestLayout, channelNames, controlsFromMapping } from '../src/controllers/match.ts';
import { SEED_DB } from '../src/controllers/seed.ts';
import { SHIPPED_DB } from '../src/controllers/shipped.ts';

const FILES: [string, ControllerDb][] = [['seed', SEED_DB], ['shipped', SHIPPED_DB]];
const meta = { status: 'guessed' as const, sources: [{ kind: 'owner' as const, at: '2026-12-24' }], editedBy: 'owner' as const, updatedAt: 1 };
const ch = (input: string, channel: number, more: Partial<ChannelFact> = {}): ChannelFact =>
  ({ input: `pad/${input}`, channel, status: 'guessed', sources: meta.sources, ...more });

/** A small controller: one layout, a mapping for any browser and one for Firefox. */
function small(firefox: ChannelFact[], anyWhen = {}, ffWhen = {}): ControllerDb {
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
const ff = (db: ControllerDb) => db.mappings.find((m) => m.id === 'pad/usb/firefox')!;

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
  const bad: ControllerDb = {
    ...db,
    mappings: [...db.mappings,
      { ...db.mappings[1]!, id: 'pad/usb/any-2' },
      { ...db.mappings[1]!, id: 'x', layoutId: 'gone' },
      { ...db.mappings[0]!, id: 'pad/usb/other', channels: [{ ...ch('a', 0), input: 'hotas/a' }] }],
  };
  assert.deepEqual(layoutProblems(bad).sort(), ['layout pad/usb: pad/usb/any and pad/usb/any-2 are for the same browsers', 'layout pad/usb: pad/usb/firefox and pad/usb/other are for the same browsers', 'mapping pad/usb/other: no input hotas/a', 'mapping x: no layout gone']);
});

for (const [name, db] of FILES) {
  test(`${name}.json: valid, with no problems between its layouts and mappings`, () => {
    assert.ok(validateDb(db).ok);
    assert.deepEqual(layoutProblems(db), []);
  });
}

test('in the game a browser mapping flies its own channels and the default\'s', () => {
  const db = small([ch('b', 5)], { axes: 0, buttons: 8 }, { axes: 0, buttons: 8 });
  db.inputs[0]!.actions = [{ name: 'gear', status: 'guessed', sources: [] }];
  db.inputs[1]!.actions = [{ name: 'view', status: 'guessed', sources: [] }];
  const sys = { browser: 'firefox', engine: 'gecko', version: 146, os: 'windows', platform: 'web' as const };
  const best = bestLayout(db, { key: '1234:abcd', id: 'Pad', standard: false, axes: 0, buttons: 8 }, sys)!;
  assert.deepEqual([best.mapping.id, best.layout.id, best.quality], ['pad/usb/firefox', 'pad/usb', 'exact']);
  const m = controlsFromMapping(db, best.mapping, 2);
  assert.deepEqual([m.gear?.channel, m.view?.channel], [0, 5]);
  assert.deepEqual([...channelNames(db, best.mapping)].sort(), [[0, 'a'], [2, 'c'], [5, 'b']]);
  const chrome = bestLayout(db, { key: '1234:abcd', id: 'Pad', standard: false, axes: 0, buttons: 8 }, { ...sys, browser: 'chrome', engine: 'chromium' })!;
  assert.deepEqual([chrome.mapping.id, chrome.quality], ['pad/usb/any', 'exact']);
});

test('a mapping changed but not saved yet is still itself', () => {
  const db = small([ch('b', 5)]);
  const any = { ...anyBrowserMapping(db, 'pad/usb')!, channels: [ch('a', 0)] };
  assert.deepEqual(resolvedChannels(db, any).map((c) => c.input), ['pad/a'], 'the default takes nothing from what it was');
});

test('which browsers a mapping is for: the same as another\'s, or some of them', () => {
  assert.ok(sameBrowsers({ axes: 4 }, { axes: 6 }), 'one default, whatever its counts');
  assert.ok(!sameBrowsers({ axes: 4 }, { axes: 4, platform: 'webxr' }));
  assert.ok(!sameBrowsers({ browser: 'gecko', axes: 4 }, { browser: 'gecko', axes: 6 }), 'a radio in another USB mode');
  assert.ok(coversWhen({ axes: 4 }, { axes: 4, browser: 'gecko' }));
  assert.ok(!coversWhen({ axes: 4, browser: 'gecko' }, { axes: 4 }));
});

test('the Quest remotes are found by their name, for WebXR alone', () => {
  const m = mappingNamed(SEED_DB, 'xr:meta-quest-touch-plus:left')!;
  assert.equal(m.when.platform, 'webxr');
  assert.ok(isAnyBrowser(m.when));
  assert.equal(mappingNamed(SEED_DB, 'xr:nothing:left'), undefined);
});

const reads = (db: ControllerDb, m: BrowserMapping) => resolvedChannels(db, m).map((c) => `${c.input.slice(4)}${c.hat ?? ''}${c.channel}`).sort().join(' ');
const withMapping = (db: ControllerDb, m: BrowserMapping) => ({ ...db, mappings: db.mappings.map((x) => (x.id === m.id ? m : x)) });

test('mapInto: one input put on a channel here, no longer absent, with a hat\'s other way from the default', () => {
  const db = small([]);
  const absent = { ...ff(db), absent: ['pad/b', 'pad/c'] };
  const next = mapInto(withMapping(db, absent), absent, ch('b', 7));
  assert.deepEqual([next.channels.map((c) => [c.input, c.channel]), next.absent], [[['pad/b', 7]], ['pad/c']]);
  assert.equal('absent' in JSON.parse(JSON.stringify(mapInto(db, { ...absent, absent: ['pad/b'] }, ch('b', 7)))), false);
  const any = anyBrowserMapping(db, 'pad/usb')!;
  const hat = withMapping(db, { ...any, channels: [ch('a', 9, { hat: 'x' }), ch('a', 9, { hat: 'y' })] });
  assert.equal(reads(hat, mapInto(hat, ff(hat), ch('a', 4, { hat: 'x' }))), 'ax4 ay9');
});

test('withoutRepeats: drops what the default says already, and reads the same', () => {
  const db = small([ch('a', 0), ch('b', 5)]);
  const next = withoutRepeats(db, ff(db));
  assert.deepEqual(next.channels.map((c) => c.input), ['pad/b']);
  assert.equal(reads(withMapping(db, next), next), reads(db, ff(db)));
});

test('asAnyBrowser: a mapping becomes the default, and the others read as they did', () => {
  const db = small([ch('a', 4), ch('b', 5)]);
  db.mappings.push({ id: 'pad/usb/safari', layoutId: 'pad/usb', when: { browser: 'webkit' }, channels: [ch('b', 6)], ...meta });
  const { put, remove } = asAnyBrowser(db, ff(db));
  assert.deepEqual(remove, ['pad/usb/any']);
  const now: ControllerDb = { ...db, mappings: [...db.mappings.filter((m) => !put.some((p) => p.id === m.id) && !remove.includes(m.id)), ...put] };
  assert.equal(anyBrowserMapping(now, 'pad/usb')!.id, 'pad/usb/firefox');
  assert.equal(reads(now, ff(now)), 'a4 b5 c2');
  const safari = (d: ControllerDb) => d.mappings.find((m) => m.id === 'pad/usb/safari')!;
  assert.equal(reads(now, safari(now)), reads(db, safari(db)));
  assert.deepEqual(safari(now).channels.map((c) => c.input), ['pad/b', 'pad/a'], 'c is still the default');
  assert.deepEqual(layoutProblems(now), []);
  assert.deepEqual(asAnyBrowser(now, ff(now)), { put: [], remove: [] });
});
