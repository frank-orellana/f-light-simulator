// How the streamed forests' trees look (worldTrees.ts): which of today's models each is, how it leans, its size and
// its colours, all from its tile's file and its own random numbers. What plants and draws them (treeTile.ts) knows none
// of this: for other trees, only this file is another.
import { TREE_KINDS, treeRandom, type TreeKind } from '@f-light/core/trees';
import type { WorldTree } from '@f-light/core/worldTrees';
import type { StandingTree } from './treeTile';

type Rgb = readonly [number, number, number];
interface Leaves { summer: Rgb; autumn: readonly Rgb[] }
const OAK: Leaves = { summer: [0.24, 0.36, 0.13], autumn: [[0.46, 0.27, 0.1], [0.52, 0.2, 0.08], [0.38, 0.3, 0.13]] };
const MAPLE: Leaves = { summer: [0.27, 0.41, 0.15], autumn: [[0.9, 0.42, 0.08], [0.78, 0.14, 0.07], [0.9, 0.62, 0.12]] };
const BIRCH: Leaves = { summer: [0.34, 0.47, 0.17], autumn: [[0.88, 0.72, 0.16], [0.8, 0.62, 0.12]] };
const RED_MAPLE: Leaves = { summer: [0.22, 0.33, 0.13], autumn: [[0.76, 0.1, 0.07], [0.86, 0.26, 0.06], [0.62, 0.09, 0.1]] };
const PINE: Leaves = { summer: [0.12, 0.25, 0.12], autumn: [[0.12, 0.24, 0.11]] };
const CEDAR: Leaves = { summer: [0.1, 0.21, 0.13], autumn: [[0.11, 0.2, 0.12]] };
const BROADLEAF: readonly (readonly Leaves[])[] = [
  [OAK, OAK, OAK, OAK, OAK, MAPLE, MAPLE, MAPLE, BIRCH, BIRCH],
  [RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, BIRCH],
  [OAK],
];

/** The looks a tree has colours for, in this order. */
export const LOOKS = ['summer', 'autumn'] as const;

/** Into out, how a tree looks. seed: its own, the same whenever its tile is built. */
export function lookOf(tree: WorldTree, seed: number, out: StandingTree) {
  const conifer = tree.kind % 2 === 1, where = Math.min(2, Math.floor(tree.kind / 2));
  const lean = treeRandom(seed, 2) * 0.08, leanTo = treeRandom(seed, 3) * Math.PI * 2;
  const leaves = conifer
    ? (where === 1 ? CEDAR : PINE)
    : BROADLEAF[where][Math.floor(treeRandom(seed, 4) * BROADLEAF[where].length)];
  const shade = 0.82 + treeRandom(seed, 5) * 0.36, late = treeRandom(seed, 6) < 0.25 ? 0.5 : 1;
  const turned = leaves.autumn[Math.floor(treeRandom(seed, 7) * leaves.autumn.length)], [summer, autumn] = out.tints;
  for (let c = 0; c < 3; c++) {
    summer[c] = leaves.summer[c] * shade;
    autumn[c] = (leaves.summer[c] + (turned[c] - leaves.summer[c]) * late) * shade;
  }
  const kind: TreeKind = conifer
    ? (where === 1 || treeRandom(seed, 8) < 0.5 ? 'spruce' : 'tall')
    : where === 2 ? 'bush' : leaves === BIRCH ? 'tall' : treeRandom(seed, 8) < 0.3 ? 'spread' : 'round';
  out.model = TREE_KINDS.indexOf(kind);
  out.yaw = treeRandom(seed, 1) * Math.PI * 2;
  out.pitch = lean * Math.cos(leanTo);
  out.roll = lean * Math.sin(leanTo);
  out.tall = tree.height;
  out.wide = tree.height * (0.85 + treeRandom(seed, 9) * 0.3);
  out.deep = out.wide * (0.85 + treeRandom(seed, 11) * 0.3);
}
