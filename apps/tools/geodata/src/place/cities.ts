// What each city of core cityModels.ts is made from.
import { bostonParts } from './bostonModels.ts';
import type { CityReader } from './cityTiles.ts';
import type { CityId } from './simCore.ts';
import { washingtonParts } from './washingtonModels.ts';

export const CITY_SOURCES: Readonly<Record<CityId, {
  read: CityReader;
  /** The data source (defaultSources.ts), and the aerial photo of the roofs' colours. */
  source: string;
  photo: string;
}>> = {
  boston: { read: bostonParts, source: 'us-ma-boston-3d-models', photo: 'us-ma-massgis-ortho-2025' },
  washington: { read: washingtonParts, source: 'us-dc-3d-models-2013', photo: 'us-dc-ortho-2025' },
};
