// What the tools know of the models in the category "Forest trees" (docs/TREES.md, "In the model library").
import type { TreeKind } from '@f-light/core/trees';

/** The kind of the game's forests a tree model was made from, as the code names it. */
const GAME_KINDS: Readonly<Record<string, TreeKind>> = {
  mapleTree: 'round', birchTree: 'tall', spreadingOak: 'spread', cedarTree: 'spruce', forestBush: 'bush',
};

/** A model's name, with the kind it is in the game's forests: 'Maple tree (round)'. */
export const withGameKind = (id: string, name: string): string => (Object.hasOwn(GAME_KINDS, id) ? `${name} (${GAME_KINDS[id]})` : name);
