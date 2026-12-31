// What each city of core cityModels.ts is made from.
import { bostonBridges, bostonParts } from './bostonModels.ts';
import type { CityReader } from './cityTiles.ts';
import { goldenGate } from './goldenGate.ts';
import { hooverDam } from './hooverDam.ts';
import type { CityId } from './simCore.ts';
import { sanFrancisco } from './scanCities.ts';
import { swissParts } from './swissModels.ts';
import { washingtonParts } from './washingtonModels.ts';

export const CITY_SOURCES: Readonly<Record<CityId, {
  read: CityReader;
  /** Only its bridges, where its model has any. */
  bridges?: CityReader;
  /** The data source (defaultSources.ts), and the aerial photos of the roofs' colours, the best first. */
  source: string;
  photos: readonly string[];
}>> = {
  boston: { read: bostonParts, bridges: bostonBridges, source: 'us-ma-boston-3d-models', photos: ['us-ma-massgis-ortho-2025'] },
  washington: { read: washingtonParts, source: 'us-dc-3d-models-2013', photos: ['us-dc-ortho-2025', 'us-naip'] },
  zurich: { read: swissParts, source: 'ch-swissbuildings3d', photos: ['ch-swissimage'] },
  sanfrancisco: { read: async function* (tile) { yield* goldenGate(tile); yield* sanFrancisco(tile); }, source: 'us-3dep-lidar-ept', photos: ['us-naip'] },
  hooverdam: { read: hooverDam, source: 'us-3dep-dem-1m', photos: ['us-naip'] },
};
