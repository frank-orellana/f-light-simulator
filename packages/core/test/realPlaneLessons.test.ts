// The four real airplane lessons, flown through in the Tourer: the practice with the rest held, then alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASSIST_LEVELS } from '../src/assist.ts';
import type { AircraftState } from '../src/flightModel.ts';
import type { Controls } from '../src/input.ts';
import { rotate } from '../src/math.ts';
import { Airplane } from './testPilot.ts';
import { assertFlown, assertNotPassedByWaiting, assertPracticeThenAlone, flyLesson, lessonAircraft, type Hands, type Moment } from './lessonFlight.ts';

const LESSONS = ['real-plane-cockpit', 'real-plane-takeoff', 'real-plane-circuit', 'real-plane-landing'];
const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function pilot(): Hands {
  const flyers = new Map<string, Airplane>();
  /** Towards a point at a speed, by the tests' pilot, with the sticks of the level that flies. */
  const fly = ({ s, dt, level }: Moment, to: readonly number[], speed: number, more: object = {}): Partial<Controls> => {
    if (!flyers.has(level)) flyers.set(level, new Airplane('tourer', level, () => 0));
    const p = flyers.get(level)!, n = rotate(s.orientation, [0, 0, 1]), r = rotate(s.orientation, [1, 0, 0]), u = rotate(s.orientation, [0, 1, 0]);
    const a = { heading: Math.atan2(n[0], n[2]), pitch: Math.asin(n[1]), bank: Math.atan2(-r[1], u[1]) }, v = Math.hypot(...s.velocity);
    const away = Math.max(60, Math.hypot(to[0] - s.position[0], to[2] - s.position[2]));
    return p.hold(s, a, v, dt, { bank: p.toward(s, v, [...to], 29 * Math.PI / 180), vy: clamp(v * (to[1] - s.position[1]) / away, 3), h: s.position[1], speed, ...more });
  };
  const taxi = (s: AircraftState, to: readonly number[], speed: number): Partial<Controls> => {
    const n = rotate(s.orientation, [0, 0, 1]), v = Math.hypot(...s.velocity);
    const off = wrap(Math.atan2(to[0] - s.position[0], to[2] - s.position[2]) - Math.atan2(n[0], n[2]));
    return { yaw: clamp(2 * off, 1), throttle: v < speed ? 0.3 : 0, aux: { brake: v > speed + 1 ? 0.4 : 0 } };
  };
  return (now) => {
    const { snap, s, time } = now, [x, , z] = s.position, id = snap.stepId, v = Math.hypot(...s.velocity);
    const aim = snap.markers.find((m) => m.kind === 'gate' && m.state === 'active')?.position;
    if (id.startsWith('checklist')) return id.endsWith('controls') ? (time < 1 ? { roll: 0.6 } : { pitch: time < 4 ? 0.6 : 0 }) : id.endsWith('throttle') ? { throttle: 1 } : {};
    if (id === 'roll-ahead' || id === 'steer' || id === 'taxi-runway') return aim ? taxi(s, aim, 5) : {};
    if (id === 'stop' || id === 'hold-short') {
      const side = id === 'stop' ? 180 : -180;
      return { ...taxi(s, [x - 12, 0, side], 3), ...(x < 92 ? { throttle: 0, aux: { brake: 1 } } : {}) };
    }
    if (id === 'full-power') return { throttle: 1 };
    if (id === 'rotate' || (id === 'solo-takeoff' && s.onGround)) return { throttle: 1, pitch: v > 29 ? 0.4 : 0, yaw: clamp(-0.05 * (x - 70) - 2 * Math.atan2(s.velocity[0], Math.max(1, s.velocity[2])), 0.5) };
    if (id === 'climb-out' || id === 'solo-takeoff') return { ...(aim ? fly(now, aim, 34) : {}), throttle: 1 };
    if (id === 'level-out') return { throttle: 1 };
    if (id === 'power-back') return { throttle: 0.75 };
    if (id === 'solo-level') return fly(now, [70, 65, z + 300], 40);
    if (id === 'descend') return { throttle: 0.1 };
    if (id.endsWith('flaps')) return { aux: { flaps: 0.34 }, ...fly(now, [70, 74, z + 300], 34) };
    if (id === 'practice-flare' || id === 'touchdown') {
      const h = now.height;
      if (s.onGround) return { aux: { flaps: 0.34, brake: 0.6 }, yaw: clamp(-0.05 * (x - 70) - 2 * Math.atan2(s.velocity[0], Math.max(1, s.velocity[2])), 0.4) };
      return { ...fly(now, [70, 0, z + 150], 30, { vy: h < 7 ? -0.3 - h * 0.2 : -2.6, idle: h < 7 }), aux: { flaps: 0.34 } };
    }
    if (id === 'practice-slope' || id === 'glideslope') return aim ? { ...fly(now, aim, 31), aux: { flaps: 0.34 } } : { aux: { flaps: 0.34 } };
    return aim ? fly(now, aim, id === 'base-final' ? 36 : 40) : {};
  };
}

for (const id of LESSONS) for (const { id: aircraft } of lessonAircraft(id)) {
  for (const level of ASSIST_LEVELS) {
    test(`${id} can be flown through on the ${aircraft} on ${level}`, () =>
      assertFlown(id, aircraft, level, pilot(), { attempts: level === 'sport' ? 2 : 1, aloneOnAcro: id === 'real-plane-cockpit' }));
  }
  test(`${id} is not passed by waiting`, () => assertNotPassedByWaiting(id, aircraft, 'trainer'));
}

test('the circuit goes on from a restart before the turn beside the runway', () => {
  const { phase, attempts, story } = flyLesson('real-plane-circuit', 'tourer', 'trainer', pilot(), { from: 'downwind', until: 'downwind' });
  assert.equal(phase, 'step_complete', story);
  assert.ok(attempts <= 2, story); // the restart itself is one
});

test('real airplanes: only what is flown alone is graded, and every control handed over is said', () => LESSONS.forEach(assertPracticeThenAlone));

test('the turn of the taxi practice is not passed by rolling straight on', () => {
  const { at, phase, story } = flyLesson('real-plane-cockpit', 'tourer', 'trainer', () => ({ throttle: 0.4 }), { limit: 60, until: 'steer' });
  assert.equal(at, 'steer', story);
  assert.notEqual(phase, 'step_complete', story);
  assert.match(story, /steer\/failed missedTurn/);
});
