// The full-size helicopter lessons, each flown to a pass with the controls alone at every assist level.
import { test } from 'node:test';
import { ASSIST_LEVELS } from '../src/assist.ts';
import { assertAloneWaits, assertFlown, assertNotPassedByWaiting, assertPracticeThenAlone, lessonAircraft } from './lessonFlight.ts';
import { rotorHands, type Aim } from './rotorHands.ts';

const LESSONS = ['real-heli-hover', 'real-heli-transition', 'real-heli-approach'];
const LEFT = -Math.PI / 2;
/** The speed over the ground through each part, m/s. */
const SPEED: Record<string, number> = { 'nose-down': 12, climb: 22, 'climb-gates': 20, 'keep-speed': 20, 'come-down': 13, glidepath: 13 };

const pilot = (aircraft: string) => rotorHands(aircraft, ({ snap, step: { goal }, s, height }): Aim | null => {
  const step = snap.stepId;
  if (step.startsWith('checklist')) return null;
  if (step === 'lift' || step === 'lift-hover' || step === 'hover-check') return { climb: height < 3.5 ? 0.8 : 0, nose: 0 };
  if (step === 'pedal-left' || step === 'turn-left') return { nose: LEFT, climb: 0, most: 1 };
  if (step === 'settle' || step === 'touchdown') return { climb: height > 2 ? -0.8 : -0.5, nose: 0, most: 1 };
  if (step === 'level-off' || step === 'cruise') return { to: [100, 60, 5000], most: 24, through: true, nose: 0 };
  // On past the last ring while the next control is handed over.
  if (SPEED[step] && snap.phase === 'step_complete' && goal.kind === 'gateSequence') return { to: [100, s.position[1], 5000], most: SPEED[step], through: true, nose: 0 };
  if (SPEED[step]) return { most: SPEED[step], through: true, nose: 0 };
  return { nose: 0, most: 4 };
});

for (const id of LESSONS) for (const { id: aircraft } of lessonAircraft(id)) {
  for (const level of ASSIST_LEVELS) test(`${id} can be flown through on the ${aircraft} on ${level}`, () => assertFlown(id, aircraft, level, pilot(aircraft), { attempts: 1, aloneOnAcro: true }));
  test(`${id} is not passed by waiting`, () => assertNotPassedByWaiting(id, aircraft, 'trainer'));
  // The approach begins in the air: it is flown in.
  if (id !== 'real-heli-approach') test(`${id} alone starts at rest on the ${aircraft}`, () => assertAloneWaits(id, aircraft));
}

test('real helicopters: only what is flown alone is graded, and every control handed over is said', () => LESSONS.forEach(assertPracticeThenAlone));
