// What buildings' walls look like where a city's records, or only its height and size, tell: colours
// and kinds of wall, shared by every city's reader (bostonModels.ts, washingtonModels.ts).
import type { CityBuilding, Facade } from './simCore.ts';

export type Look = Pick<CityBuilding, 'facade' | 'wall'> & { roof?: CityBuilding['roof'] };
export type Colours = readonly (readonly [number, number, number])[];
export const BRICK: Colours = [[152, 88, 70], [166, 104, 84], [138, 90, 76], [178, 122, 98], [160, 110, 92], [146, 100, 86], [190, 146, 120]];
/** Brownstone and limestone stand among a street's bricks; the houses' records tell none of the three apart. */
export const HOUSES: Colours = [...BRICK, ...BRICK, [132, 104, 88], [150, 122, 104], [188, 174, 152]];
export const PALE: Colours = [[196, 188, 172], [180, 172, 158], [205, 200, 188]];
export const CONCRETE: Colours = [[178, 174, 166], [164, 160, 152], [190, 186, 178]];
export const GLASS: Colours = [[140, 153, 166], [120, 135, 148], [156, 164, 170]];
export const WOOD: Colours = [[232, 232, 226], [190, 193, 190], [216, 204, 174], [172, 190, 206], [224, 210, 160], [196, 180, 164], [150, 160, 150]];
export const METAL: Colours = [[186, 190, 194], [204, 200, 190], [170, 180, 188]];
