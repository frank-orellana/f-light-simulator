// Washington's 3D model of its buildings, roofs and all, as of 2013 (DC Office of Planning and
// CyberCity 3D, CC BY 4.0), for cityTiles.ts. Nothing records their walls: those go by size.
import { geoToLocal, tileBounds, type TileKey } from './simCore.ts';
import { type CityPart } from './cityTiles.ts';
import { BRICK, CONCRETE, GLASS, HOUSES, PALE, type Look } from './cityWalls.ts';
import { outward, parseMultipatch } from './multipatch.ts';
import { cached } from './tiles.ts';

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
  const ids = (objectIds ?? []).sort((p, q) => p - q);
  for (let i = 0; i < ids.length; i += BATCH) {
    const { features } = await ask<{ features: { attributes: { GIS_ID: string }; geometry?: { binaryPatches?: string } }[] }>(`${i / BATCH}`, {
      objectIds: ids.slice(i, i + BATCH).join(), outFields: 'GIS_ID', returnZ: 'true', outSR: '4326',
    });
    for (const { attributes: { GIS_ID }, geometry } of features) {
      if (!geometry?.binaryPatches) continue;
      const lot = +GIS_ID.replace(/\D*3D_/, '');
      const read = parseMultipatch(geometry.binaryPatches, (x, y, z) => [x, z, y]);
      const [w, e, s, n, low] = read.points.reduce(([p, q, r, t, u], [x, z, y]) => [Math.min(p, x), Math.max(q, x), Math.min(r, y), Math.max(t, y), Math.min(u, z)], [Infinity, -Infinity, Infinity, -Infinity, Infinity]);
      const centre = { lat: (s + n) / 2, lon: (w + e) / 2, elevation: 0 };
      const points = read.points.map(([lon, up, lat]): [number, number, number] => { const [x, z] = geoToLocal(centre, lat, lon); return [x, up - low, z]; });
      yield { solid: outward({ points, triangles: read.triangles }), centre, lot, look: (tall, area) => look(tall, area, lot) };
    }
  }
}

/** The Mall's own: pale stone, and no windows drawn over their columns. */
const MARBLE = [236, 232, 222] as const;
/** By the model's numbers: the Washington Monument, Lincoln, Jefferson, the Capitol, the White House. */
const MONUMENTS = new Set([79483, 79494, 85122, 78694, 78583, 73024, 73025]);

/** Houses are brick; what is larger is stone or concrete, as most of the city's is; no towers: the law keeps them low. */
export function look(tall: number, area: number, lot: number): Look {
  if (MONUMENTS.has(lot)) return { facade: 'plain', wall: MARBLE };
  const pick = (of: readonly (readonly [number, number, number])[]) => of[lot % of.length];
  if (tall < 4) return { facade: 'plain', wall: pick(PALE) };
  if (tall < 16 && area < 900) return { facade: 'brick', wall: pick(lot % 3 ? BRICK : HOUSES) };
  if (tall < 14 && area > 2500) return { facade: 'hall', wall: pick(CONCRETE) };
  if (tall > 24) return lot % 4 ? { facade: 'office', wall: pick(lot % 2 ? PALE : CONCRETE) } : { facade: 'glass', wall: pick(GLASS) };
  return lot % 2 ? { facade: 'brick', wall: pick(BRICK) } : { facade: 'office', wall: pick(PALE) };
}
