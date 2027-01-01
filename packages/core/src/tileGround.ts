// A world tile's ground worked out from its heights: what is drawn, and the heights that one stands on. Plain data in
// and out, so it can be done beside the page (apps/web groundWorker.ts).
import { GroundBuilder, type GridGround, type GroundData } from './groundBuilder.ts';
import { FLAT, layOnMesh, rtinFor } from './rtin.ts';
import type { Bore } from './tunnels.ts';

export interface TileShape { ground: GridGround; bores: readonly Bore[] }
/** stood: the heights of the mesh, not those it was made from, up to 2 cm off: a whoop's lens is that high. */
export interface TileGround { part: GroundData; stood: Float32Array }

export function tileGround({ ground, bores }: TileShape): TileGround {
  const { size, heights } = ground, rtin = rtinFor(size), fine = rtin.mesh(rtin.errors(heights, FLAT + 0.01), FLAT + 0.01);
  const stood = Float32Array.from(heights);
  layOnMesh(heights, stood, size, fine);
  const builder = GroundBuilder.take(ground);
  builder.add(fine);
  builder.cut(0, bores);
  return { part: builder.done(), stood };
}
