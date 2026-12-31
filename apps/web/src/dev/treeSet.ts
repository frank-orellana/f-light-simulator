// Which trees are drawn, to compare sets while developing (never in the released game):
// ?tree_set=<set>, or "Trees" in the 3D preview; without it, the game's own (public/trees). Another set is a folder
// of ../data/trees with the pictures, the near models and the trees.json that vegetation.ts loads: `pnpm tree-set`
// makes one from any models (docs/TREES.md, "Tree sets").
import type { Focus } from '../render/treeFocus';

const asked = (name: string) => (import.meta.env.DEV || import.meta.env.MODE === 'bench' ? new URLSearchParams(location.search).get(name) : null);

export const GAME_TREES = 'game';
/** The trees the game had before its set, drawn as they were (vegetation.ts, LEVELS): only to compare, from ../data/trees/old-trees. */
export const OLD_TREES = 'old-trees';
export function treeSet(): string {
  const set = asked('tree_set');
  return set && /^[\w-]+$/.test(set) ? set : GAME_TREES;
}
export const treeFolder = () => (treeSet() === GAME_TREES ? 'trees' : `tree-set/${treeSet()}`);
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
  return far === null || !/^\d{1,4}$/.test(far) ? undefined : Number(far);
}
/** ?tree_sharp=N: a tree is a model only where a pixel of its picture would be more than N of the screen's wide, whatever the graphics settings say; 0: wherever it stands. */
export function treeSharp(): number | undefined {
  const share = asked('tree_sharp');
  return share === null || !/^\d{1,2}(\.\d+)?$/.test(share) ? undefined : Number(share);
}
/**
 * The shape the models fill in flight (render/treeFocus.ts) with other numbers, for every view: ?tree_lead=2.5 s, ?tree_closer=100 %,
 * ?tree_width=100 m, ?tree_fill=75 %, ?tree_edge=5 %, ?tree_far=1000 m. ?tree_shape=off: null, the nearest trees in view instead.
 */
export function focusAsked(): Partial<Focus> | null {
  if (asked('tree_shape') === 'off') return null;
  const focus: Partial<Focus> = {};
  for (const [key, part] of [['lead', 1], ['closer', 100], ['width', 1], ['fill', 100], ['edge', 100], ['far', 1]] as const) {
    const value = asked(`tree_${key}`);
    if (value !== null && /^\d{1,4}(\.\d+)?$/.test(value)) focus[key] = Number(value) / part;
  }
  return focus;
}
/**
 * ?tree_dissolve=8: each tree goes from one level of detail to the next at a distance of its own in the band, over this many m,
 * instead of all of them over the whole band (render/distanceFade.ts).
 */
export function treeDissolve(): number | undefined {
  const over = asked('tree_dissolve');
  return over === null || !/^\d{1,3}$/.test(over) ? undefined : Math.max(Number(over), 0.1);
}
/** ?tree_cover=off: trees the cockpit hides take their share of the models too. */
export const treeCover = () => asked('tree_cover') !== 'off';
