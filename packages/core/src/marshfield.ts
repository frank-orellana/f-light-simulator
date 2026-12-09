// Marshfield Municipal Airport (George Harlow Field, KGHG), Massachusetts: a beginners' map
// on real coordinates. The origin is the airport's reference point, the middle of its one
// runway; positions come from FAA data and are measured off MassGIS aerial imagery
// (public domain, credit: MassGIS (Bureau of Geographic Information), Commonwealth of
// Massachusetts EOTSS).
import {
  geoToLocal, HILLS, PERIMETER, scatterTrees, type FieldMap, type GeoPoint, type Structure,
} from './map.ts';
import type { Vec3 } from './math.ts';

/** Airport reference point; elevation 8.9 ft. */
const ORIGIN: GeoPoint = { lat: 42.097499, lon: -70.67302, elevation: 2.7 };

// Runway 6/24: 3,900 x 100 ft asphalt. Its ends (FAA), in metres from the origin.
const END_6 = geoToLocal(ORIGIN, 42.0937872, -70.6781956);
const END_24 = geoToLocal(ORIGIN, 42.1012105, -70.6678441);
const CENTRE = [(END_6[0] + END_24[0]) / 2, (END_6[1] + END_24[1]) / 2];
/** About 46° true: from runway 6's end towards 24's (north-east). */
export const RUNWAY_HEADING = Math.atan2(END_24[0] - END_6[0], END_24[1] - END_6[1]);
export const RUNWAY_LENGTH = Math.hypot(END_24[0] - END_6[0], END_24[1] - END_6[1]);

/**
 * A point in runway axes: along metres from the middle towards 24, across metres to the
 * right of that (south-east; the apron and hangars are on the left, north-west).
 */
function onRunway(along: number, across: number): [number, number] {
  const sin = Math.sin(RUNWAY_HEADING), cos = Math.cos(RUNWAY_HEADING);
  return [CENTRE[0] + along * sin + across * cos, CENTRE[1] + along * cos - across * sin];
}
/** A box lined up with the runway, placed in runway axes. */
const aligned = (along: number, across: number, s: Omit<Structure, 'x' | 'z' | 'heading'>): Structure => {
  const [x, z] = onRunway(along, across);
  return { ...s, x, z, heading: RUNWAY_HEADING };
};

const STRUCTURES: Structure[] = [
  aligned(0, 0, { kind: 'runway', width: 30.48, length: RUNWAY_LENGTH, top: 0.05, surface: 'asphalt' }),
];

const at = (along: number, across: number, y: number): Vec3 => {
  const [x, z] = onRunway(along, across);
  return [x, y, z];
};

export const MARSHFIELD: FieldMap = {
  id: 'marshfield',
  origin: ORIGIN,
  perimeter: PERIMETER,
  // On the runway's north-west half, 200 m before the middle, facing 24.
  start: at(-185, -8, 0),
  startHeading: RUNWAY_HEADING,
  // On the grass between the runway and the parallel taxiway, near the apron.
  pilot: at(-200, -35, 1.7),
  hills: HILLS,
  trees: scatterTrees(11, HILLS.from, [
    { x: CENTRE[0], z: CENTRE[1], halfX: 90, halfZ: RUNWAY_LENGTH / 2 + 600, heading: RUNWAY_HEADING },
    { ...xz(onRunway(-250, -160)), halfX: 110, halfZ: 220, heading: RUNWAY_HEADING }, // apron, hangars
  ]),
  structures: STRUCTURES,
};

function xz([x, z]: [number, number]) { return { x, z }; }
