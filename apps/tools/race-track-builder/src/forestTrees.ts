// What the tools know of the models in the category "Forest trees" (docs/TREES.md, "In the model library").
import type { Model } from '@f-light/core/model/model';
import type { TreeKind } from '@f-light/core/trees';

/** The kind of the game's forests a tree model was made from, as the code names it. */
const GAME_KINDS: Readonly<Record<string, TreeKind>> = {
  mapleTree: 'round', birchTree: 'tall', spreadingOak: 'spread', cedarTree: 'spruce', forestBush: 'bush',
};

/** A model's name, with the kind it is in the game's forests: 'Maple tree (round)'. */
export const withGameKind = (id: string, name: string): string => (Object.hasOwn(GAME_KINDS, id) ? `${name} (${GAME_KINDS[id]})` : name);

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = typeof SEASONS[number];
/** What a season does to leaves: what their colour is multiplied by (linear red, green, blue), or bare: none. */
export type LeafLook = readonly [number, number, number] | 'bare';
type Turns = Record<Exclude<Season, 'summer'>, LeafLook>;

// Models have their summer colours, some in the picture and some in the material's colour, so a season multiplies
// what is there. Autumn is about the game's own (oaks russet, maples orange, birches yellow: apps/web, render/vegetation.ts).
const BROADLEAF = {
  oak: { spring: [2.1, 1.6, 1.2], autumn: [2.2, 0.55, 0.7], winter: 'bare' },
  maple: { spring: [2.1, 1.6, 1.1], autumn: [4, 0.75, 0.5], winter: 'bare' },
  birch: { spring: [1.8, 1.55, 1.1], autumn: [2.7, 1.4, 0.8], winter: 'bare' },
} satisfies Record<string, Turns>;
const EVERGREEN: Turns = { spring: [1.35, 1.3, 1], autumn: [1, 0.96, 0.92], winter: [0.95, 0.85, 0.9] };
/** Trees with leaves that are not an oak's; needles by their materials' names need no line here. */
const TURNS: Readonly<Record<string, Turns>> = {
  mapleTree: BROADLEAF.maple, tallMaple: BROADLEAF.maple,
  birchTree: BROADLEAF.birch, birchClump: BROADLEAF.birch,
  lombardyPoplar: BROADLEAF.birch, weepingWillow: BROADLEAF.birch,
  cedarTree: EVERGREEN, whitePine: EVERGREEN, tallWhitePine: EVERGREEN,
};

/** Whether a model looks different by season: a forest tree. */
export const hasSeasons = (model: Pick<Model, 'category'>): boolean => model.category === 'forest';

/** What the season does to one of a model's materials; undefined: nothing. For looking only: no model is saved so. */
export function leafLook({ id, category }: Pick<Model, 'id' | 'category'>, material: string, season: Season): LeafLook | undefined {
  if (season === 'summer' || !hasSeasons({ category })) return undefined;
  if (/^needle/i.test(material)) return EVERGREEN[season];
  return /^lea(f|ves)/i.test(material) ? (Object.hasOwn(TURNS, id) ? TURNS[id] : BROADLEAF.oak)[season] : undefined;
}
