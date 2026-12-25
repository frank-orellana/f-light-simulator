// The world's water tiles (core worldWater.ts), from OpenStreetMap by way of OpenFreeMap's own tiles
// of the same grid: one download each. At this zoom a shore is a few metres off at most (0.7% of the
// wet cells over Zurich and Boston differ from what sixteen z14 tiles give).
import { decodeMvtGeometryRings, fetchCachedOpenFreeMapPbf } from './openFreeMapBuildings.ts';
import { encodeWorldWater, WATER_SIDE, type TileKey } from './simCore.ts';
import { decodeLayers } from './treeClearings.ts';

/** Fills a tile's shape (rings with y down from the north, extent units a side; holes too) into wet, rows from the south. */
export function fillWater(wet: Uint8Array, side: number, rings: readonly (readonly (readonly [number, number])[])[], extent: number) {
  const scale = side / extent, crossings: number[] = [];
  for (let j = 0; j < side; j++) {
    const y = (j + 0.5) / scale, row = (side - 1 - j) * side;
    crossings.length = 0;
    for (const ring of rings) for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
      const [x0, y0] = ring[b], [x1, y1] = ring[a];
      if ((y0 > y) !== (y1 > y)) crossings.push((x0 + (y - y0) * (x1 - x0) / (y1 - y0)) * scale);
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      wet.fill(1, row + Math.min(side, Math.max(0, Math.ceil(crossings[k] - 0.5))), row + Math.max(0, Math.min(side, Math.ceil(crossings[k + 1] - 0.5))));
    }
  }
}

/** A tile's water; none where the map has no tile. */
export async function bakeWaterTile(tile: TileKey): Promise<Uint8Array | undefined> {
  const pbf = await fetchCachedOpenFreeMapPbf(tile);
  if (!pbf) return undefined;
  const wet = new Uint8Array(WATER_SIDE ** 2), layer = decodeLayers(pbf, ['water']).get('water');
  for (const f of layer?.features ?? []) {
    // Not what runs under the ground, is dry part of the year, or is a pool in a garden.
    if (f.type !== 3 || f.tags.get('brunnel') === 'tunnel' || f.tags.get('intermittent') === 1 || f.tags.get('class') === 'swimming_pool') continue;
    fillWater(wet, WATER_SIDE, decodeMvtGeometryRings(f.geom), layer!.extent);
  }
  return encodeWorldWater(wet);
}
