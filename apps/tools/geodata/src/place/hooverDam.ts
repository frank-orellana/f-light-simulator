// The Hoover Dam: a model of the library that stands where no data has it (the photo shows it lying flat, the heights smear it
// over 10 m). Measured from the 1 m heights and the photo of the USGS and NAIP, whose grid is turned 1.33 degrees from north there.
import type { CityPart } from './cityTiles.ts';
import { libraryModel, modelParts } from './libraryModel.ts';
import { type GeoPoint, localToGeo, tileBounds, type TileKey } from './simCore.ts';
import type { Fan, Levelled } from './terrain.ts';

/** The middle of the crest's arc: the model's; its front looks up the lake. */
const MIDDLE: GeoPoint = { lat: 36.015312, lon: -114.738409, elevation: 0 }, HEADING = 46.33 * Math.PI / 180;
/** The river below it and the lake behind it, from the sea, m. The model's height 0 is the river's. */
const RIVER = 197, LAKE = 330;

/** So far to the right of the middle (Arizona's side) and in front of it, m, as [east, north]. */
const turned = (x: number, z: number, heading = HEADING): [number, number] => [x * Math.cos(heading) + z * Math.sin(heading), z * Math.cos(heading) - x * Math.sin(heading)];
const levelAt = (x: number, z: number, height: number, radius: number, blend: number, from = MIDDLE, heading = HEADING): Levelled => {
  const [lat, lon] = localToGeo(from, ...turned(x, z, heading));
  return { lat, lon, height, radius, blend };
};
/** Discs along an arc round the middle, from one heading to another (degrees), no further apart than they are wide. */
const along = (r: number, from: number, to: number, height: number, radius: number, blend: number): Levelled[] => {
  const count = Math.ceil((to - from) * Math.PI / 180 * r / radius);
  return Array.from({ length: count + 1 }, (_, i) => { const a = (from + (to - from) * i / count) * Math.PI / 180; return levelAt(r * Math.sin(a), r * Math.cos(a), height, radius, blend); });
};
const row = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

/** The dam's bare face, between the rocks: how far from the middle, between which headings (degrees), and how high the ground may be under it, over the river. */
const FACE: readonly (readonly [r: number, from: number, to: number, height: number])[] = [
  [132, -44, 44, 139], [124, -40, 32, 124], [116, -40, 32, 113], [108, -40, 34, 102], [100, -42, 36, 91], [92, -46, 42, 80],
  [84, -44, 40, 69], [76, -40, 32, 58], [68, -32, 28, 47], [60, -26, 22, 38],
];

/** The bypass's bridge, as in libraryBridges.ts. Its banks stand level with its deck; the heights, 10 m apart, have them slope away under the road. */
const BYPASS: GeoPoint = { lat: 36.012523, lon: -114.741349, elevation: 0 }, BYPASS_HEADING = 120.17 * Math.PI / 180;
const bank = (zs: readonly number[], height: number) => zs.flatMap((z) => [-6, 6].map((x) => levelAt(x, z, height, 9, 8, BYPASS, BYPASS_HEADING)));

/** The ground as it is under it and round it, without the dam and its powerhouse. */
export const HOOVER_GROUND: readonly Levelled[] = [
  ...along(151, -36, 39, LAKE, 11, 3),
  // Under the powerhouse's middle. It evens out over several of the ground's squares (4 m): a wall there is a saw's edge where it meets the face.
  ...[42, 32, 22].flatMap((z) => row(-48, 48, 16).map((x) => levelAt(x, z, RIVER + 25, 10, 18))),
  ...row(-155, -5, 10).flatMap((z) => [-34, 34].map((x) => levelAt(x, z, RIVER + 5, 8, 6))),
  ...[-22, 22].map((x) => levelAt(x, 0, RIVER, 6, 6)), // or the rock stands before the middle's windows
  ...row(-60, -6, 9).flatMap((z) => [-10, 0, 10].map((x) => levelAt(x, z, RIVER, 9, 3))),
  ...bank([-357, -366, -375], 462.8), ...bank([244, 253, 262], 463.8),
];

/** The rock behind its face. It evens out sideways over more than the ground's squares (4 m), or the edge along the dam is a saw's. */
export const HOOVER_FACE: Fan = {
  lat: MIDDLE.lat, lon: MIDDLE.lon, blend: 20,
  rings: [...FACE].reverse().map(([r, from, to, height]) => ({ r, from: HEADING + from * Math.PI / 180, to: HEADING + to * Math.PI / 180, height: RIVER + height })),
};

/** The ground under the crest's ends, just under its road: the heights, 1 m apart where it is steep, have the crest itself in them, 0.3 m over ours. */
const ends = ([from, to]: readonly [number, number]): Fan => ({
  lat: MIDDLE.lat, lon: MIDDLE.lon, blend: 3, rings: [141, 152].map((r) => ({ r, from: HEADING + from * Math.PI / 180, to: HEADING + to * Math.PI / 180, height: RIVER + 177.8 })),
});
export const HOOVER_CUTS: readonly Fan[] = [HOOVER_FACE, ends([-62, -36]), ends([39, 62])];

const [lat, lon] = localToGeo(MIDDLE, ...turned(0, -60)), [east, north] = turned(0, 60);
let made: CityPart[] | undefined;
/** The dam, in the tile that has the river in front of it (a CityReader). */
export async function* hooverDam(tile: TileKey): AsyncGenerator<CityPart> {
  const b = tileBounds(tile);
  if (lat < b.south || lat >= b.north || lon < b.west || lon >= b.east) return;
  yield* made ??= modelParts(libraryModel('hooverDam'), {
    place: { lat, lon, elevation: 0 }, at: [east, north], heading: HEADING, lot: 1, facades: { powerhouse: 'concrete', walk: 'concrete', visitor: 'concrete', visitorGlass: 'glass' }, clears: [[-70, -165], [70, -165], [70, 60], [135, 60], [90, 135], [0, 155], [-90, 135], [-150, 0], [-100, -20], [-70, 40]],
  });
}
