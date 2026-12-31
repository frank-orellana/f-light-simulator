// Alcatraz's landmarks: models of the library in place of what a scan makes of them, whose cellhouse is a plain block and which
// has neither the lighthouse nor the towers. Measured from the USGS's 2023 lidar. The island's other buildings are the scan's.
import type { CityPart, CityReader } from './cityTiles.ts';
import { libraryModel, modelParts, type Standing } from './libraryModel.ts';
import { type GeoPoint, geoToLocal, localToGeo, tileBounds, type TileKey } from './simCore.ts';

/** What the metres below are counted from. */
const ISLAND: GeoPoint = { lat: 37.8267, lon: -122.423, elevation: 0 };
/** The cellhouse's middle, m east and north of there; its front looks down to the dock. */
const CELLHOUSE = [20, -5] as const, HEADING = 45.6 * Math.PI / 180;
/** Its heights are counted from the yard at its offices, so far to the right of its middle, m: the hill falls away behind it. */
const YARD = 60;
const round = (r: number): [number, number][] => [[-r, -r], [r, -r], [r, r], [-r, r]];

const LANDMARKS: readonly { model: string; east: number; north: number; standing: Omit<Standing, 'place'> }[] = [
  { model: 'alcatrazCellhouse', east: CELLHOUSE[0] + YARD * Math.cos(HEADING), north: CELLHOUSE[1] - YARD * Math.sin(HEADING), standing: {
    at: [-YARD * Math.cos(HEADING), YARD * Math.sin(HEADING)], heading: HEADING, lot: 1, foot: 12, clears: [[-78, -35], [57, -35], [84, -4], [95, 18], [95, 40], [66, 40], [54, 25], [-34, 25], [-34, 11], [-78, 11]] } },
  { model: 'alcatrazWaterTower', east: -72, north: 93.5, standing: { lot: 101, foot: 2, clears: round(10) } },
  { model: 'alcatrazGuardTower', east: 108.5, north: 40, standing: { heading: HEADING, lot: 201, foot: 2, clears: round(4) } },
  { model: 'alcatrazChimney', east: -120.2, north: 172.2, standing: { heading: HEADING, lot: 301, foot: 8, clears: round(3) } },
];

const made = LANDMARKS.map(({ model, east, north, standing }) => {
  const [lat, lon] = localToGeo(ISLAND, east, north);
  let parts: CityPart[] | undefined;
  return { lat, lon, parts: () => parts ??= modelParts(libraryModel(model), { ...standing, place: { lat, lon, elevation: 0 } }) };
});

/** The scan's own block for the cellhouse: its middle is within so far of ours, m; the next building's is 80 m away. */
const SAME = 40;
const isCellhouse = ({ centre }: CityPart): boolean => {
  const [east, north] = geoToLocal(ISLAND, centre.lat, centre.lon);
  return Math.hypot(east - CELLHOUSE[0], north - CELLHOUSE[1]) < SAME;
};

/** A city's buildings with Alcatraz's landmarks in place of its own. */
export const withAlcatraz = (read: CityReader): CityReader => async function* (tile: TileKey) {
  const b = tileBounds(tile);
  for (const { lat, lon, parts } of made) if (lat >= b.south && lat < b.north && lon >= b.west && lon < b.east) yield* parts();
  for await (const part of read(tile)) if (!isCellhouse(part)) yield part;
};
