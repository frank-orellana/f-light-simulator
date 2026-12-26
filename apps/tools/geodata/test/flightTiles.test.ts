import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cityOf, cityZones } from '../../../../packages/core/src/cityModels.ts';
import { placeDetailAreas } from '../../../../packages/core/src/place.ts';
import { tileName, tilesAround, WORLD_TILES } from '../../../../packages/core/src/worldTiles.ts';
import { worldTreeTilesAround } from '../../../../packages/core/src/worldTrees.ts';
import { flightTiles } from '../src/place/flightTiles.ts';
import type { PlaceManifest } from '../src/place/manifest.ts';

const PLACES = join(import.meta.dirname, '../../../web/public/places');

test('A release carries every tile the game draws, wherever on the map one flies, and few more', () => {
  for (const slug of ['ktvl', 'mslp', 'kbos']) {
    const m = JSON.parse(readFileSync(join(PLACES, slug, 'place.json'), 'utf8')) as PlaceManifest;
    const origin = { lat: m.origin.lat, lon: m.origin.lon, elevation: m.origin.elevation_m }, half = m.worldReach_m;
    const has = new Set(flightTiles(m).map((t) => t.name)), drawn = new Set<string>();
    const { detailZones, detailPolygons, detailTiles } = placeDetailAreas(m);
    const areas = { zones: [...detailZones ?? [], ...cityZones(origin, half)], polygons: detailPolygons, tiles: detailTiles };
    const ultra = { ...WORLD_TILES, split: WORLD_TILES.split * 1.6 };
    for (let x = -half; x <= half; x += half / 16) for (let z = -half; z <= half; z += half / 16) {
      for (const tile of tilesAround(origin, x, z, 0, ultra, areas)) {
        drawn.add(`imagery/${tileName(tile)}.jpg`);
        if (tile.z <= 15) drawn.add(`terrain/${tileName(tile)}.bin`);
      }
      for (const [kind, reach] of [['buildings', 3500], ['aeroways', 3500], ['trees', 5000], ['streets', 1500], ['piers', 3500]] as const) {
        for (const tile of worldTreeTilesAround(origin, x, z, reach, 14)) drawn.add(`${kind}/${tileName(tile)}.bin`);
      }
      for (const tile of worldTreeTilesAround(origin, x, z, 16_000, 12)) drawn.add(`water/${tileName(tile)}.bin`); // worldWater.ts: its far picture
      for (const tile of worldTreeTilesAround(origin, x, z, 9000, 14)) if (cityOf(tile)) for (const kind of ['city', 'buildings']) drawn.add(`${kind}/${tileName(tile)}.bin`);
    }
    assert.deepEqual([...drawn].filter((name) => !has.has(name)), [], slug);
    assert.equal([...has].some((name) => name.startsWith('city/')), slug === 'kbos', `${slug}: a city's own 3D model`);
    assert.ok(has.size < drawn.size * 1.5, `${slug}: ${has.size} for ${drawn.size} drawn`);
  }
});
