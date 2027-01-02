// The simulator's own code that a built place must agree with, from packages/core in this repo
// (apps/tools/geodata is three levels below the root): its local frame (geoToLocal), seeded randomness, the terrain file
// format (FLTR), the mesh the physics flies over (rtin), and the world tile grid. Imported, not
// copied, so a place baked here reads back in the game exactly as it was meant.
export {
  applyPoiFlatten, geoToLocal, localToGeo, outlineSpans, PERIMETER, random, waterAt, type GeoPoint, type Poi, type WaterGrid,
} from '@f-light/core/map';
export {
  earthDrop, encodeMountains, MOUNTAIN_COLUMNS, MOUNTAIN_EYE, MOUNTAIN_FAR, MOUNTAIN_FORMAT, MOUNTAIN_NEAR, MOUNTAIN_ROWS, mountainDistance, mountainMesh, mountainSectors,
  type FarMountains, type MountainSector,
} from '@f-light/core/farMountains';
export { flattenToMesh, rtinFor, squareTo } from '@f-light/core/rtin';
export { decodeTerrain, encodeTerrain, type TerrainChunk } from '@f-light/core/terrain';
export { tilesAround } from '@f-light/core/tileTree';
export {
  MAX_TERRAIN_ZOOM, ancestorTile, tileOf, polygonMeetsRect, MAX_DETAIL_ZOOM, TILE_K, tileBounds, tileName, tileRect, WORLD_PHOTO_VERSION, WORLD_TILES,
  type TileKey,
} from '@f-light/core/worldTiles';
export {
  clearingCover, decodeWorldTrees, encodeWorldTrees, isOwnWorldTrees, isWorldTrees, treeBlocker, treesClearOf, WORLD_TREE_ZOOM, worldTreeTilesAround, type TreeClearings, type WorldTree,
} from '@f-light/core/worldTrees';
export {
  encodeWorldBuildings, isWorldBuildings, WORLD_BUILDING_ZOOM, worldBuildingTilesAround, type WorldBuilding,
} from '@f-light/core/worldBuildings';
export {
  cityOf, COVER, covered, decodeCityTile, emptyCover, encodeCityTile, isCityTile, isScanned, LANDMARK, setCover, type CityBuilding, type CityFace, type CityId, type CityTile, type Facade,
} from '@f-light/core/cityModels';
export {
  decodeWorldAeroways, defaultTaxiwayWidth, encodeWorldAeroways, isWorldAeroways, WORLD_AEROWAY_ZOOM, worldAerowayTilesAround,
  type WorldAeroways, type WorldApron, type WorldGate, type WorldHelipad, type WorldTaxiway,
} from '@f-light/core/worldAeroways';
export { encodeWorldPiers, isWorldPiers, WORLD_PIER_ZOOM, type PierKind, type WorldPier } from '@f-light/core/worldPiers';
export { encodeWorldWater, isWorldWater, WATER_SIDE, WORLD_WATER_ZOOM } from '@f-light/core/worldWater';
export {
  decodeTrees, encodeTreeFile, TREE_FILE_FORMAT, TREE_SPECIES, type TreeRecord,
} from '@f-light/core/treeFile';
export {
  clipLine, decodeStreets, encodeStreets, isStreetFile, STREET_FILE_FORMAT, STREET_KINDS, type Street, type StreetKind,
} from '@f-light/core/streetFile';
export { encodeStreetTile, streetBox, streetTileOrigin, WORLD_STREET_ZOOM } from '@f-light/core/worldStreets';
export { buildingCover, type BuildingKind, type BuildingLook, type BuildingRow } from '@f-light/core/buildings';
export { paintsFor, ROOF_PAINTS, type RoofPaint } from '@f-light/core/hangars';
export { type RoofShape } from '@f-light/core/roofs';
export { PLACE_TIERS, placeDetailAreas, TIER_MAX_ZOOM } from '@f-light/core/place';
export { RC_SPOT_KINDS, SPOT_KINDS, type SpotKind } from '@f-light/core/aircraft';
export { modelMeshes } from '@f-light/core/model/mesh';
export { type Model, parseModel } from '@f-light/core/model/model';
