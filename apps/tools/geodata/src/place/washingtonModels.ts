// Washington's 3D model of its buildings, roofs and all, as of 2013 (DC Office of Planning and
// CyberCity 3D, CC BY 4.0), for cityTiles.ts. Nothing records their walls: those go by size (cityWalls.ts).
import { geoToLocal, tileBounds, type TileKey } from './simCore.ts';
import { CAPITOL_LOTS, capitol } from './capitol.ts';
import { type CityPart } from './cityTiles.ts';
import { bySize } from './cityWalls.ts';
import { JEFFERSON_LOT, jeffersonMemorial } from './jeffersonMemorial.ts';
import { LINCOLN_LOT, lincolnMemorial } from './lincolnMemorial.ts';
import { outward, parseMultipatch } from './multipatch.ts';
import { cached } from './tiles.ts';
import { MONUMENT_LOT, washingtonMonument } from './washingtonMonument.ts';
import { WHITE_HOUSE_LOTS, whiteHouse } from './whiteHouse.ts';
import { PLACE as WWII_MEMORIAL, wwiiMemorial } from './wwiiMemorial.ts';

const MODEL = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Facility_and_Structure/MapServer/3/query';
/** Buildings asked for at once. */
const BATCH = 100;

/** The city's buildings that a tile meets (a CityReader). */
export async function* washingtonParts(tile: TileKey): AsyncGenerator<CityPart> {
  const b = tileBounds(tile), ask = async <T>(name: string, query: Record<string, string>) =>
    JSON.parse((await cached(`washington/2013/${tile.x}-${tile.y}-${name}.json`, `${MODEL}?${new URLSearchParams({ f: 'json', ...query })}`)).toString()) as T;
  const { objectIds } = await ask<{ objectIds: number[] | null }>('ids', {
    where: '1=1', geometry: [b.west, b.south, b.east, b.north].join(), geometryType: 'esriGeometryEnvelope', inSR: '4326', returnIdsOnly: 'true',
  });
  // The model leaves it out.
  if (WWII_MEMORIAL.lat >= b.south && WWII_MEMORIAL.lat < b.north && WWII_MEMORIAL.lon >= b.west && WWII_MEMORIAL.lon < b.east) yield* wwiiMemorial();
  const ids = (objectIds ?? []).sort((p, q) => p - q);
  for (let i = 0; i < ids.length; i += BATCH) {
    const { features } = await ask<{ features: { attributes: { GIS_ID: string }; geometry?: { binaryPatches?: string } }[] }>(`${i / BATCH}`, {
      objectIds: ids.slice(i, i + BATCH).join(), outFields: 'GIS_ID', returnZ: 'true', outSR: '4326',
    });
    for (const { attributes: { GIS_ID }, geometry } of features) {
      const lot = +GIS_ID.replace(/\D*3D_/, '');
      const own = BY_HAND.get(lot);
      if (own) yield* own();
      if (own || !geometry?.binaryPatches) continue;
      const read = parseMultipatch(geometry.binaryPatches, (x, y, z) => [x, z, y]);
      const [w, e, s, n, low] = read.points.reduce(([p, q, r, t, u], [x, z, y]) => [Math.min(p, x), Math.max(q, x), Math.min(r, y), Math.max(t, y), Math.min(u, z)], [Infinity, -Infinity, Infinity, -Infinity, Infinity]);
      const centre = { lat: (s + n) / 2, lon: (w + e) / 2, elevation: 0 };
      const points = read.points.map(([lon, up, lat]): [number, number, number] => { const [x, z] = geoToLocal(centre, lat, lon); return [x, up - low, z]; });
      yield { solid: outward({ points, triangles: read.triangles }), centre, lot, look: bySize };
    }
  }
}

/** Made by hand in the model's stead; what it has twice, once. */
const BY_HAND = new Map<number, () => CityPart[]>([[CAPITOL_LOTS[0], capitol], [CAPITOL_LOTS[1], () => []], [LINCOLN_LOT, lincolnMemorial], [JEFFERSON_LOT, jeffersonMemorial], [MONUMENT_LOT, washingtonMonument], [WHITE_HOUSE_LOTS[0], whiteHouse], [WHITE_HOUSE_LOTS[1], () => []]]);
