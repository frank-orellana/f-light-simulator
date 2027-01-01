// Which laser scan has a place: our cities' by a table, any other in America by the outlines of all public USGS scans. For scanPlaces.ts,
// measureLandmark.ts, scanBridgeHeights.ts, scanCities.ts and airportRoofs.ts.
import { projectOf } from './lidar.ts';
import type { Bounds } from './scanPieces.ts';
import type { CityId, GeoPoint } from './simCore.ts';
import { cached } from './tiles.ts';

/** The public bucket of USGS scans, a folder each. */
export const USGS = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/';

export interface CityScan {
  scan: readonly string[];
  /** It marks its ground but not its buildings. */
  unmarked?: true;
  /** What areas are counted from. */
  origin: GeoPoint;
  /** The year of the city's own model of its buildings (place/cities.ts). */
  model: number;
}
export const CITY_SCANS: Partial<Record<CityId, CityScan>> = {
  washington: { scan: [`${USGS}USGS_LPC_MD_VA_Sandy_NCR_2014_LAS_2015/`], unmarked: true, origin: { lat: 38.89, lon: -77.03, elevation: 0 }, model: 2013 },
  boston: { scan: [`${USGS}MA_CentralEastern_1_2021/`], origin: { lat: 42.35, lon: -71.07, elevation: 0 }, model: 2026 },
  // The city's own scan stops at the county's border: the second has the airport, the third Oakland's shore. Our buildings are from it.
  sanfrancisco: { scan: [`${USGS}CA_SanFrancisco_1_B23/`, `${USGS}CA_CaliforniaGaps_3_B23/`, `${USGS}CA_AlamedaCo_2_2021/`], unmarked: true, origin: { lat: 37.75, lon: -122.44, elevation: 0 }, model: 2023 },
};

/** Where two passes of the plane overlap, this scan gives the other's points marks of its own: USGS's old 17 and 18, which elsewhere are bridges and noise. */
export const overlaps = (scan: string) => scan.includes('Sandy_NCR_2014');

/** The year a scan was flown, as its name says: NCR_2014_LAS_2015, or B23 for the year it was ordered in. */
export function yearOf(scan: string): number | undefined {
  const name = projectOf(scan), year = /(?:^|_)((?:19|20)\d\d)(?=_|$)/.exec(name)?.[1] ?? (/_[A-Z](\d\d)$/.exec(name)?.[1] ?? '').replace(/^(?=\d)/, '20');
  return year ? +year : undefined;
}

type Ring = [lon: number, lat: number][];
interface Outline { name: string; url: string; year: number; rings: Ring[][] }
let outlines: Promise<Outline[]> | undefined;
/** The outlines of the public USGS scans (github.com/hobuinc/usgs-lidar, 9 MB, once). */
const usgsOutlines = () => outlines ??= cached('lidar/usgs-outlines.geojson', 'https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson').then((file) => {
  const { features } = JSON.parse(file.toString()) as { features: { properties: { name: string; url: string }; geometry: { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] } }[] };
  return features.map(({ properties: { name, url }, geometry: g }) => ({ name, url: url.replace(/ept\.json$/, ''), year: yearOf(`${name}/`) ?? 0, rings: g.type === 'Polygon' ? [g.coordinates] : g.coordinates }));
});
const inRing = (ring: Ring, lon: number, lat: number) => {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if ((b > lat) !== (d > lat) && lon < (c - a) * (lat - b) / (d - b) + a) is = !is; }
  return is;
};

export interface Flown { scan: readonly string[]; year?: number; /** Its outline goes round all of the box. */ whole: boolean }
/** The scans to hold a box against, the best first: the newer ones that have some of it by their outlines (rough: nine places are asked), then the city's own. Those of one are read together. */
export async function scansOf(box: Bounds, city?: CityId): Promise<Flown[]> {
  const at = [0, 0.5, 1].flatMap((u) => [0, 0.5, 1].map((v) => [box.west + u * (box.east - box.west), box.south + v * (box.north - box.south)] as const));
  const own = city && CITY_SCANS[city]?.scan, since = own ? yearOf(own[0])! : 0;
  const has = (await usgsOutlines()).filter((o) => o.year > since).map((o) => ({ ...o, in: at.filter(([lon, lat]) => o.rings.some(([outer, ...holes]) => inRing(outer, lon, lat) && !holes.some((h) => inRing(h, lon, lat)))).length }));
  return [...has.filter((o) => o.in).sort((a, b) => b.year - a.year).map((o) => ({ scan: [o.url], year: o.year, whole: o.in === at.length })), ...own ? [{ scan: own, year: since, whole: true }] : []];
}
