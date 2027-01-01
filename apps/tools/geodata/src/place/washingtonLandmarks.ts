// Washington's landmarks: models of the library, made in the model editor, that stand in the stead of what the city's own model
// has for them. How they look is the model's; where they stand, and the level ground under them, is here. Their outlines and
// heights are measured from the laser scan of 2014 (as scans/washington-bridges.json) and the city's photo of 2025.
import type { CityPart } from './cityTiles.ts';
import { libraryModel, modelParts, type Standing } from './libraryModel.ts';
import type { GeoPoint } from './simCore.ts';
import type { Levelled } from './terrain.ts';

interface Landmark extends Standing {
  /** What stands for it in the city's model: some twice. */
  lots: readonly number[];
  /** Level ground at its feet, from the sea, m: the terrain's own grid smears stairs and terraces out over it. */
  ground?: readonly Levelled[];
}

/** So far east and north of a place, m. */
const near = (lat: number, lon: number, east: number, north: number) => ({ lat: lat + north / 110990, lon: lon + east / 86640 });
const point = (lat: number, lon: number, east = 0, north = 0): GeoPoint => ({ ...near(lat, lon, east, north), elevation: 0 });
/** Discs of level ground round a place: each so far east and north of it, so high from the sea, so wide, and as far again to the ground beside it, m. */
const level = (lat: number, lon: number, discs: readonly (readonly [east: number, north: number, height: number, radius: number, blend: number])[]): Levelled[] =>
  discs.map(([east, north, height, radius, blend]) => ({ ...near(lat, lon, east, north), height, radius, blend }));

/** The middle of the World War II Memorial's pool, and how far it is turned from north. */
const POOL = [38.889406, -77.04052] as const, TURN = -0.94 * Math.PI / 180;
const alongPool = (east: number, north: number, radius: number, blend: number) =>
  [east * Math.cos(TURN) + north * Math.sin(TURN), north * Math.cos(TURN) - east * Math.sin(TURN), 0.7, radius, blend] as const;

/** By the name of the model. */
const LANDMARKS = {
  // From the paving at the foot of the great stairs, 92 m west of its middle.
  capitol: {
    place: point(38.889821, -77.009069, -92), at: [92, 0], lot: 1, lots: [78583, 78694],
    roofs: { marble: [236, 238, 234], terraceStone: [206, 203, 194], stairStone: [232, 229, 221] }, clears: [[-104, -132], [190, -132], [190, 132], [-104, 132]],
    ground: level(38.889821, -77.009069, [[-92, 0, 13.2, 11, 8], ...[-31, -20, -7, 7, 20, 31].map((n) => [Math.abs(n) > 9 ? -72 : -69, n, 17, 8, 4] as const), [50, 0, 26.9, 14, 8], [60, -88.7, 25.8, 17, 10], [60, 88.7, 25.8, 17, 10]]),
  },
  // From the lawn in front of the bow.
  whiteHouse: {
    place: point(38.897634, -77.036658, 8.25, -20), at: [0, 20], lot: 1, lots: [73024, 73025],
    walls: { roof: [240, 239, 234] }, roofs: { white: [236, 235, 230] }, clears: [[-114.25, -70], [97.75, -70], [97.75, 38], [-114.25, 38]],
  },
  // From the plaza in front of it.
  lincolnMemorial: {
    place: point(38.889276, -77.04909), at: [-90.1, 0], lot: 1, lots: [79494],
    walls: { plaza: [196, 176, 142], lawn: [70, 88, 50], skylight: [150, 164, 160] },
    roofs: { granite: [214, 208, 196], marble: [240, 237, 230], plazaWalls: [190, 178, 154], lawn: [98, 112, 70], skylight: [124, 146, 142] }, clears: [[22.5, -28], [82.5, -28], [82.5, 28], [22.5, 28]],
    ground: level(38.889276, -77.04909, [[-93.6, 0, 9.9, 43, 12]]),
  },
  // From the path north of it.
  jeffersonMemorial: {
    place: point(38.8813801, -77.0365474, 0, 57), at: [0, -57], lot: 1, lots: [85122],
    roofs: { marble: [240, 238, 232], granite: [226, 222, 210] }, clears: [[-46, -46], [46, -46], [46, 54], [-46, 54]],
    ground: level(38.8813801, -77.0365474, [-22, 0, 22].map((east) => [east, 53, 3.15, 12, 6] as const)),
  },
  washingtonMonument: { place: point(38.889479, -77.0352454), lot: 1, foot: 3, lots: [79483], roofs: { upperMarble: [232, 224, 208], entrance: [92, 98, 106] } },
  // The city's model leaves it out. Its plaza is sunk and level, up to the ramps and to the Freedom Wall: the elevation data has it as a hollow.
  wwiiMemorial: {
    place: point(...POOL), heading: TURN, lot: 1, lots: [],
    roofs: { granite: [218, 213, 203], paving: [196, 190, 179] }, clears: [[-49, -62], [76, -62], [76, 62], [-49, 62]],
    ground: level(...POOL, [alongPool(0, 24.2, 32, 5), alongPool(0, -24.2, 32, 5), alongPool(-22, 0, 19, 5), alongPool(-26, 13, 14, 5), alongPool(-26, -13, 14, 5), alongPool(-31, 0, 14, 3), alongPool(16, 0, 18, 10)]),
  },
  // The three below are measured from the city's own model, whose roofs are within 0.3 m of the scan. Their fronts look at the Mall, but for the East Building's plan, which is as it lies.
  // From the lowest ground, behind it: in front the lawn is banked up to the portico.
  naturalHistoryMuseum: {
    place: point(38.891001, -77.025973, -61, 79), at: [61, -79], heading: Math.PI - 0.92 * Math.PI / 180, lot: 1, lots: [77885],
    roofs: { granite: [214, 209, 197], base: [196, 188, 172] },
  },
  // From the pavement of Constitution Avenue, at the foot of its stairs.
  nationalArchives: { place: point(38.892822, -77.022938, 0, -62), at: [0, 62], heading: Math.PI, lot: 1, lots: [76392], roofs: { limestone: [218, 208, 188] } },
  // The open map has houses where the pyramids in its plaza are, across 4th Street.
  nationalGalleryEast: {
    place: point(38.891303, -77.016555, 0, -45), at: [0, 45], lot: 1, lots: [77939],
    roofs: { marble: [205, 190, 179] }, clears: [[-134, -6], [-110, -6], [-110, 12], [-134, 12]],
  },
} satisfies Record<string, Landmark>;
type Name = keyof typeof LANDMARKS;
const names = Object.keys(LANDMARKS) as Name[], entries: readonly [Name, Landmark][] = names.map((name) => [name, LANDMARKS[name]]);

const made = new Map<Name, CityPart[]>();
/** A landmark's parts, made once: many tiles may have a side of it. */
export function landmark(name: Name): CityPart[] {
  let parts = made.get(name);
  if (!parts) made.set(name, parts = modelParts(libraryModel(name), LANDMARKS[name]));
  return parts;
}

/** What to have in the stead of a building of the city's model: nothing for a landmark's second. */
export function landmarkOf(lot: number): CityPart[] | undefined {
  const own = entries.find(([, { lots }]) => lots.includes(lot));
  return own && (own[1].lots[0] === lot ? landmark(own[0]) : []);
}

/** The landmarks that the city's model leaves out, by where they stand. */
export const LEFT_OUT = entries.filter(([, { lots }]) => !lots.length).map(([name, { place }]) => ({ name, place }));
export const LANDMARK_GROUND: readonly Levelled[] = entries.flatMap(([, { ground = [] }]) => ground);
