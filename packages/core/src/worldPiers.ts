// Shared Web Mercator z14 tiles of piers and docks (places/tiles/piers/14/x/y.bin): decks over water, as boxes
// that do not overlap much. Baked on demand by geodata from OpenStreetMap; how high a deck lies is the game's to
// say, from the water that it draws there (pierBoxes).
//
// Format FLPR v1 (little-endian):
//   0..3   ASCII "FLPR"
//   4..5   uint16 version (1)
//   6..7   uint16 count
//   8..    count records of 12 bytes:
//            uint16 u, v     its middle in the tile, [0..65535] -> [0..1], from the west and from the south
//            uint16 width, length  dm
//            uint16 heading  of its length, [0..pi) -> [0..65535]
//            uint16 kind     0 dock, 1 pier
import type { Structure } from './map.ts';
import type { TileRect } from './worldTiles.ts';
import { worldTreeTilesAround } from './worldTrees.ts';

export const WORLD_PIER_ZOOM = 14;
export const WORLD_PIERS_VERSION = 1;
const MAGIC = 0x52504c46; // "FLPR" in little-endian
const HEADER = 8, RECORD = 12, MOST = 65535;

/** A dock floats, or stands low over a lake; a pier stands on piles, high enough for the tide at sea. */
export const PIER_KINDS = ['dock', 'pier'] as const;
export type PierKind = (typeof PIER_KINDS)[number];
/** u, v: its middle in the tile; width and length in m; heading: of its length, from north towards east, rad. */
export interface WorldPier { u: number; v: number; width: number; length: number; heading: number; kind: PierKind }

const share = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * MOST);
const dm = (v: number) => Math.max(1, Math.min(MOST, Math.round(v * 10)));

export function encodeWorldPiers(piers: readonly WorldPier[]): Uint8Array {
  const count = Math.min(piers.length, MOST), out = new Uint8Array(HEADER + count * RECORD), view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint16(4, WORLD_PIERS_VERSION, true);
  view.setUint16(6, count, true);
  for (let i = 0, at = HEADER; i < count; i++, at += RECORD) {
    const p = piers[i], heading = ((p.heading % Math.PI) + Math.PI) % Math.PI;
    [share(p.u), share(p.v), dm(p.width), dm(p.length), share(heading / Math.PI), PIER_KINDS.indexOf(p.kind)].forEach((v, k) => view.setUint16(at + 2 * k, v, true));
  }
  return out;
}

/** Whether a file is in the format of today. */
export const isWorldPiers = (bytes: Uint8Array): boolean => {
  if (bytes.byteLength < HEADER) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0, true) === MAGIC && view.getUint16(4, true) === WORLD_PIERS_VERSION && bytes.byteLength >= HEADER + view.getUint16(6, true) * RECORD;
};

export function decodeWorldPiers(buffer: ArrayBuffer | Uint8Array): WorldPier[] {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (!isWorldPiers(bytes)) throw new Error('not an FLPR file of today');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Array.from({ length: view.getUint16(6, true) }, (_, i) => {
    const [u, v, width, length, heading, kind] = [0, 1, 2, 3, 4, 5].map((k) => view.getUint16(HEADER + i * RECORD + 2 * k, true));
    return { u: u / MOST, v: v / MOST, width: width / 10, length: length / 10, heading: heading / MOST * Math.PI, kind: PIER_KINDS[kind] ?? 'dock' };
  });
}

/** Every tile of piers that meets the square of `reach` m each way round x, z. */
export const worldPierTilesAround = worldTreeTilesAround;

/** How high a deck's top is over the water, m: a pier in the sea stands clear of the tide, and of the ridge that the ground's heights often have where it is (Boston: 2.6 to 3.2). */
const OVER = { dock: 0.5, lake: 1.1, sea: 3.3 };
/** How thick a deck is, m. */
export const PIER_DECK = 0.4;

/**
 * A tile's decks where they stand in a map, to draw and to fly into: one can land on them, and fly under a pier.
 * ground: its height at a place; isSea: whether ground this high is the sea.
 */
export function pierBoxes(piers: readonly WorldPier[], r: TileRect, ground: (x: number, z: number) => number, isSea: (height: number) => boolean): Structure[] {
  return piers.map(({ u, v, width, length, heading, kind }) => {
    const x = r.x0 + u * (r.x1 - r.x0), z = r.z0 + v * (r.z1 - r.z0), sin = Math.sin(heading), cos = Math.cos(heading);
    // The water's height: the lowest under it, as its end may be over land.
    let water = Infinity;
    for (const along of [-0.5, 0, 0.5]) for (const across of [-0.5, 0.5]) {
      water = Math.min(water, ground(x + along * length * sin + across * width * cos, z + along * length * cos - across * width * sin));
    }
    const top = water + (kind === 'dock' ? OVER.dock : isSea(water) ? OVER.sea : OVER.lake);
    return { kind: 'building', x, z, width, length, heading, top, bottom: kind === 'dock' ? water - 0.5 : top - PIER_DECK, ground: water, surface: 'concrete' };
  });
}
