// The helicopters' data (helicopter.ts flies them). Facts and their sources are in
// docs/aircraft-references.md; every ESTIMATE is listed in docs/aircraft-open-questions.md.
import type { HeliSpec } from './helicopter.ts';

const DEG = Math.PI / 180;
const HP = 745.7;

/**
 * Piston Trainer: a two-seat piston trainer helicopter of the most common class, two-bladed
 * teetering rotor, derated four-cylinder engine with a governor. Max gross weight.
 */
export const PISTON_TRAINER: HeliSpec = {
  mass: 622,
  inertia: [620, 520, 140], // ESTIMATE: scaled from larger helicopters by mass^(5/3)
  rotor: {
    radius: 7.67 / 2,
    blades: 2,
    chord: 0.183, // ESTIMATE
    twist: -8 * DEG, // ESTIMATE
    liftSlope: 5.7, // ESTIMATE: a typical blade section
    drag: 0.0098, // ESTIMATE: calibrated to the out-of-ground-effect hover ceiling
    stall: 0.12, // ESTIMATE
    rpm: 510,
    inertia: 250, // ESTIMATE: low inertia, tip weights included
    turns: 'counterclockwise', // ESTIMATE: as most American helicopters
    hub: [0, 1.65, 0], // ESTIMATE: from the overall height
    stiffness: 0,
    flapStop: 12 * DEG, // ESTIMATE
    lock: 5, // ESTIMATE
    collective: [2 * DEG, 14 * DEG], // ESTIMATE: at 75 % radius; down: about 103 % in an autorotation at max gross
    cyclic: 8 * DEG, // ESTIMATE
  },
  tail: {
    radius: 1.07 / 2,
    blades: 2,
    chord: 0.1016,
    twist: 0,
    liftSlope: 5.7, // ESTIMATE
    drag: 0.012, // ESTIMATE
    stall: 0.12, // ESTIMATE
    at: [0, 0.35, -4.5], // ESTIMATE
    gear: 6.4, // ESTIMATE
    pitch: [-6 * DEG, 22 * DEG], // ESTIMATE
  },
  drive: {
    kind: 'piston',
    power: 145 * HP,
    limit: 131 * HP,
    ratio: 2652 / 530,
    inertia: 0.5, // ESTIMATE
    idle: 0.02, // ESTIMATE
    correlator: [0.2, 1.4], // ESTIMATE: about the power a hover needs at sea level
    losses: 0.06, // ESTIMATE: gearboxes, belts and the cooling fan
  },
  governed: 1.04,
  drag: [3, 4.5, 0.85], // ESTIMATE
  stabiliser: { at: [0, 0.2, -4.3], area: 0.25 }, // ESTIMATE
  fin: { at: [0, 0.35, -4.4], area: 0.3 }, // ESTIMATE
  skids: { height: 1.055, track: 1.93, front: 1, back: -1.1 }, // ESTIMATE
  warn: { low: 0.97, high: 1.09 }, // ESTIMATE: horn at 97 %, alert near 110 %
};

/**
 * 450 Electric Sport: a 450-class flybarless RC helicopter on a 3S pack, 710 mm rotor,
 * flybarless unit and heading-hold tail gyro.
 */
export const SPORT_450: HeliSpec = {
  mass: 0.78, // ESTIMATE: 513 g without the power system, plus motor, ESC and a 2200 mAh pack
  inertia: [0.025, 0.027, 0.006], // ESTIMATE
  rotor: {
    radius: 0.71 / 2,
    blades: 2,
    chord: 0.035, // ESTIMATE
    twist: 0, // ESTIMATE: symmetrical RC blades
    liftSlope: 5, // ESTIMATE: low Reynolds number
    drag: 0.018, // ESTIMATE
    stall: 0.13, // ESTIMATE
    rpm: 2800, // ESTIMATE: governed headspeed
    inertia: 0.0025, // ESTIMATE
    turns: 'clockwise', // ESTIMATE: as most RC helicopters
    hub: [0, 0.115, 0], // ESTIMATE
    stiffness: 10, // ESTIMATE: dampers and the flybarless head
    lock: 2.5, // ESTIMATE
    collective: [-3 * DEG, 12 * DEG], // ESTIMATE: a normal pitch curve
    collective3d: [-12 * DEG, 12 * DEG], // ESTIMATE
    cyclic: 8 * DEG, // ESTIMATE
  },
  tail: {
    radius: 0.158 / 2,
    blades: 2,
    chord: 0.014, // ESTIMATE
    twist: 0,
    liftSlope: 5, // ESTIMATE
    drag: 0.02, // ESTIMATE
    stall: 0.13, // ESTIMATE
    at: [0, 0.03, -0.43], // ESTIMATE
    gear: 4.24,
    pitch: [-20 * DEG, 25 * DEG], // ESTIMATE
  },
  drive: {
    kind: 'electric',
    kv: 3400,
    resistance: 0.05, // ESTIMATE
    ratio: 121 / 12,
    inertia: 3e-6, // ESTIMATE
    battery: { cells: 3, resistance: 0.006, capacity: 2200 }, // resistance: ESTIMATE
    losses: 0.08, // ESTIMATE: gears and the tail belt
  },
  governed: 1,
  drag: [0.02, 0.03, 0.008], // ESTIMATE
  stabiliser: { at: [0, 0, -0.33], area: 0.003 }, // ESTIMATE
  fin: { at: [0, 0.03, -0.42], area: 0.004 }, // ESTIMATE
  skids: { height: 0.0815, track: 0.15, front: 0.08, back: -0.09 }, // ESTIMATE
  warn: { low: 0.85, high: 1.15 }, // ESTIMATE
  flybarless: true,
};
