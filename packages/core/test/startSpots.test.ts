import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { SPOT_KINDS } from '../src/aircraft.ts';
import { SLOT_SPACING } from '../src/editor/checks.ts';
import { parseTrack, type RaceTrack } from '../src/race/track.ts';
import { START_GRIDS, slotsFromGates, startGate, startSpotIssues } from '../src/race/startSpots.ts';

// A small track: a start gate at (10, 20) flown east, one more gate, one slot 12 m west of it.
const track = (patch: Partial<RaceTrack> = {}): RaceTrack => ({
  version: 1, id: 't', map: 'town', layout: 'circuit', format: 'laps', laps: 1, start: 'standing',
  gates: [
    { id: 'sf', kind: 'startFinish', position: [10, 0, 20], heading: Math.PI / 2, width: 4, height: 3 },
    { id: 'g1', kind: 'square', position: [60, 0, 20], heading: Math.PI / 2, width: 3, height: 3 },
  ],
  sequence: [{ gate: 'sf' }, { gate: 'g1' }],
  slots: [{ id: 's1', position: [-2, 0, 20], heading: Math.PI / 2 }],
  missedGate: 'mustPass', crash: 'lastGate', solidGates: true, guide: 'ahead',
  ...patch,
});
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-3, `${a} ≈ ${b}`);

test('every track file starts its slots behind the start gate, facing it', () => {
  const dir = new URL('../src/data/tracks/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length > 0);
  for (const f of files) {
    const t = parseTrack(JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
    assert.deepEqual(startSpotIssues(t), [], f);
  }
});

test('the start gate is the course\'s first, turned round when that step is reversed', () => {
  assert.equal(startGate(track()).gate.id, 'sf');
  close(startGate(track()).heading, Math.PI / 2);
  close(startGate(track({ sequence: [{ gate: 'sf', reverse: true }, { gate: 'g1' }] })).heading, -Math.PI / 2);
  assert.throws(() => startGate(track({ sequence: [{ gate: 'nope' }] })), /no first gate/);
});

test('slots from gates: a grid behind the start gate, facing through it, ids after the track\'s', () => {
  const slots = slotsFromGates(track(), 'drone', 6);
  const g = START_GRIDS.drone;
  assert.deepEqual(slots.map((s) => s.id), ['s2', 's3', 's4', 's5', 's6', 's7']);
  // First row of four, g.back west of the gate, across the north-south line; then a row of two.
  assert.deepEqual(slots.slice(0, 4).map((s) => s.position), [-3, -1, 1, 3].map((n) => [10 - g.back, 0, 20 - n * g.across / 2]));
  assert.deepEqual(slots.slice(4).map((s) => s.position), [-1, 1].map((n) => [10 - g.back - g.rowGap, 0, 20 - n * g.across / 2]));
  for (const s of slots) {
    close(s.heading, Math.PI / 2);
    assert.equal(s.agl, undefined, 'a standing start is on the ground');
  }
  assert.deepEqual(startSpotIssues(track({ slots })), []);
});

test('each kind gets its own spacing, and a flying start its height and speed', () => {
  for (const kind of SPOT_KINDS) {
    const slots = slotsFromGates(track({ start: 'flying' }), kind, 5);
    const g = START_GRIDS[kind];
    assert.equal(slots.length, 5, kind);
    for (const [i, s] of slots.entries()) {
      assert.equal(s.agl, g.agl, kind);
      assert.equal(s.speed, g.speed > 0 ? g.speed : undefined, kind);
      for (const o of slots.slice(i + 1)) {
        assert.ok(Math.hypot(s.position[0] - o.position[0], s.position[2] - o.position[2]) >= SLOT_SPACING, kind);
      }
    }
    assert.deepEqual(startSpotIssues(track({ slots })), [], kind);
  }
  assert.equal(slotsFromGates(track(), 'airplane').length, START_GRIDS.airplane.perRow, 'one row by default');
  assert.throws(() => slotsFromGates(track(), 'drone', 0), /count/);
});

test('a slot past the start gate, or facing away from it, is reported', () => {
  const t = track({
    slots: [
      { id: 'ok', position: [-2, 0, 20], heading: Math.PI / 2 },
      { id: 'past', position: [30, 0, 20], heading: Math.PI / 2 },
      { id: 'away', position: [-2, 0, 20], heading: -Math.PI / 2 },
      { id: 'side', position: [5, 0, 5], heading: 0.3 }, // south-west of the gate, facing it roughly
    ],
  });
  assert.deepEqual(startSpotIssues(t), [
    { code: 'slotPastStart', slot: 'past' },
    { code: 'slotFacingAway', slot: 'past' },
    { code: 'slotFacingAway', slot: 'away' },
  ]);
  // A two-way start gate may be lined up from either side.
  const twoWay = track({ sequence: [{ gate: 'sf', twoWay: true }, { gate: 'g1' }], slots: [{ id: 'east', position: [25, 0, 20], heading: -Math.PI / 2 }] });
  assert.deepEqual(startSpotIssues(twoWay), []);
});
