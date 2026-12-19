// Marshfield Municipal Airport (George Harlow Field, KGHG), Massachusetts: a beginners' map
// on real coordinates. The origin is the airport's reference point, the middle of its one
// runway; positions come from FAA data and are measured off MassGIS aerial imagery
// (public domain, credit: MassGIS (Bureau of Geographic Information), Commonwealth of
// Massachusetts EOTSS).
// The game loads the geodata place (public/places/marshfield, place.json) and keeps this map's
// taxiways, aprons and anchors on top of it. This map is the fallback when the place can't load,
// and reads the same files.
import {
  geoToLocal, HILLS, PERIMETER, type FieldMap, type GeoPoint, type Structure,
} from './map.ts';
import type { Vec3 } from './math.ts';
import water from './data/marshfield-water.json' with { type: 'json' };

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

/** Paving between along a0..a1 and across c0..c1 (runway axes), traced off the 0.3 m photo. */
const paved = (kind: 'taxiway' | 'apron', a0: number, a1: number, c0: number, c1: number) =>
  aligned((a0 + a1) / 2, (c0 + c1) / 2, {
    kind, width: c1 - c0, length: a1 - a0, top: 0.04, surface: kind === 'apron' ? 'concrete' : 'asphalt',
  });

const STRUCTURES: Structure[] = [
  aligned(0, 0, {
    kind: 'runway', width: 30.48, length: RUNWAY_LENGTH, top: 0.05, surface: 'asphalt',
    runway: { id: '06/24', ends: [{ id: '06', displacedThreshold_m: 91.44 }, { id: '24', displacedThreshold_m: 91.44 }] },
  }),
  // The parallel taxiway, 72 m north-west of the centre line, and its connectors.
  paved('taxiway', -538, 482, -78, -66),
  ...[-532, -242, 156, 476].map((a) => paved('taxiway', a - 6, a + 6, -72, -15)),
  paved('taxiway', 70, 80, 15, 60), // towards the compass circle, south-east
  // The apron with its tie-downs, the paving in front of the hangar row, the painted pad.
  paved('apron', -350, -150, -200, -78),
  paved('apron', -180, -40, -107, -78),
  paved('apron', -30, 95, -120, -78),
];

const at = (along: number, across: number, y: number): Vec3 => {
  const [x, z] = onRunway(along, across);
  return [x, y, z];
};

const xz = ([x, , z]: Vec3): [number, number] => [Math.round(x), Math.round(z)];

export const MARSHFIELD: FieldMap = {
  id: 'marshfield',
  origin: ORIGIN,
  perimeter: PERIMETER,
  worldReach: 10000,
  // On the runway's north-west half, 200 m before the middle, facing 24.
  start: at(-185, -8, 0),
  startHeading: RUNWAY_HEADING,
  // On the grass between the runway and the parallel taxiway, near the apron.
  pilot: at(-200, -35, 1.7),
  // Drones: a clearing among the houses and trees west of the airport, facing the houses.
  spots: { drone: { position: [-400, 0, 20], heading: -1.82, pilot: [-390.3, 1.7, 22.5] } },
  hills: HILLS,
  // Trees where the land cover says forest (geodata: pnpm build-place KGHG), drawn from a file.
  trees: [],
  treeFile: 'places/marshfield/trees.bin',
  water,
  structures: STRUCTURES,
  // From MassGIS footprints (geodata: pnpm build-place KGHG).
  buildingsFile: 'places/marshfield/buildings.json',
  // MassGIS 2025 aerial imagery (geodata: pnpm build-place KGHG): the flying area at 2.4 m a pixel, the 2 km
  // around the airport (the ground view's area) at 1 m, and 600 m around the RC pilot at 0.3 m.
  imagery: [
    { file: 'places/marshfield/far.jpg', half: 2500, pixels: 2048 },
    { file: 'places/marshfield/near.jpg', half: 1000, pixels: 2048 },
    { file: 'places/marshfield/pilot.jpg', half: 300, pixels: 2048, centre: xz(at(-200, -35, 0)) },
  ],
  imageryCredit: 'MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts EOTSS',
  // The airport, levelled out to just past the runway's ends (geodata: pnpm build-place KGHG).
  pois: [{ name: 'KGHG', x: CENTRE[0], z: CENTRE[1], radius: RUNWAY_LENGTH / 2 + 100, flatten: 0, blend: 300 }],
  terrainFile: 'places/marshfield/terrain.bin',
  terrainCredit: 'USGS 3DEP, via Terrain Tiles on AWS (Mapzen)',
};
