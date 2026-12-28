import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDb, type BrowserMapping, type ChannelFact, type ControllerDb, type Tested } from '../src/controllers/db.ts';
import { checkRecording, type CheckRecording } from '../src/controllers/checkRecording.ts';
import {
  CHECK_QUESTIONS, checkLine, checkLines, checkRefersTo, checkSystemOf, emptyChecks, hasController, questionStates, systemsOf, validateCheckRecord,
  withChecked, withoutChecked, type CheckedInput, type CheckSystemId, type ControllerCheck, type OwnerChecks,
} from '../src/controllers/checks.ts';
import type { Recorded } from '../src/controllers/record.ts';
import { shippedDb } from '../src/controllers/edit.ts';
import { SEED_DB } from '../src/controllers/seed.ts';
import { systemFromUserAgent } from '../src/controllers/system.ts';

const EDGE: Tested = { by: 'me', browser: 'edge 159', os: 'windows', platform: 'web', at: '2026-12-24' };
const FOX: Tested = { by: 'me', browser: 'firefox 162', os: 'windows', platform: 'web', at: '2026-12-27' };
const meta = { status: 'guessed' as const, sources: [], editedBy: 'owner' as const, updatedAt: 1 };
const COUNTS = { standard: false, axes: 4, buttons: 2 };
const at = (input: string, channel: number, more: Partial<ChannelFact> = {}): ChannelFact => ({ input: `radio/${input}`, channel, status: 'tested', tested: EDGE, sources: [], ...more });
const input = (id: string, kind: 'stick' | 'switch' | 'button' | 'hat', order: number) =>
  ({ ...meta, id: `radio/${id}`, modelId: 'radio', label: id, kind, order, actions: [], ...(kind === 'stick' && { axis: 'y' as const, selfCentring: true }), ...(kind === 'switch' && { positions: 2 }) });

/** A radio tested in Edge: pitch on axis 2, a switch on axis 3 (up reads low), a button; another nobody tested. */
function radio(channels = [at('pitch', 1, { reads: { forward: -1, back: 1 } }), at('sa', 2, { reads: { up: -1, down: 1 } }), at('se', 4)]): ControllerDb {
  const r = validateDb({
    models: [{ ...meta, id: 'radio', name: 'Radio', type: 'radio' }, { ...meta, id: 'other', name: 'Other', type: 'gamepad' }],
    inputs: [input('pitch', 'stick', 1), input('sa', 'switch', 2), input('se', 'button', 3), { ...meta, id: 'other/a', modelId: 'other', label: 'A', kind: 'button', order: 1, actions: [] }],
    layouts: [{ ...meta, id: 'radio/usb', modelId: 'radio', kind: 'usb', names: ['1:2'] }, { ...meta, id: 'other/usb', modelId: 'other', kind: 'usb', names: ['3:4'] }],
    mappings: [{ ...meta, id: 'radio/usb/any', layoutId: 'radio/usb', when: COUNTS, channels }], issues: [],
  });
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
const line = (db: ControllerDb, own: OwnerChecks, system: CheckSystemId) => checkLine(db, own, db.layouts[0], system)!;
const open = (db: ControllerDb, own: OwnerChecks, system: CheckSystemId) => line(db, own, system).open.map((i) => `${i.input.label} ${i.open}`);
const right = (id: string, mapped: CheckedInput['mapped'], tested = FOX): CheckedInput => ({ input: `radio/${id}`, result: 'right', mapped, tested });
const having = (...checks: ControllerCheck[]): OwnerChecks => ({ ...emptyChecks(), checks });
const foxCheck = (inputs: CheckedInput[]) => withChecked(emptyChecks(), 'radio/usb', 'firefox-windows', inputs);
const ALL = [right('pitch', [{ channel: 1 }]), right('sa', [{ channel: 2 }]), right('se', [{ channel: 4 }])];

test('what is tested in the mapping counts for the system it names, and only there', () => {
  const db = radio();
  assert.equal(line(db, emptyChecks(), 'chromium-windows').done, true);
  assert.deepEqual(open(db, emptyChecks(), 'firefox-windows'), ['pitch never', 'sa never', 'se never']);
  assert.equal(line(db, emptyChecks(), 'desktop-windows').open.length, 3, 'the same engine in the desktop app is another system');
  // Chrome and Edge are one.
  const chrome = radio([at('pitch', 1, { tested: { ...EDGE, browser: 'chrome 160' } }), at('sa', 2), at('se', 4, { status: 'guessed' })]);
  assert.deepEqual(open(chrome, emptyChecks(), 'chromium-windows'), ['se never']);
});

test('a check counts until the mapping says otherwise, for the inputs that changed', () => {
  const own = having(foxCheck(ALL));
  assert.equal(line(radio(), own, 'firefox-windows').done, true);
  assert.equal(line(radio(), own, 'firefox-android').done, false);
  const turned = radio([at('pitch', 1, { sign: -1 }), at('sa', 2), at('se', 4)]);
  assert.deepEqual(open(turned, own, 'firefox-windows'), ['pitch changed']);
  // Firefox's own mapping, made later, says it for Firefox alone.
  const db = radio();
  const moved: BrowserMapping = { ...db.mappings[0], id: 'radio/usb/gecko', when: { ...COUNTS, browser: 'gecko', os: 'windows', platform: 'web' }, channels: [at('se', 5)] };
  assert.deepEqual(open({ ...db, mappings: [...db.mappings, moved] }, own, 'firefox-windows'), ['se changed']);
  assert.equal(line({ ...db, mappings: [...db.mappings, moved] }, own, 'chromium-windows').done, true);
});

test('a partial check leaves the rest, and the next part adds to it', () => {
  const first = foxCheck(ALL.slice(0, 1));
  assert.deepEqual(open(radio(), having(first), 'firefox-windows'), ['sa never', 'se never']);
  const second = withChecked(having(first), 'radio/usb', 'firefox-windows', ALL.slice(1));
  assert.equal(second.inputs.length, 3);
  assert.equal(line(radio(), having(second), 'firefox-windows').done, true);
  assert.deepEqual(open(radio(), having(withoutChecked(second, 'radio/sa')), 'firefox-windows'), ['sa never']);
});

test('wrong stays on the list; unreported and what can\'t be checked leave it', () => {
  const db = radio();
  assert.deepEqual(open(db, having(foxCheck([{ ...ALL[0], result: 'wrong' }, ...ALL.slice(1)])), 'firefox-windows'), ['pitch wrong']);
  const skipped = foxCheck([ALL[0], { ...ALL[1], result: 'skipped', note: 'broken' }, ALL[2]]);
  assert.equal(line(db, having(skipped), 'firefox-windows').done, true);
  const without = radio([at('pitch', 1), at('sa', 2)]);
  assert.deepEqual(open(without, emptyChecks(), 'firefox-windows'), ['pitch never', 'sa never', 'se unmapped']);
  assert.deepEqual(open(without, having(foxCheck([{ ...ALL[2], result: 'unreported', mapped: [] }])), 'firefox-windows'), ['pitch never', 'sa never']);
});

test('not possible there: off the list, and back when it is checked after all', () => {
  const none = { ...foxCheck([]), impossible: { reason: 'no Bluetooth', tested: FOX } };
  assert.equal(line(radio(), having(none), 'firefox-windows').done, true);
  assert.equal(withChecked(having(none), 'radio/usb', 'firefox-windows', ALL.slice(0, 1)).impossible, undefined);
});

test('only the controllers the owner has', () => {
  const db = radio();
  assert.deepEqual([hasController(db, emptyChecks(), 'radio'), hasController(db, emptyChecks(), 'other')], [true, false]);
  assert.ok(checkLines(db, emptyChecks()).every((l) => l.model.id === 'radio'));
  const own = { ...emptyChecks(), owned: [{ id: 'radio', have: false, updatedAt: 1 }, { id: 'other', have: true, updatedAt: 1 }] };
  assert.deepEqual([...new Set(checkLines(db, own).map((l) => l.model.id))], ['other']);
  const ask = { id: 'q', modelId: 'other', en: 'x', es: 'x' };
  assert.equal(questionStates(db, emptyChecks(), [ask]).length, 0);
  assert.equal(questionStates(db, { ...own, answers: [{ id: 'q', answer: 'right', tested: FOX, updatedAt: 1 }] }, [ask])[0].answer?.answer, 'right');
});

test('a controller with no inputs is not done', () => {
  const db = { ...radio(), inputs: [], mappings: [] };
  assert.equal(line(db, emptyChecks(), 'chromium-windows').done, false);
});

test('VR remotes are for the Quest alone, and nothing else is', () => {
  assert.deepEqual(systemsOf({ names: ['xr:touch:left'] }), ['quest']);
  assert.ok(!systemsOf({ names: ['1:2'] }).includes('quest'));
  const sys = systemFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0');
  assert.equal(checkSystemOf(sys), 'firefox-windows');
  assert.equal(checkSystemOf({ ...sys, os: 'macos' }), null);
  assert.equal(checkSystemOf({ engine: 'chromium', os: 'android', platform: 'web' }, true), 'app-android');
});

test('only the owner writes these records, whole and about something that is there', () => {
  const good = { ...foxCheck(ALL), updatedAt: 5 };
  assert.ok(validateCheckRecord('check', good).ok);
  for (const [kind, v] of [['check', good], ['owned', { id: 'radio', have: true, updatedAt: 1 }], ['answer', { id: 'q', answer: 'right', tested: FOX, updatedAt: 1 }]] as const) {
    assert.deepEqual(validateCheckRecord(kind, v, { seed: true }), { ok: false, error: 'owner_only' });
    assert.ok(validateCheckRecord(kind, v).ok, kind);
  }
  assert.ok(!validateCheckRecord('check', { ...good, id: 'radio/usb/quest' }).ok);
  assert.ok(!validateCheckRecord('check', { ...good, inputs: [ALL[0], ALL[0]] }).ok);
  assert.ok(!validateCheckRecord('check', { ...good, inputs: [{ ...ALL[0], tested: undefined }] }).ok);
  assert.ok(!validateCheckRecord('answer', { id: 'q', answer: 'note', tested: FOX, updatedAt: 1 }).ok);
  assert.ok(checkRefersTo(radio(), 'check', good));
  assert.ok(!checkRefersTo(radio(), 'check', { ...good, inputs: [right('gone', [])] }));
  // Nor does the game's file or the seed take them along.
  assert.ok(!('checks' in shippedDb({ ...radio(), checks: [good] } as ControllerDb)));
  assert.ok(!('checks' in SEED_DB));
});

test('the questions have an id each and both languages', () => {
  assert.equal(new Set(CHECK_QUESTIONS.map((q) => q.id)).size, CHECK_QUESTIONS.length);
  for (const q of CHECK_QUESTIONS) assert.ok(q.en && q.es && (!q.inputId || q.inputId.startsWith(`${q.modelId}/`)), q.id);
});

// --- What a recording becomes.
const PAD = { key: '1:2', id: '1:2', ...COUNTS };
const SYS = { browser: 'firefox', engine: 'gecko', version: 162, os: 'windows', platform: 'web' as const };
function recording(db: ControllerDb, done: Record<string, Recorded>, more: Partial<CheckRecording> = {}) {
  const inputs = db.inputs.filter((i) => i.modelId === 'radio');
  const into: BrowserMapping = { ...meta, id: 'radio/usb/gecko', layoutId: 'radio/usb', when: { ...COUNTS, browser: 'gecko', os: 'windows', platform: 'web' }, channels: [] };
  return checkRecording({
    db, own: emptyChecks(), layout: db.layouts[0], system: 'firefox-windows', pad: PAD, sys: SYS, into,
    recorder: { inputs, done: new Map(Object.entries(done).map(([k, v]) => [`radio/${k}`, v])) }, unreported: new Set(), skipped: new Map(),
    tested: FOX, source: { kind: 'owner', at: '2026-12-27' }, ...more,
  });
}
const saved = (db: ControllerDb, m: BrowserMapping | null) => (m ? { ...db, mappings: [...db.mappings.filter((x) => x.id !== m.id), m] } : db);
const PITCH = { channel: 1, rest: 0, reads: { forward: -1, back: 1 } };
const SA = { channel: 2, rest: -1, reads: { up: -1, down: 1 } };
const SE = { channel: 4, rest: 0, reads: { press: 1 } };

test('a recording that agrees is a check and no column', () => {
  const r = recording(radio(), { pitch: PITCH, sa: SA, se: SE });
  assert.deepEqual([r.changes.length, r.mapping, r.corrected.map((c) => c.result)], [0, null, ['right', 'right', 'right']]);
  assert.equal(line(radio(), having(foxCheck(r.corrected)), 'firefox-windows').done, true);
});

test('one that finds pitch reversed corrects that alone, or notes it as wrong', () => {
  const db = radio();
  const r = recording(db, { pitch: { ...PITCH, reads: { forward: 1, back: -1 } }, se: SE });
  assert.deepEqual(r.changes.map((c) => c.change), ['turned']);
  assert.deepEqual(r.mapping?.channels.map((c) => [c.input, c.sign]), [['radio/pitch', -1]], 'what agrees stays the default\'s');
  const next = saved(db, r.mapping);
  assert.deepEqual(open(next, having(foxCheck(r.corrected)), 'firefox-windows'), ['sa never']);
  assert.deepEqual([r.corrected[0].was, r.corrected[0].mapped], [[{ channel: 1 }], [{ channel: 1, sign: -1 }]]);
  assert.equal(line(next, emptyChecks(), 'chromium-windows').done, true);
  assert.deepEqual(r.asIs[0].found, [{ channel: 1, sign: -1 }]);
  assert.deepEqual(open(db, having(foxCheck(r.asIs)), 'firefox-windows'), ['pitch wrong', 'sa never']);
});

test('a switch another browser reads the other way round is turned, when what it read before is known', () => {
  const up = { channel: 2, rest: 1, reads: { up: 1, down: -1 } };
  const r = recording(radio(), { sa: up });
  assert.deepEqual([r.changes[0].change, r.mapping?.channels[0].sign], ['turned', -1]);
  // No earlier reads: only the channel is confirmed, and what it reads now is kept for the next system.
  const bare = radio([at('pitch', 1), at('sa', 2), at('se', 4)]);
  const first = recording(bare, { sa: SA });
  assert.deepEqual([first.changes.length, first.wayUnknown.map((i) => i.label), first.corrected[0].reads], [0, ['sa'], SA.reads]);
  const own = having(foxCheck(first.corrected));
  assert.ok(!open(bare, own, 'firefox-windows').includes('sa never'));
  const later = recording(bare, { sa: up }, { own, system: 'firefox-android', sys: { ...SYS, os: 'android' } });
  assert.deepEqual([later.changes[0]?.change, later.wayUnknown.length], ['turned', 0]);
});

test('what the browser does not report is called absent there', () => {
  const db = radio();
  const r = recording(db, {}, { unreported: new Set(['radio/se']), skipped: new Map([['radio/sa', 'broken']]) });
  assert.deepEqual([r.missing.length, r.mapping?.absent, r.mapping?.channels], [1, ['radio/se'], []]);
  const next = saved(db, r.mapping);
  assert.ok(validateDb(next).ok);
  assert.deepEqual(open(next, having(foxCheck(r.corrected)), 'firefox-windows'), ['pitch never']);
  assert.equal(line(next, emptyChecks(), 'chromium-windows').done, true);
});
