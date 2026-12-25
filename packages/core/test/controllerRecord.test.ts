import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inputsOf, validateMapping, type ChannelFact, type KnownInput, type Move } from '../src/controllers/db.ts';
import { applyRecording, HOLD_MS, movesOf, Recorder } from '../src/controllers/record.ts';
import { SHIPPED_DB } from '../src/controllers/shipped.ts';

const TESTED = { by: 'me', browser: 'edge 160', os: 'windows', platform: 'web' as const, at: '2026-12-24' };
const SOURCE = { kind: 'owner' as const, at: '2026-12-24' };
const POCKET = inputsOf(SHIPPED_DB, 'radiomaster-pocket');
const only = (...names: string[]) => names.map((n) => POCKET.find((i) => i.id === `radiomaster-pocket/${n}`)!);

/** A person with a radio: 4 axes for the sticks (power down), 2 switches up, then 2 buttons. */
class Hands {
  values = [0, 0, -1, 0, -1, -1, 0, 0];
  time = 0;
  recorder: Recorder;
  constructor(inputs: KnownInput[], known?: Map<string, number>) {
    this.recorder = new Recorder(inputs, known);
    this.recorder.start(this.values);
  }
  /** Puts channels somewhere and holds them for some ms, read 60 times a second. */
  put(to: Record<number, number>, ms = HOLD_MS + 100) {
    for (const [i, v] of Object.entries(to)) this.values[Number(i)] = v;
    for (const end = this.time + ms; this.time < end; this.time += 16) this.recorder.update(this.values, this.time);
  }
}
const recorded = (h: Hands, had: ChannelFact[] = []) => applyRecording(had, h.recorder, TESTED, SOURCE);

test('what is asked follows what the input is', () => {
  const moves = (n: string): Move[] => movesOf(only(n)[0]);
  assert.deepEqual(moves('right-y'), ['forward', 'back']);
  assert.deepEqual(moves('right-x'), ['right', 'left']);
  assert.deepEqual(moves('sb'), ['middle', 'down', 'up']);
  assert.deepEqual(moves('se'), ['press']);
});

test('a pitch that reads up when pushed forward is turned round', () => {
  const h = new Hands(only('right-y', 'left-y'));
  h.put({ 1: 1 }); h.put({ 1: -1 }); h.put({ 1: 0 }, 100);
  h.put({ 2: 1 }); h.put({ 2: -1 });
  const layout = SHIPPED_DB.mappings.find((l) => l.id === 'radiomaster-pocket/usb/classic-chromium-windows')!;
  const had = layout.channels.map((c) => { const { sign: _, ...rest } = c; return rest; });
  const { results, channels } = recorded(h, had);
  assert.deepEqual(results.map((r) => [r.input.id.split('/')[1], r.change]), [['right-y', 'turned'], ['left-y', 'same']]);
  const pitch = channels.find((c) => c.input.endsWith('right-y'))!;
  assert.deepEqual([pitch.channel, pitch.sign, pitch.rest, pitch.reads], [1, -1, 0, { forward: 1, back: -1 }]);
  assert.equal(channels.find((c) => c.input.endsWith('left-y'))!.rest, -1);
  assert.equal(channels.length, had.length); // the inputs not recorded stay
  const valid = validateMapping({ ...layout, channels });
  assert.ok(valid.ok && valid.value.channels.some((c) => c.reads?.forward === 1));
  assert.ok(!validateMapping({ ...layout, channels: [{ ...pitch, reads: { sideways: 1 } }] }).ok);
});

test('a stick let go on its way to the other side is not there yet, nor is a brushed one', () => {
  const h = new Hands(only('right-x', 'right-y'));
  h.put({ 0: 0.4 });
  assert.equal(h.recorder.move, 0);
  h.put({ 0: 1 }); h.put({ 0: 0 }, 1000);
  assert.deepEqual([h.recorder.at, h.recorder.move], [0, 1]);
  h.put({ 0: -1 });
  assert.equal(h.recorder.at, 1);
});

test('a control springing back is not the next one, nor one already found', () => {
  const h = new Hands(only('se', 'right-x'));
  h.put({ 6: 1, 0: -0.9 }); // the button, with a stick leant on
  assert.equal(h.recorder.done.get('radiomaster-pocket/se')!.channel, 6);
  h.put({ 0: -0.9 }, 1000);
  assert.equal(h.recorder.move, 0);
  h.put({ 0: 0, 6: 0 }, 100); h.put({ 6: 1 }, 1000);
  assert.equal(h.recorder.move, 0);
  h.put({ 0: 1 }); h.put({ 0: -1 });
  assert.equal(h.recorder.input, null);
});

test('switches: each position read; two that swapped channels both move', () => {
  const h = new Hands(only('sb', 'sa'));
  h.put({ 5: 0 }); h.put({ 5: 1 }); h.put({ 5: -1 });
  h.put({ 4: 1 }); h.put({ 4: -1 });
  const had: ChannelFact[] = [['sb', 4], ['sa', 5]].map(([n, channel]) => ({ input: `radiomaster-pocket/${n}`, channel: channel as number, status: 'guessed', sources: [] }));
  const { results, channels } = recorded(h, had);
  assert.deepEqual(results.map((r) => r.change), ['moved', 'moved']);
  assert.deepEqual(channels.map((c) => [c.input.split('/')[1], c.channel, c.reads]), [['sb', 5, { middle: 0, down: 1, up: -1 }], ['sa', 4, { down: 1, up: -1 }]]);
});

test('skipping leaves an input out, and one can be read again', () => {
  const h = new Hands(only('se', 'right-x'));
  h.recorder.skip(h.values);
  h.put({ 0: 1 }); h.put({ 0: -1 }); h.put({ 0: 0 }, 100);
  assert.deepEqual([...h.recorder.done.keys()], ['radiomaster-pocket/right-x']);
  h.recorder.go(1, h.values);
  h.put({ 3: -1 }); h.put({ 3: 1 });
  const { results } = recorded(h);
  assert.deepEqual(results.map((r) => [r.change, r.now.channel, r.now.sign]), [['new', 3, -1]]);
});

test('two channels that move alike: the one it had', () => {
  const h = new Hands(only('se'), new Map([['radiomaster-pocket/se', 7]]));
  h.put({ 6: 1, 7: 1 });
  assert.equal(h.recorder.done.get('radiomaster-pocket/se')!.channel, 7);
});

test('over what a browser takes from the default: only what was recorded becomes its own', () => {
  const h = new Hands(only('right-y', 'right-x'));
  h.put({ 1: 1 }); h.put({ 1: -1 }); h.put({ 1: 0 }, 100);
  const read = SHIPPED_DB.mappings.find((m) => m.id === 'radiomaster-pocket/usb/classic-chromium-windows')!.channels;
  const { channels, results } = applyRecording([], h.recorder, TESTED, SOURCE, read);
  assert.deepEqual(channels.map((c) => c.input.split('/')[1]), ['right-y']);
  assert.deepEqual(results.map((r) => r.change), ['same'], 'against what it read, not as new');
});
