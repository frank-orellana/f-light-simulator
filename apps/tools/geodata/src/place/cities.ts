// What each city of core cityModels.ts is made from.
import { withAlcatraz } from './alcatraz.ts';
import { withTollPlaza } from './tollPlaza.ts';
import { BRIDGE, bostonBridges, bostonParts } from './bostonModels.ts';
import { lackingDecksOf } from './cityDecks.ts';
import type { CityReader } from './cityTiles.ts';
import type { Look } from './cityWalls.ts';
import { hooverDam } from './hooverDam.ts';
import { libraryBridges } from './libraryBridges.ts';
import type { CityId } from './simCore.ts';
import { sanFrancisco } from './scanCities.ts';
import { withLandmarks } from './outsideLandmarks.ts';
import { atSeaHeights } from './seaHeights.ts';
import { swissParts } from './swissModels.ts';
import { washingtonParts } from './washingtonModels.ts';

/** With the library's bridges, before what the city's own source has. */
const withBridges = (city: CityId, read: CityReader): CityReader => async function* (tile) { yield* libraryBridges(city, tile); yield* read(tile); };
/** The library's alone: the others of these cities are the scans' (scanned.ts). */
const onlyLibrary = (city: CityId): CityReader => async function* (tile) { yield* libraryBridges(city, tile); };

/** With the decks that a laser scan marks and `bridges`, all those of its other sources, lack. */
const withDecks = (city: CityId, bridges: CityReader, read: CityReader, look?: Look): CityReader => { const lacking = lackingDecksOf(city, bridges, look); return async function* (tile) { yield* lacking(tile); yield* read(tile); }; };
const BRIDGES = { boston: withBridges('boston', bostonBridges), washington: onlyLibrary('washington'), sanfrancisco: onlyLibrary('sanfrancisco') };

export const CITY_SOURCES: Readonly<Record<CityId, {
  read: CityReader;
  /** Its own source alone: without the library's bridges and the landmarks from outside. */
  own: CityReader;
  /** Only its bridges, where it has any: the aerial photo leaves them out (cleanPhoto.ts). */
  bridges?: CityReader;
  /** The data source (defaultSources.ts), and the aerial photos of the roofs' colours, the best first. */
  source: string;
  photos: readonly string[];
}>> = {
  boston: { read: withDecks('boston', BRIDGES.boston, withBridges('boston', withLandmarks('boston', atSeaHeights(bostonParts))), { facade: 'plain', wall: BRIDGE }), own: bostonParts, bridges: BRIDGES.boston, source: 'us-ma-boston-3d-models', photos: ['us-ma-massgis-ortho-2025'] },
  washington: { read: withDecks('washington', BRIDGES.washington, withBridges('washington', withLandmarks('washington', atSeaHeights(washingtonParts)))), own: washingtonParts, bridges: BRIDGES.washington, source: 'us-dc-3d-models-2013', photos: ['us-dc-ortho-2025', 'us-naip'] },
  zurich: { read: swissParts, own: swissParts, source: 'ch-swissbuildings3d', photos: ['ch-swissimage'] },
  sanfrancisco: { read: withDecks('sanfrancisco', BRIDGES.sanfrancisco, withBridges('sanfrancisco', withTollPlaza(withAlcatraz(sanFrancisco))), { facade: 'concrete', wall: [172, 170, 164], roof: [124, 123, 120] }), own: sanFrancisco, bridges: BRIDGES.sanfrancisco, source: 'us-3dep-lidar-ept', photos: ['us-naip'] },
  hooverdam: { read: withBridges('hooverdam', hooverDam), own: hooverDam, bridges: onlyLibrary('hooverdam'), source: 'us-3dep-dem-1m', photos: ['us-naip'] },
};
