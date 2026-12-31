// What buildings' walls look like where a city's records, or only its height and size, tell: colours
// and kinds of wall, shared by every city's reader (bostonModels.ts, washingtonModels.ts).
import type { CityBuilding } from './simCore.ts';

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

/** Walls that nothing records: houses are brick; what is larger is stone, concrete or brick, and some of the tall are glass. */
export function bySize(tall: number, area: number, lot: number): Look {
  const pick = (of: Colours) => of[lot % of.length];
  if (tall < 4) return { facade: 'plain', wall: pick(PALE) };
  if (tall < 16 && area < 900) return { facade: 'brick', wall: pick(lot % 3 ? BRICK : HOUSES) };
  if (tall < 14 && area > 2500) return { facade: 'hall', wall: pick(CONCRETE) };
  if (tall > 24) return lot % 4 ? { facade: 'office', wall: pick(lot % 2 ? PALE : CONCRETE) } : { facade: 'glass', wall: pick(GLASS) };
  return lot % 2 ? { facade: 'brick', wall: pick(BRICK) } : { facade: 'office', wall: pick(PALE) };
}

/** The first of San Francisco's towers of glass, and the last year that its houses were mostly of painted wood. */
const SF_GLASS_FROM = 1955, SF_WOOD_TO = 1915;
/** San Francisco's: painted wood and stucco in pale colours; downtown stone, concrete and glass, and some brick south of it. year: undefined where the city has none. */
export function sanFranciscoWalls(tall: number, area: number, lot: number, year?: number): Look {
  const pick = (of: Colours) => of[lot % of.length];
  if (tall < 4) return { facade: 'plain', wall: pick(PALE) };
  if (tall < 16 && area < 900) return (year ? year > SF_WOOD_TO : lot % 3) ? { facade: 'office', wall: pick(PAINTED) } : { facade: 'boards', wall: pick(PAINTED) };
  if (tall < 14 && area > 2500) return { facade: 'hall', wall: pick(CONCRETE) };
  if (tall > 60) return lot % 5 < 2 || (year && year < SF_GLASS_FROM) ? { facade: 'office', wall: pick(lot % 2 ? PALE : CONCRETE) } : { facade: 'glass', wall: pick(GLASS) };
  return lot % 6 ? { facade: 'office', wall: pick(lot % 2 ? PALE : PAINTED) } : { facade: 'brick', wall: pick(BRICK) };
}

const PAINTED: Colours = [[236, 232, 222], [228, 218, 196], [214, 220, 222], [222, 206, 186], [200, 208, 200], [232, 222, 206], [208, 196, 190], [240, 238, 234], [196, 206, 218], [226, 208, 176]];
const PLASTER: Colours = [[232, 226, 212], [222, 212, 190], [238, 236, 230], [214, 204, 186], [226, 214, 176], [206, 196, 182], [220, 196, 170], [200, 204, 200]];
/** Switzerland's: plaster in pale colours; barns of wood; large halls of metal; and glass where offices are tall. kind: as its model names it. */
export function swissWalls(kind: string | undefined, tall: number, area: number, lot: number): Look {
  const pick = (of: Colours) => of[lot % of.length];
  if (kind === 'Treibhaus') return { facade: 'glass', wall: pick(GLASS) };
  if (kind?.startsWith('Sakral') || kind === 'Lagertank' || kind === 'Hochkamin' || tall < 4) return { facade: 'plain', wall: pick(PALE) };
  if (area > 2500 && tall < 16) return { facade: 'hall', wall: pick(METAL) };
  // Glass is for what is called a tower or is as large as a new block: a tall old house is of plaster too.
  if (kind === 'Hochhaus' || area > 2500) return lot % 2 ? { facade: 'glass', wall: pick(GLASS) } : { facade: 'office', wall: pick(PALE) };
  return { facade: 'office', wall: pick(PLASTER) };
}
