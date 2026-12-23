// Water in the US from the USGS National Hydrography Dataset (NHD): public domain, surveyed
// outlines from hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer, layers 9 (NHDArea)
// and 12 (NHDWaterbody), leaving out marshes (FType 466). Cached per place in the build cache;
// callers fall back to ESA WorldCover / land-cover water if the service returns 502 or fails.
import { geoToLocal, localToGeo, type GeoPoint } from './simCore.ts';
import { cached } from './tiles.ts';

export const USGS_NHD_SOURCE_ID = 'us-usgs-nhd';
export const USGS_NHD_MAP_SERVER = 'https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer';
/** Layer 9 = NHDArea (wide rivers, estuaries, bays); Layer 12 = NHDWaterbody (lakes, ponds, reservoirs). */
export const USGS_NHD_LAYERS = [9, 12] as const;
/** SwampMarsh FType: excluded so tidal/inland marshes stay land rather than open water. */
export const USGS_NHD_MARSH_FTYPE = 466;
const PAGE_SIZE = 1000;

export interface NhdFeature {
  attributes?: { FTYPE?: number; ftype?: number };
  geometry?: { rings?: [number, number][][] };
}

export interface NhdResponse {
  features?: NhdFeature[];
  exceededTransferLimit?: boolean;
  error?: unknown;
}

export interface NhdBbox { south: number; west: number; north: number; east: number }

export function nhdQueryUrl(layer: number, bbox: NhdBbox, offset = 0, pageSize = PAGE_SIZE): string {
  const params = new URLSearchParams({
    where: `FTYPE <> ${USGS_NHD_MARSH_FTYPE}`,
    geometry: `${bbox.west},${bbox.south},${bbox.east},${bbox.north}`,
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'FTYPE',
    returnGeometry: 'true',
    resultRecordCount: String(pageSize),
    resultOffset: String(offset),
    f: 'json',
  });
  return `${USGS_NHD_MAP_SERVER}/${layer}/query?${params.toString()}`;
}

function isMarsh(feature: NhdFeature): boolean {
  const ftype = feature.attributes?.FTYPE ?? feature.attributes?.ftype;
  return ftype === USGS_NHD_MARSH_FTYPE;
}

/**
 * Rasterizes ArcGIS polygon features (lon/lat rings) onto an n×n grid covering [-reach, +reach]
 * at `cell` m resolution using even-odd scanline fill (correctly handling islands/holes).
 * Marshes (FType 466) are ignored.
 */
export function rasterizeNhdFeatures(
  features: readonly NhdFeature[],
  origin: GeoPoint,
  reach: number,
  cell: number,
  target?: Uint8Array,
): { wet: Uint8Array; polygons: number } {
  const n = Math.round((2 * reach) / cell);
  const wet = target ?? new Uint8Array(n * n);
  let polygons = 0;

  for (const feature of features) {
    if (isMarsh(feature)) continue;
    const rawRings = feature.geometry?.rings;
    if (!rawRings?.length) continue;

    // Convert rings to local metres [x, z] and track the polygon's vertical span.
    const rings: [number, number][][] = [];
    let minZ = Infinity, maxZ = -Infinity;
    for (const ring of rawRings) {
      if (ring.length < 3) continue;
      const pts: [number, number][] = [];
      for (const [lon, lat] of ring) {
        const [x, z] = geoToLocal(origin, lat, lon);
        pts.push([x, z]);
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      rings.push(pts);
    }
    if (!rings.length || maxZ < -reach || minZ > reach) continue;
    polygons++;

    const j0 = Math.max(0, Math.floor((minZ + reach) / cell - 0.5));
    const j1 = Math.min(n - 1, Math.ceil((maxZ + reach) / cell - 0.5));
    const xs: number[] = [];

    for (let j = j0; j <= j1; j++) {
      const z = -reach + (j + 0.5) * cell;
      xs.length = 0;
      for (const ring of rings) {
        for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
          const [x0, z0] = ring[b];
          const [x1, z1] = ring[a];
          if ((z0 > z) !== (z1 > z)) {
            xs.push(x0 + ((z - z0) * (x1 - x0)) / (z1 - z0));
          }
        }
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] + reach) / cell - 0.5));
        const i1 = Math.min(n - 1, Math.floor((xs[k + 1] + reach) / cell - 0.5));
        const rowOffset = j * n;
        for (let i = i0; i <= i1; i++) wet[rowOffset + i] = 1;
      }
    }
  }

  return { wet, polygons };
}

export type NhdPageFetcher = (cacheKey: string, url: string) => Promise<NhdResponse>;

const defaultFetcher: NhdPageFetcher = async (cacheKey, url) => {
  const buf = await cached(cacheKey, url);
  const parsed = JSON.parse(buf.toString('utf8')) as NhdResponse;
  if (parsed.error) throw new Error(`USGS NHD error: ${JSON.stringify(parsed.error)}`);
  return parsed;
};

/**
 * Fetches layers 9 and 12 from USGS NHD for [-reach, +reach] around `origin` and rasterizes
 * them onto the 5 m water grid. Throws on network/service errors (such as 502) so the caller
 * can fall back to ESA WorldCover or regional land cover.
 */
export async function fetchNhdWater(
  slug: string,
  origin: GeoPoint,
  reach: number,
  cell: number,
  fetchPage: NhdPageFetcher = defaultFetcher,
): Promise<{ wet: Uint8Array; polygons: number }> {
  const [south, west] = localToGeo(origin, -reach, -reach);
  const [north, east] = localToGeo(origin, reach, reach);
  const bbox: NhdBbox = { south, west, north, east };
  const all: NhdFeature[] = [];

  for (const layer of USGS_NHD_LAYERS) {
    let offset = 0;
    for (let page = 0; page < 50; page++) {
      const url = nhdQueryUrl(layer, bbox, offset, PAGE_SIZE);
      const data = await fetchPage(`${slug}/nhd-l${layer}-${offset}.json`, url);
      const batch = data.features ?? [];
      all.push(...batch);
      if (!data.exceededTransferLimit || batch.length === 0) break;
      offset += batch.length;
    }
  }

  return rasterizeNhdFeatures(all, origin, reach, cell);
}
