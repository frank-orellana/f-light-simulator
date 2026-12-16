// The taxiways, aprons, helipads and gates around an airport in latitude and longitude, for the
// UI's map: the same world tiles the game streams (tiles/aeroways, OpenFreeMap, ODbL), baked here
// on demand, so what the map shows is what the game draws.
import type { DatabaseSync } from 'node:sqlite';
import { getOrBakeWorldTile } from './onDemandTiles.ts';
import { decodeWorldAeroways, defaultTaxiwayWidth, tileBounds, worldAerowayTilesAround, type GeoPoint } from './simCore.ts';

type LatLon = [number, number];

export interface AirportAeroways {
  taxiways: { ref: string; width: number; points: LatLon[] }[];
  aprons: LatLon[][];
  helipads: { ref: string; radius: number; at: LatLon }[];
  gates: { ref: string; at: LatLon }[];
  /** Tiles that could not be fetched: what is shown is then incomplete. */
  missing: number;
}

export async function airportAeroways(db: DatabaseSync, at: GeoPoint, radius: number, runwayWidth: number, placesDir: string): Promise<AirportAeroways> {
  const out: AirportAeroways = { taxiways: [], aprons: [], helipads: [], gates: [], missing: 0 };
  const tiles = worldAerowayTilesAround(at, 0, 0, radius);
  await Promise.all(tiles.map(async (tile) => {
    const bytes = await getOrBakeWorldTile(db, 'aeroways', tile, placesDir);
    if (!bytes) { out.missing++; return; }
    const { south, west, north, east } = tileBounds(tile);
    const ll = ([u, v]: readonly [number, number]): LatLon => [south + v * (north - south), west + u * (east - west)];
    const data = decodeWorldAeroways(bytes);
    out.taxiways.push(...data.taxiways.map((t) => ({ ref: t.ref, width: t.width || defaultTaxiwayWidth(runwayWidth), points: t.points.map(ll) })));
    out.aprons.push(...data.aprons.map((a) => a.ring.map(ll)));
    out.helipads.push(...data.helipads.map((h) => ({ ref: h.ref, radius: h.radius, at: ll([h.u, h.v]) })));
    out.gates.push(...data.gates.map((g) => ({ ref: g.ref, at: ll([g.u, g.v]) })));
  }));
  return out;
}
