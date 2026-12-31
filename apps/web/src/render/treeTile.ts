// The trees of one tile, written one after the other into the lists the GPU gets (thin instances: tiles.ts). Tiles
// come as one flies, so it makes next to no garbage: a tree has no matrix or colours of its own, the lists it works
// in are kept for the next tile, and what it gives has its exact size.
//
// It knows no tree: a model is only its place in the list of whatever models the tile is drawn with, however
// many. Which one stands where, how large and in what colours is for whoever plants (worldTreeLook.ts).
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';

/** How a tree stands, but for where. One is filled anew for each tree. */
export interface StandingTree {
  model: number;
  /** Turned about its own up, then tilted, rad (Babylon's RotationYawPitchRoll). */
  yaw: number; pitch: number; roll: number;
  /** The model's scale, across, up and along. */
  wide: number; tall: number; deep: number;
  /** Its leaves' red, green and blue in each look (season). */
  tints: readonly [number, number, number][];
}
export const standingTree = (looks: number): StandingTree => (
  { model: 0, yaw: 0, pitch: 0, roll: 0, wide: 1, tall: 1, deep: 1, tints: Array.from({ length: looks }, () => [0, 0, 0]) });

/**
 * A tile's trees, in the order they were planted: their matrices, and per look (one at least) their colour with the model as
 * its fourth number. In typed arrays of its own, only to read (ArrayLike): the meshes go on using them.
 */
interface TileTrees { readonly count: number; readonly matrices: ArrayLike<number>; readonly tints: readonly ArrayLike<number>[] }

const grown = (list: Float32Array, length: number) => { const more = new Float32Array(length); more.set(list); return more; };
const turn = new Quaternion(), size = new Vector3(), place = new Vector3(), matrix = new Matrix();
/** Those not in use. */
const idle: TreeTile[] = [];

export class TreeTile {
  private count = 0;
  private looks = 0;
  private matrices = new Float32Array(16 * 1024);
  private readonly tints: Float32Array[] = [];

  /** One to plant a tile with. Should the tile go before done(), it is simply let go. */
  static take(looks: number): TreeTile {
    const tile = idle.pop() ?? new TreeTile();
    tile.count = 0;
    tile.looks = looks;
    while (tile.tints.length < looks) tile.tints.push(new Float32Array(tile.matrices.length / 4));
    return tile;
  }

  /** How many are planted. */
  get size() { return this.count; }

  /** Plants a tree at x, y, z from the tile's middle. */
  add(tree: StandingTree, x: number, y: number, z: number) {
    const n = this.count++;
    if (16 * this.count > this.matrices.length) {
      this.matrices = grown(this.matrices, 2 * this.matrices.length);
      this.tints.forEach((list, look) => { this.tints[look] = grown(list, 2 * list.length); });
    }
    Quaternion.RotationYawPitchRollToRef(tree.yaw, tree.pitch, tree.roll, turn);
    Matrix.ComposeToRef(size.set(tree.wide, tree.tall, tree.deep), turn, place.set(x, y, z), matrix).copyToArray(this.matrices, 16 * n);
    for (let look = 0; look < this.looks; look++) {
      const list = this.tints[look], tint = tree.tints[look];
      list[4 * n] = tint[0];
      list[4 * n + 1] = tint[1];
      list[4 * n + 2] = tint[2];
      list[4 * n + 3] = tree.model;
    }
  }

  /** The trees, in arrays of their own. This is another tile's after it. */
  done(): TileTrees {
    const { count } = this, trees = { count, matrices: this.matrices.slice(0, 16 * count), tints: this.tints.slice(0, this.looks).map((list) => list.slice(0, 4 * count)) };
    idle.push(this);
    return trees;
  }
}

/**
 * The matrices of each model's trees, by the model's place in the list of so many; none for a model with no tree here. ends: where
 * each cell's trees end (treeCells.ts); and where they do among each model's.
 */
export function byModel({ count, matrices, tints: [tint] }: TileTrees, models: number, ends: readonly number[] = []): readonly { matrices: ArrayLike<number>; ends: readonly number[] }[] {
  const counts = new Uint32Array(models);
  for (let i = 0; i < count; i++) counts[tint[4 * i + 3]]++;
  const lists = Array.from(counts, (n) => new Float32Array(16 * n));
  counts.fill(0);
  const cells = lists.map((): number[] => []);
  for (let i = 0, cell = 0; i < count; i++) {
    for (; i === ends[cell]; cell++) for (let model = 0; model < models; model++) cells[model].push(counts[model]);
    const model = tint[4 * i + 3], list = lists[model];
    for (let to = 16 * counts[model]++, from = 16 * i, end = from + 16; from < end;) list[to++] = matrices[from++];
  }
  return lists.map((list, model) => ({ matrices: list, ends: [...cells[model], counts[model]] }));
}
