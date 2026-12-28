import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AircraftState, FlightModel } from '../src/flightModel.ts';
import {
  cutRecording, FlightRecorder, joinPieces, parseFlightRecording, recordedAt, recordingGhost, recordingSpan, RECORDING_RATE, RECORDING_STRIDE, type FlightPiece,
} from '../src/flightRecording.ts';
import { NEUTRAL } from '../src/input.ts';
import type { Vec3 } from '../src/math.ts';
import { ghostPose } from '../src/race/recording.ts';
import { CRASH_RESET, FlightSession } from '../src/session.ts';
import { TOWN_AIRFIELD as map } from '../src/town.ts';

/** Stays wherever the test puts it. */
class Parked implements FlightModel {
  restHeight() { return 0; }
  state!: AircraftState;
  constructor() { this.reset(map.start); }
  reset(at: Vec3) {
    this.state = { position: [...at], velocity: [0, 0, 0], orientation: [0, 0, 0, 1], rates: [0, 0, 0], onGround: true, crashed: false };
  }
  step() {}
}

/** Flies the session for some seconds in frames of 1/60 s, recording each. */
function fly(session: FlightSession, recorder: FlightRecorder, from: number, seconds: number, move?: (t: number) => void) {
  let t = from;
  for (; t < from + seconds - 1e-9; t += 1 / 60) {
    move?.(t);
    session.update(1 / 60, { ...NEUTRAL, throttle: 0.5 }, true);
    recorder.sample(t, session, { ...NEUTRAL, throttle: 0.5 });
  }
  return t;
}

test('a flight recording keeps the last seconds at its rate, with the crash and where and why it was put back', () => {
  const model = new Parked(), session = new FlightSession(map, model), recorder = new FlightRecorder(10);
  session.restartInPlace = true;
  let t = fly(session, recorder, 0, 12, (t) => { model.state.position = [t, 5, 0]; });
  Object.assign(model.state, { position: [30, 3, 50], velocity: [6, 0, 8], crashed: true });
  t = fly(session, recorder, t, CRASH_RESET + 0.5);
  const r = recorder.recording({ map: 'town', aircraft: 'whoop' });
  const kept = r.samples.length / RECORDING_STRIDE, first = r.samples[0], last = r.samples[r.samples.length - RECORDING_STRIDE];
  assert.ok(last - first <= 11 && last - first >= 9.9, `${first}..${last}`); // ten seconds, dropped a second at a time
  assert.ok(Math.abs(kept / (last - first) - RECORDING_RATE) < 1);
  assert.equal(r.samples[RECORDING_STRIDE - 1], 0.5); // the throttle
  assert.deepEqual(r.events.map((e) => e.kind), ['crash', 'putBack']);
  assert.deepEqual(r.events[0], { t: r.events[0].t, kind: 'crash', at: [30, 3, 50], speed: 10 });
  assert.deepEqual(r.events[1], { t: r.events[1].t, kind: 'putBack', at: [30, 0, 50], to: 'inPlace', why: 'crash' });
  assert.equal(parseFlightRecording(JSON.parse(JSON.stringify(r)))?.meta.aircraft, 'whoop');
  assert.equal(parseFlightRecording({ ...r, version: 2 }), undefined);
  assert.equal(parseFlightRecording({ ...r, samples: [1, 2] }), undefined);
});

test('a crash with the setting off says it went back to the start because of the crash; in water, because of the water', () => {
  const model = new Parked(), session = new FlightSession(map, model), recorder = new FlightRecorder();
  Object.assign(model.state, { position: [30, 3, 50], crashed: true });
  let t = fly(session, recorder, 0, CRASH_RESET + 0.5);
  session.restartInPlace = true;
  Object.assign(model.state, { position: [30, 3, 50], crashed: true, inWater: true });
  t = fly(session, recorder, t, CRASH_RESET + 0.5);
  session.reset();
  fly(session, recorder, t, 0.1);
  const backs = recorder.recording({}).events.flatMap((e) => (e.kind === 'putBack' ? [`${e.to} ${e.why}`] : []));
  assert.deepEqual(backs, ['start crash', 'start water', 'start asked']);
});

test('a place that is no number is left out: the file can still be read', () => {
  const model = new Parked(), session = new FlightSession(map, model), recorder = new FlightRecorder();
  const t = fly(session, recorder, 0, 1);
  model.state.position = [NaN, 1, 0];
  recorder.sample(t + 1, session, NEUTRAL);
  assert.ok(parseFlightRecording(JSON.parse(JSON.stringify(recorder.recording({})))));
});

test('a recording flies again as a ghost, from its own start', () => {
  const model = new Parked(), session = new FlightSession(map, model), recorder = new FlightRecorder();
  fly(session, recorder, 100, 2, (t) => { model.state.position = [10 * (t - 100), 4, 0]; });
  const ghost = recordingGhost(recorder.recording({}))!, at: Vec3 = [0, 0, 0];
  assert.ok(ghost.lapTime > 1.9);
  assert.ok(ghostPose(ghost, 1, at, [0, 0, 0, 1]));
  assert.ok(Math.abs(at[0] - 10) < 0.5 && at[1] === 4);
  recorder.sample(5, session, NEUTRAL); // a clock going back: a new flight
  assert.equal(recorder.recording({}).samples.length, RECORDING_STRIDE);
});

test('a piece cut out of a recording keeps its own samples, clock and events', () => {
  const samples = Array.from({ length: 301 }, (_, i) => [100 + i / 30, i, 5, 0, 0, 0, 0, 1, 30, 0, 0, i / 300, 0, 0, 0.5]).flat();
  const r = parseFlightRecording({
    format: 'f-light-flight', version: 1, meta: { map: 'town' }, rate: 30, samples,
    events: [{ t: 103, kind: 'crash', at: [0, 0, 0], speed: 1 }, { t: 108, kind: 'crash', at: [0, 0, 0], speed: 1 }],
  })!;
  assert.deepEqual(recordingSpan(r), [100, 110]);
  const cut = cutRecording(r, 102, 105.01), [from, to] = recordingSpan(cut);
  assert.ok(Math.abs(from - 102) < 0.04 && Math.abs(to - 105) < 0.04, `${from}..${to}`);
  assert.deepEqual(cut.events.map((e) => e.t), [103]);
  assert.ok(parseFlightRecording(JSON.parse(JSON.stringify(cut))));
  assert.equal(cutRecording(r, 110, 110).samples.length, 2 * RECORDING_STRIDE);
  assert.deepEqual(recordedAt(r, 105.001), { velocity: [30, 0, 0], sticks: { roll: 0.5, pitch: 0, yaw: 0, throttle: 0.5 } });
});

test('pieces put away while flying join to the same recording, and only the last flight counts', () => {
  const model = new Parked(), session = new FlightSession(map, model), recorder = new FlightRecorder(), pieces: FlightPiece[] = [];
  const flyOn = (from: number, seconds: number) => {
    fly(session, recorder, from, seconds);
    pieces.push(recorder.piece(pieces.at(-1)));
  };
  flyOn(0, 2);
  assert.ok(pieces[0].samples.length);
  flyOn(0, 1); // the clock went back: another flight
  Object.assign(model.state, { position: [30, 3, 50], crashed: true });
  flyOn(1, 1);
  flyOn(2, 1);
  assert.equal(recorder.piece(pieces.at(-1)).samples.length, 0);
  const joined = joinPieces(pieces, { map: 'town' })!;
  assert.deepEqual(joined, recorder.recording({ map: 'town' }));
  assert.deepEqual([joined.samples[0], joined.events[0].kind], [0, 'crash']);
  assert.equal(joinPieces([], {}), undefined);
});
