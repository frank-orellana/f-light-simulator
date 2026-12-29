// Which trees are drawn, to compare sets while developing (never in the released game):
// ?tree_set=<set>, or "Trees" in the 3D preview; without it, the game's own. A set is a folder of ../data/trees
// with the pictures, the near models and the trees.json that vegetation.ts loads: `pnpm tree-set` makes one
// from any models (docs/TREES.md, "Tree sets").
const asked = (name: string) => (import.meta.env.DEV || import.meta.env.MODE === 'bench' ? new URLSearchParams(location.search).get(name) : null);

export const GAME_TREES = 'game';
/** The game's own trees, pictures and all, drawn as a set is: only the nearest few as models. */
export const OLD_TREES = 'old-trees';
export function treeSet(): string {
  const set = asked('tree_set');
  return set && /^[\w-]+$/.test(set) ? set : GAME_TREES;
}
export const treeFolder = () => ([GAME_TREES, OLD_TREES].includes(treeSet()) ? 'trees' : `tree-set/${treeSet()}`);
/** The sets there are to compare, the game's first. */
export const treeSets = async (): Promise<string[]> => [GAME_TREES, ...await fetch('tree-set/').then((r) => r.json() as Promise<string[]>).catch(() => [])];
/** ?tree_near=N: how many of a set's nearest trees are models, whatever the graphics settings say. */
export function treesNear(): number | undefined {
  const count = asked('tree_near');
  return count === null || !/^\d{1,3}$/.test(count) ? undefined : Number(count);
}
/** ?tree_margin=N: how much wider than the screen the trees count as in view, on each side, degrees. */
export function treeMargin(): number | undefined {
  const wider = asked('tree_margin');
  return wider === null || !/^\d{1,2}$/.test(wider) ? undefined : Number(wider) * Math.PI / 180;
}
/** ?tree_reach=N: how far from the camera a tree can be a model at most, m. */
export function treeReach(): number | undefined {
  const far = asked('tree_reach');
  return far === null || !/^\d{1,3}$/.test(far) ? undefined : Number(far);
}
