// Washington's 3D model of its buildings, roofs and all, as of 2013 (DC Office of Planning and
// CyberCity 3D, CC BY 4.0), for cityTiles.ts, their walls from the city's assessor (washingtonRecords.ts).
import { geoToLocal, tileBounds, type TileKey } from './simCore.ts';
import { type CityPart } from './cityTiles.ts';
import { outward, parseMultipatch } from './multipatch.ts';
import { cached } from './tiles.ts';
import { LEFT_OUT, landmark, landmarkOf } from './washingtonLandmarks.ts';
import { washingtonRecords, washingtonWalls } from './washingtonRecords.ts';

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
  for (const { name, place: { lat, lon } } of LEFT_OUT) if (lat >= b.south && lat < b.north && lon >= b.west && lon < b.east) yield* landmark(name);
  const recordAt = await washingtonRecords(tile);
  const ids = (objectIds ?? []).sort((p, q) => p - q);
  for (let i = 0; i < ids.length; i += BATCH) {
    const { features } = await ask<{ features: { attributes: { GIS_ID: string }; geometry?: { binaryPatches?: string } }[] }>(`${i / BATCH}`, {
      objectIds: ids.slice(i, i + BATCH).join(), outFields: 'GIS_ID', returnZ: 'true', outSR: '4326',
    });
    for (const { attributes: { GIS_ID }, geometry } of features) {
      const lot = +GIS_ID.replace(/\D*3D_/, '');
      const own = landmarkOf(lot);
      if (own) yield* own;
      if (own || !geometry?.binaryPatches) continue;
      const read = parseMultipatch(geometry.binaryPatches, (x, y, z) => [x, z, y]);
      const [w, e, s, n, low] = read.points.reduce(([p, q, r, t, u], [x, z, y]) => [Math.min(p, x), Math.max(q, x), Math.min(r, y), Math.max(t, y), Math.min(u, z)], [Infinity, -Infinity, Infinity, -Infinity, Infinity]);
      const centre = { lat: (s + n) / 2, lon: (w + e) / 2, elevation: 0 };
      const points = read.points.map(([lon, up, lat]): [number, number, number] => { const [x, z] = geoToLocal(centre, lat, lon); return [x, up - low, z]; });
      // The middle of one round a court or over an alley is on nobody's land: its largest faces are.
      const faces = read.triangles.map((t) => t.map((i) => read.points[i])).map(([a, b, c]) => ({ at: [(a[2] + b[2] + c[2]) / 3, (a[0] + b[0] + c[0]) / 3] as const, area: Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) }));
      const record = recordAt([[centre.lat, centre.lon], ...faces.sort((p, q) => q.area - p.area).slice(0, 5).map(({ at }) => at)]);
      yield { solid: outward({ points, triangles: read.triangles }), centre, zero: low, lot, look: (tall, area) => washingtonWalls(record, tall, area, lot) };
    }
  }
}
