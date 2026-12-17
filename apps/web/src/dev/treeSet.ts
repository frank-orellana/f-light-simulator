// Which trees are drawn, to compare sets while developing (never in the released game):
// ?tree_set=blender, or "Trees" in the 3D preview. A set is a folder with the pictures and
// trees.json that vegetation.ts loads. blender: ../data/trees/blender, which bakeSet.mjs makes
// (apps/tools/asset-pipeline/tree-review); it has no near models, so its pictures start at the camera.
export const TREE_SETS = ['game', 'blender'] as const;
export type TreeSet = typeof TREE_SETS[number];

export function treeSet(): TreeSet {
  const compares = import.meta.env.DEV || import.meta.env.MODE === 'bench';
  return compares && new URLSearchParams(location.search).get('tree_set') === 'blender' ? 'blender' : 'game';
}
export const treeFolder = () => (treeSet() === 'blender' ? 'tree-set' : 'trees');
