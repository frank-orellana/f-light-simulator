import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT, createFlightModel } from '../src/aircraft.ts';
import type { ComponentAirplane } from '../src/airplane.ts';
import type { AssistLevel } from '../src/assist.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { attitude } from '../src/instruments.ts';
import { fromAxisAngle } from '../src/math.ts';
import { Stabiliser } from '../src/stabiliser.ts';
import { FLAT_WORLD } from '../src/world.ts';

const AIRPLANES = AIRCRAFT.filter((a) => a.flight?.model === 'airplane');

/** An airplane in this level, cruising high up, banked 30° left. */
function upset(id: string, assist: AssistLevel) {
  const a = AIRPLANES.find((p) => p.id === id)!;
  const m = createFlightModel(a.flight!) as ComponentAirplane;
  m.assist = assist;
  Object.assign(m.state, {
    position: [0, 800, 0], velocity: [0, 0, 16 * Math.sqrt(a.span / 1.4)], onGround: false,
    orientation: fromAxisAngle([0, 0, 1], -30 * Math.PI / 180),
  });
  return m;
}
const fly = (m: ReturnType<typeof upset>, c: Partial<Controls>, seconds: number) => {
  for (let i = 0; i < seconds * 240; i++) m.step({ ...NEUTRAL, throttle: 0.6, ...c }, 1 / 240, FLAT_WORLD);
  return attitude(m.state.orientation);
};

test('easy and trainer: hands off they level; full stick banks and pitches only so far', () => {
  for (const { id, floats } of AIRPLANES) {
    const throttle = floats ? 1 : 0.6; // heavier, and more drag: that climb takes all its power
    for (const [level, bank, pitch] of [['easy', 30, 20], ['trainer', 45, 30]] as const) {
      const m = upset(id, level);
      assert.ok(Math.abs(fly(m, { throttle }, 3).roll) < 3, `${id} ${level} levels`);
      assert.ok(Math.abs(fly(m, { roll: 1, throttle }, 4).roll - bank) < 4, `${id} ${level} bank`);
      assert.ok(Math.abs(fly(m, { throttle }, 3).roll) < 3, `${id} ${level} levels again`);
      assert.ok(Math.abs(fly(m, { pitch: 1, throttle }, 2).pitch - pitch) < 4, `${id} ${level} pitch`);
      assert.ok(!m.state.crashed);
    }
  }
});

test('sport: full stick rolls right over; let go, it comes back level, the tourer too', () => {
  for (const { id } of AIRPLANES) {
    const m = upset(id, 'sport');
    let over = false;
    for (let i = 0; i < 16 && !over; i++) over = Math.abs(fly(m, { roll: 1 }, 0.25).roll) > 150;
    assert.ok(over, `${id} rolls over`);
    const level = fly(m, {}, 5);
    assert.ok(Math.abs(level.roll) < 5 && Math.abs(level.pitch) < 15, `${id} recovers ${level.roll} ${level.pitch}`);
  }
});

test('acro, and on the ground: the sticks as they are, the stabiliser out of the way', () => {
  const m = upset('cadet', 'acro'), sticks = { ...NEUTRAL, roll: 0.3 };
  const st = new Stabiliser(1.4);
  assert.equal(st.apply('acro', sticks, m.state, [0, 0, 16], 1 / 240), sticks);
  assert.equal(st.apply('trainer', sticks, { ...m.state, onGround: true }, [0, 0, 16], 1 / 240), sticks);
  assert.notEqual(st.apply('trainer', sticks, m.state, [0, 0, 16], 1 / 240), sticks);
});

test('the stabilised turn is coordinated: little air from the side', () => {
  const m = upset('cadet', 'trainer');
  fly(m, {}, 2);
  let slip = 0;
  for (let i = 0; i < 4 * 240; i++) {
    m.step({ ...NEUTRAL, throttle: 0.6, roll: 1 }, 1 / 240, FLAT_WORLD);
    const air = (m as unknown as { airspeed: number[] }).airspeed;
    slip = Math.max(slip, Math.abs(Math.atan2(air[0], air[2])) * 180 / Math.PI);
  }
  assert.ok(slip < 4, `slip ${slip}`);
});

test('easy near the ground: full down stick eases to a gentle glide, high up it dives', () => {
  const dive = (height: number) => {
    const m = upset('cadet', 'easy');
    Object.assign(m.state, { position: [0, height, 0], orientation: [0, 0, 0, 1] });
    let lowest = 0;
    for (let i = 0; i < 2 * 240 && !m.state.onGround; i++) {
      m.step({ ...NEUTRAL, throttle: 0.3, pitch: -1 }, 1 / 240, FLAT_WORLD);
      if (m.state.position[1] < 6) lowest = Math.min(lowest, attitude(m.state.orientation).pitch);
    }
    return { lowest, crashed: m.state.crashed };
  };
  const low = dive(8);
  assert.ok(low.lowest > -9.5, `${low.lowest}° near the ground`);
  assert.ok(!low.crashed);
  const high = upset('cadet', 'easy');
  assert.ok(fly(high, { pitch: -1 }, 2).pitch < -15, 'high up it still dives');
});

test('easy holds the speed (auto throttle) through turns and climbs; trainer leaves the throttle alone', () => {
  for (const id of ['cadet', 'kestrel']) {
    const easy = upset(id, 'easy'), trainer = upset(id, 'trainer');
    fly(easy, {}, 10);
    fly(trainer, {}, 10);
    const held = easy.airspeed[2];
    const speeds = (m: typeof easy, c: Partial<Controls>) => {
      const out: number[] = [];
      for (let i = 0; i < 6; i++) { fly(m, c, 1); out.push(m.airspeed[2]); }
      return out;
    };
    // A 30° turn, then a climb at half the stick: held within a band, where trainer slows.
    for (const [what, c] of [['turn', { roll: 1 }], ['climb', { pitch: 0.5 }]] as const) {
      const e = speeds(easy, c), t = speeds(trainer, c);
      assert.ok(e.every((v) => Math.abs(v - held) < 1.5), `${id} easy ${what}: ${e.map((v) => v.toFixed(1))} vs ${held.toFixed(1)}`);
      if (what === 'climb') assert.ok(Math.min(...t) < held - 3, `${id} trainer slows in the climb: ${t.map((v) => v.toFixed(1))}`);
    }
    assert.ok(!easy.state.crashed && !trainer.state.crashed);
  }
});

test('easy at full throttle from take-off keeps speeding up: the lift-off speed is not held', () => {
  const m = upset('tourer', 'easy');
  m.state.velocity = [0, 0, 36];
  fly(m, { throttle: 1 }, 40);
  assert.ok(m.airspeed[2] > 45, `${m.airspeed[2]} m/s`);
});

test('easy auto throttle: the pilot overrides it by moving the throttle; at idle it holds nothing', () => {
  const m = upset('cadet', 'easy');
  fly(m, {}, 10);
  const held = m.airspeed[2];
  fly(m, { throttle: 1 }, 5);
  assert.ok(m.airspeed[2] > held + 1.5, `full throttle: ${m.airspeed[2]} vs ${held}`);
  // The stabiliser itself: the stick passes through until it has rested, and always at idle.
  const st = new Stabiliser(1.4), s = { ...m.state, onGround: false };
  const air: [number, number, number] = [0, 0, 15];
  assert.equal(st.apply('easy', { ...NEUTRAL, throttle: 0.5 }, s, air, 0.1).throttle, 0.5);
  for (let i = 0; i < 10; i++) st.apply('easy', { ...NEUTRAL, throttle: 0.5 }, s, air, 0.1); // held at 15 m/s
  const slow: [number, number, number] = [0, 0, 12];
  assert.ok(st.apply('easy', { ...NEUTRAL, throttle: 0.5 }, s, slow, 0.1).throttle > 0.7, 'more power when slow');
  assert.equal(st.apply('easy', { ...NEUTRAL, throttle: 0.3 }, s, slow, 0.1).throttle, 0.3, 'moved: the pilot\'s');
  for (let i = 0; i < 10; i++) st.apply('easy', { ...NEUTRAL, throttle: 0.05 }, s, slow, 0.1);
  assert.equal(st.apply('easy', { ...NEUTRAL, throttle: 0.05 }, s, slow, 0.1).throttle, 0.05, 'idle: a glide');
  assert.equal(st.apply('trainer', { ...NEUTRAL, throttle: 0.5 }, s, slow, 0.1).throttle, 0.5);
});
