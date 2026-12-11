// The simulator's own code that a built place must agree with, from the sibling checkout
// (../f-light-simulator): its local frame (geoToLocal), seeded randomness, the terrain file
// format (FLTR), the mesh the physics flies over (rtin), and the world tile grid. Imported, not
// copied, so a place baked here reads back in the game exactly as it was meant.
export {
  geoToLocal, localToGeo, random, type GeoPoint, type Poi,
} from '../../../f-light-simulator/packages/core/src/map.ts';
export { flattenToMesh } from '../../../f-light-simulator/packages/core/src/rtin.ts';
export { decodeTerrain, encodeTerrain, type TerrainChunk } from '../../../f-light-simulator/packages/core/src/terrain.ts';
export {
  TILE_K, tileBounds, tileName, tileRect, tilesAround, WORLD_TILES, type TileKey,
} from '../../../f-light-simulator/packages/core/src/worldTiles.ts';
export type { BuildingRow } from '../../../f-light-simulator/packages/core/src/buildings.ts';
