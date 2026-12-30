import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, TOURER } from '../src/aircraft.ts';
import type { AircraftState } from '../src/flightModel.ts';
import { MAPS } from '../src/maps.ts';
import { rotate } from '../src/math.ts';
import { FlapCalls } from '../src/mission/flapCalls.ts';
import { FlightSession } from '../src/session.ts';
import { Airplane } from './testPilot.ts';

const wing = TOURER.wing.flap!;
const runway = { from: [0, 0, -350] as const, to: [0, 0, 350] as const };
const calls = () => new FlapCalls({ from: [...runway.from], to: [...runway.to] }, wing, 0);

/** An aircraft gliding north at 32 m/s, short of the runway and well above what it needs. */
const gliding = (over: { x?: number; height?: number; z?: number; speed?: number; heading?: number; flaps?: number; onGround?: boolean } = {}) => {
  const { x = 0, height = 80, z = -550, speed = 32, heading = 0, flaps = 0, onGround = false } = over;
  return {
    position: [x, height, z], velocity: [speed * Math.sin(heading), -3, speed * Math.cos(heading)],
    parts: { flapLever: flaps }, onGround, crashed: false,
  } as unknown as AircraftState;
};

test('each notch of flaps is called once, a while after the one before it is set', () => {
  const c = calls();
  assert.equal(c.update(1, gliding()), null, 'not as the engine stops');
  assert.deepEqual(c.update(4, gliding()), { notch: 1, degrees: 10, full: false });
  assert.deepEqual(c.update(8, gliding()), { notch: 1, degrees: 10, full: false }, 'still shown');
  assert.equal(c.update(13, gliding()), null, 'shown, and not said again');
  assert.equal(c.update(20, gliding()), null);
  assert.equal(c.update(21, gliding({ flaps: 1 / 3 })), null, 'just lowered');
  assert.deepEqual(c.update(25, gliding({ flaps: 1 / 3 })), { notch: 2, degrees: 20, full: false });
  assert.equal(c.update(26, gliding({ flaps: 2 / 3 })), null, 'gone once set');
  assert.deepEqual(c.update(30, gliding({ flaps: 2 / 3, z: -450 })), { notch: 3, degrees: 30, full: true });
  assert.equal(c.update(39, gliding({ flaps: 0 })), null, 'its time is up');
  assert.equal(c.update(50, gliding({ flaps: 0 })), null, 'raised again: every notch already said');
});

test('no flaps are called for before the runway is made', () => {
  const none = (state: AircraftState, why: string) => assert.equal(calls().update(10, state), null, why);
  none(gliding({ height: 20 }), 'too low to get there with flaps');
  none(gliding({ x: 100 }), 'off the runway line');
  none(gliding({ heading: Math.PI / 2 }), 'crossing the runway');
  none(gliding({ speed: 45 }), 'above the flaps speed');
  none(gliding({ z: 100 }), 'past the middle: no runway left');
  none(gliding({ onGround: true }), 'on the ground');
  assert.ok(calls().update(10, gliding({ heading: Math.PI, z: 550 })), 'the other way round counts too');
});

// The calls judge the glide from the table on the flap (aircraft.ts): it must be the airplane's.
test('the tourer glides as its flap table says, within a tenth', () => {
  const { speed, ratios } = wing.glide!;
  const notches = ratios.length - 1;
  for (const [notch, ratio] of ratios.entries()) {
    const session = new FlightSession(MAPS.find((m) => m.id === 'town')!, createFlightModel({ model: 'airplane', spec: TOURER }));
    session.assist = 'trainer';
    session.standing = false;
    session.resetTo([70, 0, 0], 0, { agl: 600, speed });
    const pilot = new Airplane('tourer', 'trainer', () => 0);
    const fast = () => Math.hypot(...session.aircraft.state.velocity);
    let from: number[] | undefined, fromSpeed = 0;
    for (let t = 0; t < 30; t += 1 / 60) {
      const s = session.aircraft.state;
      const f = rotate(s.orientation, [0, 0, 1]), r = rotate(s.orientation, [1, 0, 0]), u = rotate(s.orientation, [0, 1, 0]);
      const attitude = { heading: Math.atan2(f[0], f[2]), pitch: Math.asin(Math.max(-1, Math.min(1, f[1]))), bank: Math.atan2(-r[1], u[1]) };
      const held = pilot.hold(s, attitude, fast(), 1 / 60, { bank: 0, h: s.position[1], glide: speed, idle: true });
      session.update(1 / 60, { ...held, throttle: 0, aux: { flaps: notch / notches } }, true);
      // Settled by now.
      if (t >= 12 && !from) { from = [...s.position]; fromSpeed = fast(); }
    }
    const p = session.aircraft.state.position;
    const height = from![1] - p[1] + (fromSpeed ** 2 - fast() ** 2) / (2 * 9.81);
    const measured = Math.hypot(p[0] - from![0], p[2] - from![2]) / height;
    assert.ok(Math.abs(measured / ratio - 1) < 0.1, `notch ${notch}: ${measured.toFixed(1)}, table ${ratio}`);
  }
});
