// The streets of the whole world, on the shared Web Mercator z14 grid (places/tiles/streets/14/x/y.bin):
// what map.streets is near a place, for everywhere else. Baked on demand by geodata from the same
// OpenStreetMap tiles. Each is a street file (streetFile.ts) counted from the middle of its tile and cut
// at the tile's edges, so neighbours meet there and nothing is in two of them.
import type { GeoPoint } from './map.ts';
import { clipLine, decodeStreets, encodeStreets, type Street } from './streetFile.ts';
import { tileBounds, tileRect, type TileKey } from './worldTiles.ts';

export const WORLD_STREET_ZOOM = 14;

export interface StreetBox { x0: number; z0: number; x1: number; z1: number }
/** Shorter pieces are what rounding leaves along an edge, m. */
const SLIVER = 0.2;

/** The frame a tile's file is written in: metres from the middle of the tile. */
export function streetTileOrigin(tile: TileKey): GeoPoint {
  const { west, east, south, north } = tileBounds(tile);
  return { lat: (south + north) / 2, lon: (west + east) / 2, elevation: 0 };
}

/** The file of a tile whose streets are in the frame of streetTileOrigin. */
export const encodeStreetTile = (streets: readonly Street[]) => encodeStreets({ x: 0, z: 0 }, streets);

/** The box round a map's own streets: whatever a tile has inside it, the map has already. */
export function streetBox(streets: readonly Street[]): StreetBox | undefined {
  if (!streets.length) return undefined;
  const box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const { points } of streets) {
    for (const [x, z] of points) {
      if (x < box.x0) box.x0 = x;
      if (x > box.x1) box.x1 = x;
      if (z < box.z0) box.z0 = z;
      if (z > box.z1) box.z1 = z;
    }
  }
  return box;
}

const length = (line: readonly (readonly [number, number])[]) =>
  line.reduce((n, [x, z], i) => (i ? n + Math.hypot(x - line[i - 1][0], z - line[i - 1][1]) : 0), 0);

/** The parts of a line outside a box: left and right of it, then below and above. */
function clipOutside(line: [number, number][], { x0, z0, x1, z1 }: StreetBox): [number, number][][] {
  const all = { x0: -Infinity, z0: -Infinity, x1: Infinity, z1: Infinity };
  return [{ ...all, x1: x0 }, { ...all, x0: x1 }, { x0, x1, z0: -Infinity, z1: z0 }, { x0, x1, z0: z1, z1: Infinity }]
    .flatMap((part) => clipLine(line, part)).filter((part) => length(part) > SLIVER);
}

/** A tile's streets in the frame of a map's origin, without those inside `have` (streetBox). Throws as decodeStreets does. */
export function decodeStreetTile(file: ArrayBuffer | ArrayBufferView, tile: TileKey, origin: GeoPoint, have?: StreetBox): Street[] {
  const from = tileRect(streetTileOrigin(tile), tile), to = tileRect(origin, tile);
  // A map's metres east are those of its own latitude: a little off the tile's.
  const w = (to.x1 - to.x0) / (from.x1 - from.x0), h = (to.z1 - to.z0) / (from.z1 - from.z0);
  const apart = !have || have.x0 >= to.x1 || have.x1 <= to.x0 || have.z0 >= to.z1 || have.z1 <= to.z0;
  return decodeStreets(file).flatMap((street) => {
    const points = street.points.map(([x, z]): [number, number] => [to.x0 + (x - from.x0) * w, to.z0 + (z - from.z0) * h]);
    return apart ? [{ ...street, points }] : clipOutside(points, have).map((part) => ({ ...street, points: part }));
  });
}
