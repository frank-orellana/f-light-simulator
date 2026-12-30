// The FPV drone lessons, each flown to a pass on both drones with the sticks alone.
import { test } from 'node:test';
import { ASSIST_LEVELS } from '../src/assist.ts';
import { findLesson } from '../src/lessons.ts';
import { rotate } from '../src/math.ts';
import { assertAloneWaits, assertFlown, assertNotPassedByWaiting, assertPracticeThenAlone, lessonAircraft } from './lessonFlight.ts';
import { rotorHands, type Aim } from './rotorHands.ts';

const LESSONS = ['fpv-drone-hover', 'fpv-drone-forward', 'fpv-drone-acro', 'fpv-drone-landing'];
/** The steps that turn the nose: 1 right, -1 left, on until the step is done. */
const TURN: Record<string, 1 | -1> = { 'look-right': 1, 'turn-right': 1, 'turn-left': -1, 'bank-right': 1, 'bank-left': -1 };
const pilot = (aircraft: string) => rotorHands(aircraft, ({ snap, step: { goal }, s, height }): Aim => {
  const step = snap.stepId, ahead = rotate(s.orientation, [0, 0, 1]);
  if (goal.kind === 'heading' && TURN[step]) return { nose: Math.atan2(ahead[0], ahead[2]) + TURN[step], climb: 0, most: 1 };
  if (step === 'look-left') return { nose: 0, climb: 0, most: 1 };
  if (step === 'lift' || step === 'low-hover') return { climb: height < 2.4 ? 0.8 : 0, nose: 0 };
  if (step === 'higher' || step === 'high-hover') return { climb: height < 5.5 ? 0.8 : 0, nose: 0 };
  if (step === 'settle' || step === 'touchdown') return { most: 1.5, climb: Math.hypot(s.position[0], s.position[2] + 10) < 3 ? -0.8 : 0, nose: 0 };
  if (step === 'hold-height' || step === 'hold-level') return { to: [0, 14, 500], most: 4, through: true, nose: 0 };
  if (step === 'nose-down') return { to: [0, 14, 5000], most: 10, through: true, nose: 0 };
  if (step === 'orb-chase') return { most: 9 };
  if (goal.kind === 'gateSequence') return { most: 4, through: true };
  return { nose: 0, most: 3 };
});

for (const id of LESSONS) for (const { id: aircraft } of lessonAircraft(id)) {
  const need = findLesson(id)!.requireAssist;
  for (const level of need ? [need] : ASSIST_LEVELS) test(`${id} can be flown through on the ${aircraft} on ${level}`, () => assertFlown(id, aircraft, level, pilot(aircraft), { attempts: 1, aloneOnAcro: true }));
  test(`${id} is not passed by waiting on the ${aircraft}`, () => assertNotPassedByWaiting(id, aircraft, need ?? 'trainer'));
  // Acro and the landing begin in the air.
  if (id === 'fpv-drone-hover' || id === 'fpv-drone-forward') test(`${id} alone starts at rest on the ${aircraft}`, () => assertAloneWaits(id, aircraft));
}

test('FPV drones: only what is flown alone is graded, and every control handed over is said', () => LESSONS.forEach(assertPracticeThenAlone));
