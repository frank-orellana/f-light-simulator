// The Golden Gate's toll plaza and the visitors' buildings by it: models of the library, in place of what the scan makes of them (a canopy that is
// a wall, houses for the rest). Measured from the USGS's 2023 lidar; the deck between the plaza and the bridge is libraryBridges.ts's.
import type { CityPart, CityReader } from './cityTiles.ts';
import { libraryModel, modelParts, type Standing } from './libraryModel.ts';
import { type GeoPoint, geoToLocal, localToGeo, tileBounds, type TileKey } from './simCore.ts';

/** The middle of both models' axes, on the road just north of the canopy: x along the canopy to the visitors' side, z to the bridge. */
const PLAZA: GeoPoint = { lat: 37.807298, lon: -122.475838, elevation: 0 }, HEADING = -38.3027 * Math.PI / 180;
const turned = (x: number, z: number): [east: number, north: number] => [x * Math.cos(HEADING) + z * Math.sin(HEADING), z * Math.cos(HEADING) - x * Math.sin(HEADING)];

type Corners = NonNullable<Standing['clears']>;
/** The offices, the canopy and the Round House; and the lower plaza, 6 m under it. What stands there of the scan and of the open map goes. */
const UPPER: Corners = [[-40, -95], [57, -95], [57, 46], [-12, 46], [-40, 44]], LOWER: Corners = [[57, -80], [119, -80], [119, -3], [57, -3]];

/** ground: where a model's heights are counted from, m in the plaza's axes; middle: the model's own. */
const MODELS: readonly { model: string; ground: readonly [number, number]; middle: readonly [number, number]; lot: number; foot: number; clears: Corners }[] = [
  { model: 'goldenGateTollPlaza', ground: [0, -30], middle: [0, 0], lot: 1, foot: 8, clears: UPPER },
  { model: 'goldenGateWelcomeCenter', ground: [101.5, -13], middle: [101.5, -13], lot: 101, foot: 3, clears: LOWER },
];

const made = MODELS.map(({ model, ground, middle, clears, ...standing }) => {
  const [lat, lon] = localToGeo(PLAZA, ...turned(...ground)), at = turned(middle[0] - ground[0], middle[1] - ground[1]);
  let parts: CityPart[] | undefined;
  return { lat, lon, parts: () => parts ??= modelParts(libraryModel(model), { ...standing, at, heading: HEADING, clears: clears.map(([x, z]) => [x - middle[0], z - middle[1]]), place: { lat, lon, elevation: 0 } }) };
});

const within = (x: number, z: number, corners: Corners): boolean => corners.reduce((inside, [ax, az], i) => {
  const [bx, bz] = corners[(i + 1) % corners.length];
  return (az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az) ? !inside : inside;
}, false);
const isReplaced = ({ centre, bridge }: CityPart): boolean => {
  if (bridge) return false;
  const [east, north] = geoToLocal(PLAZA, centre.lat, centre.lon), x = east * Math.cos(HEADING) - north * Math.sin(HEADING), z = east * Math.sin(HEADING) + north * Math.cos(HEADING);
  return within(x, z, UPPER) || within(x, z, LOWER);
};

/** How far from its ground a model reaches, m: the plaza is at a tile's edge, and what is cleared goes over it. */
const REACH = 160;
const meets = (tile: TileKey, lat: number, lon: number): boolean => {
  const b = tileBounds(tile), place = { lat, lon, elevation: 0 }, [west, south] = geoToLocal(place, b.south, b.west), [east, north] = geoToLocal(place, b.north, b.east);
  return west < REACH && east > -REACH && south < REACH && north > -REACH;
};

/** A city's buildings with the toll plaza's models in place of its own there. */
export const withTollPlaza = (read: CityReader): CityReader => async function* (tile: TileKey) {
  for (const { lat, lon, parts } of made) if (meets(tile, lat, lon)) yield* parts();
  for await (const part of read(tile)) if (!isReplaced(part)) yield part;
};
