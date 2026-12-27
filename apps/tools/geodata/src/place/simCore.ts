// The simulator's own code that a built place must agree with, from packages/core in this repo
// (apps/tools/geodata is three levels below the root): its local frame (geoToLocal), seeded randomness, the terrain file
// format (FLTR), the mesh the physics flies over (rtin), and the world tile grid. Imported, not
// copied, so a place baked here reads back in the game exactly as it was meant.
export {
  applyPoiFlatten, geoToLocal, localToGeo, PERIMETER, random, waterAt, type GeoPoint, type Poi, type WaterGrid,
} from '../../../../../packages/core/src/map.ts';
export { flattenToMesh } from '../../../../../packages/core/src/rtin.ts';
export { decodeTerrain, encodeTerrain, type TerrainChunk } from '../../../../../packages/core/src/terrain.ts';
export {
  MAX_TERRAIN_ZOOM, ancestorTile, tileOf, polygonMeetsRect, MAX_DETAIL_ZOOM, TILE_K, tileBounds, tileName, tileRect, tilesAround, WORLD_PHOTO_VERSION, WORLD_TILES,
  type DetailPolygon, type DetailTile, type DetailZone, type TileKey,
} from '../../../../../packages/core/src/worldTiles.ts';
export {
  clearingCover, decodeWorldTrees, encodeWorldTrees, isOwnWorldTrees, isWorldTrees, treeBlocker, treesClearOf, WORLD_TREE_ZOOM, worldTreeTilesAround, type TreeClearings, type WorldTree,
} from '../../../../../packages/core/src/worldTrees.ts';
export {
  encodeWorldBuildings, isWorldBuildings, WORLD_BUILDING_ZOOM, worldBuildingTilesAround, type WorldBuilding,
} from '../../../../../packages/core/src/worldBuildings.ts';
export {
  cityOf, COVER, covered, decodeCityTile, emptyCover, encodeCityTile, isCityTile, setCover, type CityBuilding, type CityFace, type CityId, type CityTile, type Facade,
} from '../../../../../packages/core/src/cityModels.ts';
export {
  decodeWorldAeroways, defaultTaxiwayWidth, encodeWorldAeroways, isWorldAeroways, WORLD_AEROWAY_ZOOM, worldAerowayTilesAround,
  type AerowaySurface, type WorldAeroways, type WorldApron, type WorldGate, type WorldHelipad, type WorldTaxiway,
} from '../../../../../packages/core/src/worldAeroways.ts';
export { encodeWorldPiers, isWorldPiers, WORLD_PIER_ZOOM, type PierKind, type WorldPier } from '../../../../../packages/core/src/worldPiers.ts';
export { encodeWorldWater, isWorldWater, WATER_SIDE, WORLD_WATER_ZOOM } from '../../../../../packages/core/src/worldWater.ts';
export {
  decodeTrees, encodeTreeFile, TREE_FILE_FORMAT, TREE_SPECIES, type TreeRecord,
} from '../../../../../packages/core/src/treeFile.ts';
export {
  clipLine, encodeStreets, isStreetFile, STREET_FILE_FORMAT, STREET_KINDS, type Street, type StreetKind,
} from '../../../../../packages/core/src/streetFile.ts';
export { encodeStreetTile, streetTileOrigin, WORLD_STREET_ZOOM } from '../../../../../packages/core/src/worldStreets.ts';
export { buildingCover, type BuildingKind, type BuildingRow } from '../../../../../packages/core/src/buildings.ts';
export { PLACE_TIERS, placeDetailAreas, TIER_MAX_ZOOM } from '../../../../../packages/core/src/place.ts';
export { RC_SPOT_KINDS, SPOT_KINDS, type SpotKind } from '../../../../../packages/core/src/aircraft.ts';
