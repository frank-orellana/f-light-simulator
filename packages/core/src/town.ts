// A made-up small-town airfield for training: two strips, hangars, and a roof to land on.
import { HILLS, PERIMETER, scatterTrees, type FieldMap, type Structure } from './map.ts';

/**
 * A 700 m main runway for light aircraft (x 70), with an apron and three hangars east of
 * it. A 160 m strip for RC models, gliders and ultralights (x 0), where the RC pilot stands,
 * with two small hangars and the pilots' lounge (offices, flat roof 6 m up, long enough to
 * land an RC model on) to the west.
 */
const AIRFIELD: Structure[] = [
  { kind: 'runway', x: 70, z: 0, width: 18, length: 700, top: 0.05, surface: 'asphalt' },
  { kind: 'runway', x: 0, z: 20, width: 10, length: 160, top: 0.03, surface: 'asphalt' },
  { kind: 'apron', x: 100, z: -15, width: 42, length: 150, top: 0.05, surface: 'concrete' },
  ...[-65, -40, -15].map((z): Structure =>
    ({ kind: 'hangar', x: 134, z, width: 26, length: 22, top: 8, surface: 'concrete', door: -1 })),
  ...[35, 55].map((z): Structure =>
    ({ kind: 'hangar', x: -30, z, width: 10, length: 14, top: 4.5, surface: 'concrete', door: 1 })),
  { kind: 'building', x: -42, z: -20, width: 16, length: 34, top: 6, surface: 'concrete' },
];

export const TOWN_AIRFIELD: FieldMap = {
  id: 'town',
  perimeter: PERIMETER,
  start: [0, 0, -40],
  startHeading: 0,
  pilot: [-12, 1.7, -30],
  anchors: {
    rcStrip: { position: [0, 0, -40], heading: 0, pilot: [-12, 1.7, -30] },
    rcPad: { position: [0, 0, -10], heading: 0, pilot: [-12, 1.7, -30] },
    mainRunway: { position: [70, 0, -300], heading: 0 },
    apron: { position: [100, 0, -15], heading: 0 },
    roof: { position: [-42, 6, -20], heading: 0, pilot: [-12, 1.7, -30] },
  },
  hills: HILLS,
  trees: scatterTrees(7, HILLS.from, [
    { x: 0, z: 0, halfX: 30, halfZ: 160 }, // the small strip
    { x: -12, z: -30, halfX: 25, halfZ: 25 }, // the RC pilot's spot
    { x: 70, z: 0, halfX: 45, halfZ: 650 }, // the main runway with its approaches
    { x: 115, z: -15, halfX: 50, halfZ: 90 }, // apron and hangars
    { x: -38, z: 10, halfX: 25, halfZ: 60 }, // lounge and small hangars
  ]),
  structures: AIRFIELD,
};
