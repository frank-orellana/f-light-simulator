// A made-up small-town airfield for training: two strips, hangars, and a roof to land on.
import { HILLS, PERIMETER, pilotBeside, scatterTrees, type FieldMap, type Structure } from './map.ts';

/**
 * A 700 m main runway for light aircraft (x 70), with an apron, three hangars, and a full-length
 * parallel taxiway with four connectors east of it. A 160 m strip for RC models, gliders and
 * ultralights (x 0), linked to the main runway by a cross-field taxiway, with an RC parallel
 * taxiway, pit/hangar aprons, two small hangars and the pilots' lounge (offices, flat roof 6 m
 * up, long enough to land an RC model on) to the west.
 */
const AIRFIELD: Structure[] = [
  // Main GA runway, apron, parallel taxiway A, four runway connectors, and three hangars (east).
  { kind: 'runway', x: 70, z: 0, width: 18, length: 700, top: 0.05, surface: 'asphalt' },
  { kind: 'apron', x: 100, z: -15, width: 42, length: 150, top: 0.05, surface: 'concrete' },
  { kind: 'taxiway', x: 102, z: -213, width: 10, length: 246, top: 0.05, surface: 'asphalt' },
  { kind: 'taxiway', x: 102, z: 198, width: 10, length: 276, top: 0.05, surface: 'asphalt' },
  ...[-330, -180, 180, 330].map((z): Structure =>
    ({ kind: 'taxiway', x: 88, z, width: 12, length: 18, heading: Math.PI / 2, top: 0.05, surface: 'asphalt' })),
  ...[-65, -40, -15].map((z): Structure =>
    ({ kind: 'hangar', x: 134, z, width: 26, length: 22, top: 8, surface: 'concrete', doors: [{ side: 3, along: 0, width: 17, height: 6 }] })),

  // Cross-field connector between the RC strip (x 5) and main runway (x 61).
  { kind: 'taxiway', x: 33, z: 12, width: 6, length: 56, heading: Math.PI / 2, top: 0.03, surface: 'asphalt' },

  // RC strip, parallel taxiway, three strip connectors, lounge & hangar aprons, hangars and lounge (west).
  { kind: 'runway', x: 0, z: 20, width: 10, length: 160, top: 0.03, surface: 'asphalt' },
  { kind: 'taxiway', x: -17, z: 16, width: 6, length: 132, top: 0.03, surface: 'asphalt' },
  ...[-47, 12, 79].map((z): Structure =>
    ({ kind: 'taxiway', x: -9.5, z, width: 6, length: 9, heading: Math.PI / 2, top: 0.03, surface: 'asphalt' })),
  { kind: 'apron', x: -27, z: -20, width: 14, length: 34, top: 0.03, surface: 'concrete' },
  { kind: 'apron', x: -22.5, z: 45, width: 5, length: 38, top: 0.03, surface: 'concrete' },
  ...[35, 55].map((z): Structure =>
    ({ kind: 'hangar', x: -30, z, width: 10, length: 14, top: 4.5, surface: 'concrete', doors: [{ side: 1, along: 0, width: 11, height: 3.4 }] })),
  { kind: 'building', x: -42, z: -20, width: 16, length: 34, top: 6, surface: 'concrete' },
];

/** A few houses among the trees east of the hangars, where drones start (TOWN_AIRFIELD.spots.drone). */
const HOUSES: Structure[] = ([[166, 96, 0.1], [194, 96, -0.15], [165, 118, 1.6], [195, 119, 1.45], [180, 134, 0]] as const)
  .map(([x, z, heading]): Structure => ({ kind: 'house', x, z, width: 9, length: 12, heading, top: 3.2, ridge: 6, surface: 'concrete' }));

export const TOWN_AIRFIELD: FieldMap = {
  id: 'town',
  perimeter: PERIMETER,
  start: [0, 0, -40],
  startHeading: 0,
  pilot: pilotBeside([0, 0, -40], 0),
  anchors: {
    // For lessons: the pilot between the strip and its taxiway, nearer the strip than the hover pad's,
    // close to the airplane at the start and to the takeoff lesson's first gate.
    rcStrip: { position: [0, 0, -40], heading: 0, pilot: [-8, 1.7, -28] },
    // Up the taxiway from the airplane, towards the taxi lesson's first gates.
    rcTaxi: { position: [-17, 0, -30], heading: 0, pilot: [-11, 1.7, -22] },
    rcPad: { position: [0, 0, -10], heading: 0, pilot: [-12, 1.7, -30] },
    mainRunway: { position: [70, 0, -300], heading: 0 },
    apron: { position: [100, 0, -15], heading: 0 },
    apronTaxi: { position: [102, 0, -68], heading: Math.PI },
    roof: { position: [-42, 6, -20], heading: 0, pilot: [-12, 1.7, -30] },
  },
  spots: { drone: { position: [180, 0, 100], heading: 0, pilot: pilotBeside([180, 0, 100], 0) } },
  hills: HILLS,
  // Uneven grass west of the RC strip, south of the kart circuit: clear of what the lessons and races use.
  bumps: [
    { x: -125, z: 45, radius: 20, height: 2.5 }, // a mound, 11° at its steepest
    { x: -160, z: 25, radius: 10, height: 2.2 }, // a knoll, 19°
    { x: -165, z: 60, radius: 14, height: -0.9 }, // a hollow
    { x: -112, z: 12, radius: 5, height: 0.35 },
    { x: -122, z: 10, radius: 4, height: 0.25 },
    { x: -131, z: 14, radius: 5, height: -0.3 },
  ],
  trees: scatterTrees(7, HILLS.from, [
    { x: 0, z: 0, halfX: 30, halfZ: 160 }, // the small strip
    { x: -12, z: -30, halfX: 25, halfZ: 25 }, // the RC pilot's spot
    { x: 70, z: 0, halfX: 50, halfZ: 650 }, // the main runway, taxiway A and approaches
    { x: 115, z: -15, halfX: 50, halfZ: 90 }, // apron and hangars
    { x: -38, z: 10, halfX: 25, halfZ: 65 }, // lounge, RC aprons and small hangars
    { x: 180, z: 94, halfX: 6, halfZ: 14 }, // where drones start, and their pilot
    ...HOUSES.map(({ x, z, heading }) => ({ x, z, halfX: 7, halfZ: 8, heading })),
  ]).filter(({ x, z }) => x < -154 || x > -32 || z < 83 || z > 170), // keep the rest of town's tree layout
  structures: [...AIRFIELD, ...HOUSES],
  // A windsock in its segmented circle west of the main runway, in sight of both pilots' spots.
  airportMeta: { windsock: { x: 45, z: -100, segmentedCircle: true } },
};
