// The RC helicopter lessons, each flown to a pass with the sticks alone at every assist level.
import { test } from 'node:test';
import { ASSIST_LEVELS } from '../src/assist.ts';
import { assertAloneWaits, assertFlown, assertNotPassedByWaiting, assertPracticeThenAlone, lessonAircraft } from './lessonFlight.ts';
import { rotorHands, type Aim } from './rotorHands.ts';

const LESSONS = ['rc-heli-hover', 'rc-heli-orientation', 'rc-heli-forward', 'rc-heli-landing'];
/** The nose away from the pilot at the pad, to the pilot's side, and towards the pilot. */
const AWAY = Math.atan2(12, 20), SIDE = Math.PI / 2;
const NOSE: Record<string, number> = {
  'pedal-left': AWAY - SIDE, 'side-left': AWAY - SIDE,
  'pedal-right': AWAY + SIDE, 'nose-first': AWAY + SIDE, 'side-right': AWAY + SIDE,
  'face-you': AWAY + Math.PI, 'nose-in': AWAY + Math.PI,
};
const DOWN = ['lower', 'settle', 'set-down', 'touchdown'];

const pilot = (id: string, aircraft: string) => rotorHands(aircraft, ({ snap, height }): Aim => {
  const step = snap.stepId;
  if (step === 'lift' || step === 'lift-hover') return { climb: height < 2.4 ? 0.8 : 0, nose: AWAY };
  if (step === 'descend' || (step === 'lower' && id === 'rc-heli-landing')) return { climb: height > 1.5 ? -0.6 : 0, nose: AWAY, most: 1 };
  if (DOWN.includes(step)) return { climb: -0.6, nose: AWAY, most: 1 };
  if (id !== 'rc-heli-forward') return { nose: NOSE[step] ?? AWAY, most: 1.5 };
  if (step === 'oval-orb') return { most: 9 };
  return step === 'stop' || step === 'return-hover' ? { most: 4 } : { most: 4, through: true };
});

for (const id of LESSONS) for (const { id: aircraft } of lessonAircraft(id)) {
  for (const level of ASSIST_LEVELS) test(`${id} can be flown through on the ${aircraft} on ${level}`, () => assertFlown(id, aircraft, level, pilot(id, aircraft), { attempts: 1, aloneOnAcro: true }));
  test(`${id} is not passed by waiting`, () => assertNotPassedByWaiting(id, aircraft, 'trainer'));
  test(`${id} alone starts at rest on the ${aircraft}`, () => assertAloneWaits(id, aircraft));
}

test('RC helicopters: only what is flown alone is graded, and every control handed over is said', () => LESSONS.forEach(assertPracticeThenAlone));
