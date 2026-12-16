// A place's trees as tree file v2 (core treeFile.ts, 'FLTE'; TREES.md, Step 5), made from the
// same trees as trees.bin. The game still reads trees.bin (v1, Int16 quads x, z, height, kind),
// so the builder writes both until it reads v2; place.json names this one under
// features.treesV2 with its format (docs/POI_MANIFEST.md).
//
// v1's kind code (shape + 2 x place: shape 0 broadleaf, 1 conifer; place 0 upland, 1 swamp,
// 2 scrub) becomes the species id, so the table below keeps v1's meaning by name.
import { encodeTreeFile, TREE_FILE_FORMAT, type TreeRecord } from './simCore.ts';

/** Species names by v1 kind code. */
export const TREE_V2_SPECIES = [
  'broadleaf', 'conifer', 'swamp broadleaf', 'swamp conifer', 'scrub broadleaf', 'scrub conifer',
] as const;

/** The tiles' side, m: the near ring's tiles (TREES.md, Step 4). */
export const TREE_V2_TILE = 125;

/** The format place.json gives the file. */
export const TREE_V2_FORMAT = TREE_FILE_FORMAT;

/**
 * Tree file v2 bytes for v1 quads (x, z, height in dm, kind code) and a seed (0 to 255) per
 * tree, around the place's origin. Throws on a kind code without a species or a seed out of range.
 */
export function treeFileFromQuads(quads: ArrayLike<number>, seeds: ArrayLike<number>, tileSize = TREE_V2_TILE): Uint8Array {
  if (quads.length % 4) throw new Error(`trees: ${quads.length} numbers is not whole quads`);
  const count = quads.length / 4;
  if (seeds.length !== count) throw new Error(`trees: ${seeds.length} seeds for ${count} trees`);
  const trees: TreeRecord[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const kind = quads[i * 4 + 3];
    if (!(kind >= 0 && kind < TREE_V2_SPECIES.length)) throw new Error(`trees: tree ${i} kind ${kind}`);
    trees[i] = { x: quads[i * 4] / 10, z: quads[i * 4 + 1] / 10, height: quads[i * 4 + 2] / 10, species: kind, seed: seeds[i] };
  }
  return encodeTreeFile({ origin: { x: 0, z: 0 }, tileSize, species: [...TREE_V2_SPECIES], trees });
}
