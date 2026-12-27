import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, findAircraft } from '../src/aircraft.ts';
import { FastForwardSticks } from '../src/fastForward.ts';
import { FlightRecorder, RECORDING_STRIDE } from '../src/flightRecording.ts';
import { InputArbiter, NEUTRAL, type Controls } from '../src/input.ts';
import { MAPS } from '../src/maps.ts';
import { FlightSession } from '../src/session.ts';

const FRAME = 1 / 60;
const settled = (speed: number) => {
  const sticks = new FastForwardSticks();
  sticks.apply(NEUTRAL, speed, 1);
  return sticks;
};
const close = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a}, not ${b}`);

test('fast forward: roll, pitch and yaw count for 1/N; throttle, levers and switches for all; 1x is untouched', () => {
  const hands: Controls = { roll: 1, pitch: -0.6, yaw: 0.4, throttle: 0.8, aux: { flaps: 0.5, trim: 1, brake: 1 } };
  assert.equal(settled(1).apply(hands, 1, FRAME), hands);
  for (const n of [2, 4]) {
    const flown = settled(n).apply(hands, n, FRAME);
    close(flown.roll, 1 / n, 'roll'); close(flown.pitch, -0.6 / n, 'pitch'); close(flown.yaw, 0.4 / n, 'yaw');
    assert.equal(flown.throttle, 0.8);
    assert.deepEqual(flown.aux, hands.aux);
  }
  assert.equal(hands.roll, 1, 'what the screen shows of the sticks is not changed');
});

test('fast forward: the same whichever input the hands use', () => {
  for (const id of ['keyboard', 'touch', 'pad', 'remotes']) {
    const arbiter = new InputArbiter();
    const others = ['keyboard', 'touch', 'pad', 'remotes'].map((o) => ({ id: o, controls: NEUTRAL }));
    arbiter.read(others);
    const read = arbiter.read(others.map((o) => (o.id === id ? { id, controls: { ...NEUTRAL, roll: 0.8 } } : o)));
    close(settled(4).apply(read, 4, FRAME).roll, 0.2, id);
  }
});

test('fast forward: a speed changed in mid-turn eases the sticks, over half a second', () => {
  const sticks = new FastForwardSticks(), hands = { ...NEUTRAL, roll: 1 };
  let last = sticks.apply(hands, 1, FRAME).roll;
  for (const speed of [2, 4, 1]) {
    for (let t = 0; t < 0.6; t += FRAME) {
      const { roll } = sticks.apply(hands, speed, FRAME);
      assert.ok(Math.abs(roll - last) < 0.05, `to ${speed}x: ${last} to ${roll} in a frame`);
      last = roll;
    }
    close(last, 1 / speed, `at ${speed}x`);
  }
});

const flight = (id: string, assist: 'trainer' | 'acro') => {
  const session = new FlightSession(MAPS.find((m) => m.id === 'town')!, createFlightModel(findAircraft(id)!.flight!));
  session.assist = assist;
  session.resetTo([0, 0, 0], 0, { agl: 150, speed: 18 });
  return session;
};

test('fast forward: hands off, the stabiliser levels it with all it has, at 4x as at 1x', () => {
  const end = [1, 4].map((speed) => {
    const session = flight('kestrel', 'trainer'), sticks = settled(speed);
    session.aircraft.state.orientation = [0, 0, Math.sin(-0.4), Math.cos(0.4)]; // banked 46°
    for (let i = 0; i < 90; i++) session.update(FRAME, sticks.apply({ ...NEUTRAL, throttle: 0.5 }, speed, FRAME / speed), true);
    return [...session.aircraft.state.orientation];
  });
  assert.ok(Math.abs(end[0][2]) < 0.05, `level: ${end[0][2]}`);
  assert.deepEqual(end[1], end[0]);
});

test('fast forward: the Kestrel rolls and turns about as fast to the eye at 2x and 4x as at 1x', () => {
  /** Radians a real second: rolling in Acro after a moment, turning in Trainer once banked. */
  const seen = (assist: 'trainer' | 'acro', speed: number) => {
    const session = flight('kestrel', assist), sticks = settled(speed);
    const simulated = assist === 'acro' ? 0.5 : 2;
    for (let t = 0; t < simulated; t += FRAME) session.update(FRAME, sticks.apply({ ...NEUTRAL, throttle: 0.7, roll: 1 }, speed, FRAME / speed), true);
    return Math.abs(session.aircraft.state.rates[assist === 'acro' ? 2 : 1]) * speed;
  };
  for (const assist of ['trainer', 'acro'] as const) {
    const normal = seen(assist, 1);
    for (const n of [2, 4]) {
      const ratio = seen(assist, n) / normal;
      assert.ok(ratio > 0.7 && ratio < 1.4, `${assist} at ${n}x: ${ratio.toFixed(2)} of 1x`);
    }
  }
});

test('fast forward: a recording keeps where the aircraft was and what the hands did, not the share that counted', () => {
  const session = flight('kestrel', 'acro'), sticks = settled(4), recorder = new FlightRecorder();
  const hands = { ...NEUTRAL, throttle: 0.6, roll: 0.8 };
  const flown: number[][] = [];
  for (let i = 0; i < 60; i++) {
    session.update(FRAME * 4, sticks.apply(hands, 4, FRAME), true);
    recorder.sample(session.sim.time, session, hands);
    flown.push([...session.aircraft.state.position]);
  }
  const { samples } = recorder.recording({});
  const last = samples.slice(-RECORDING_STRIDE);
  flown.at(-1)!.forEach((x, i) => assert.ok(Math.abs(last[1 + i] - x) < 0.01, `position ${i}: ${last[1 + i]} for ${x}`));
  assert.equal(last[11], 0.8);
});
