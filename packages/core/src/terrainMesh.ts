// The ground's triangles from a map's terrain (terrain.ts), for the renderer: each chunk's grid
// meshed with as few triangles as keep it exact (rtin.ts; the file's grids are already those
// meshes), in blocks of chunks, one draw call each, so cameras skip the blocks out of sight.
// Normals come from the terrain itself, so the light has no seams between chunks; skirts hang from
// chunk edges where two do not fit, a finer one beside a coarser one, so no crack shows the sky through.
// Each block has coarser versions of itself too, for when it is far away: farBlock.
import { FLAT, rtinFor, squareTo } from './rtin.ts';
import { terrainHeight, terrainReach, type Terrain } from './terrain.ts';

/** One block's mesh: positions from its centre (x, z), the height as it is; clockwise from above. */
export interface TerrainBlock {
  x: number; z: number; positions: Float32Array; normals: Float32Array; indices: Uint32Array;
}
/** A version of a block in fewer triangles: its part of the indices, and how far off it may be, square to the ground, m. */
export interface FarVersion { error: number; start: number; count: number }

/** Chunks a side in one mesh: what is near a camera is drawn exact, block by block, so large ones draw exact ground from far away. */
const BLOCK = 2;
/** How far off the coarser versions may be, m, the coarsest first. */
export const FAR_BY = [4, 2, 1];
/**
 * How far skirts hang below the edge, m, at least: a coarser version's, by its error more on both sides.
 * Twice, four times... as far where the neighbour's grid is another one and disagrees by more, as on a cliff.
 */
const SKIRT = 6;
/**
 * Where the edge is at the terrain's lowest (the sea, on a coast), m: no neighbour can be lower
 * there, so this covers the hairline gaps between chunks. Within the 5 cm the ground's colour
 * counts as sea (groundMaterial.ts): a deeper skirt is grass, and showed through as faint lines.
 */
const SHALLOW_SKIRT = 0.04;

/**
 * A mesh being built: vertices with the terrain's normals, and triangles. Vertices are kept
 * relative to the block's centre (x0, z0), where the mesh is placed: 32-bit vertex positions
 * stay sharp however far the block is from the map's origin.
 */
class Builder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly indices: number[] = [];
  /** The version's chunks' edges by their two ends, in the order that their own chunk goes round: a neighbour that fits has the same one the other way. */
  private readonly edges = new Map<string, readonly [number, number]>();
  /** The skirts' lower corners, by the one above and the depth. */
  private readonly lower = new Map<string, number>();
  /** Each chunk's corners so far, by grid point: the versions share them. */
  private readonly made = new Map<number, Int32Array>();
  private readonly terrain: Terrain;
  private readonly x0: number;
  private readonly z0: number;
  /** The terrain's lowest height (SHALLOW_SKIRT). */
  private readonly lowest: number;
  constructor(terrain: Terrain, x0: number, z0: number, lowest: number) {
    this.terrain = terrain;
    this.x0 = x0;
    this.z0 = z0;
    this.lowest = lowest;
  }

  /** A vertex at x, y, z (map axes); e: how far apart to sample the slope (the chunk's spacing). */
  vertex(x: number, y: number, z: number, e: number) {
    const t = this.terrain;
    this.positions.push(x - this.x0, y, z - this.z0);
    const dx = (terrainHeight(t, x + e, z) - terrainHeight(t, x - e, z)) / (2 * e);
    const dz = (terrainHeight(t, x, z + e) - terrainHeight(t, x, z - e)) / (2 * e);
    const l = Math.hypot(dx, 1, dz);
    this.normals.push(-dx / l, 1 / l, -dz / l);
    return this.positions.length / 3 - 1;
  }

  /** Chunk ci, cj, its south-west corner at x0, z0; exact: how closely the shore and what is as low is kept. */
  chunk(ci: number, cj: number, x0: number, z0: number, tolerance: number, exact: number) {
    const { size, heights } = this.terrain.chunks[cj * this.terrain.count + ci];
    const rtin = rtinFor(size), max = size - 1, spacing = this.terrain.chunk / max;
    // Ground at the lowest is painted as sea: none may sink to there, nor the sea rise out of it.
    // So nothing is off by more than half its height above that; nor by more than the tolerance, square to the ground.
    const weights = tolerance > exact ? squareTo(heights, size, spacing).map((square, k) => (
      Math.max(square, tolerance / Math.max(exact, (heights[k] - this.lowest) / 2)))) : undefined;
    const { vertices, triangles } = rtin.mesh(rtin.errors(heights, tolerance, weights), tolerance);
    const at = cj * this.terrain.count + ci;
    let made = this.made.get(at);
    if (!made) this.made.set(at, made = new Int32Array(size * size).fill(-1));
    const corners = new Uint32Array(vertices.length / 2);
    for (let v = 0; v < vertices.length; v += 2) {
      const col = vertices[v], row = vertices[v + 1], k = row * size + col;
      if (made[k] < 0) made[k] = this.vertex(x0 + col * spacing, heights[k], z0 + row * spacing, spacing);
      corners[v / 2] = made[k];
    }
    const col = (i: number) => vertices[2 * i], row = (i: number) => vertices[2 * i + 1];
    const onBorder = (p: number, q: number) => (col(p) === col(q) && (col(p) === 0 || col(p) === max))
      || (row(p) === row(q) && (row(p) === 0 || row(p) === max));
    for (let t = 0; t < triangles.length; t += 3) {
      const a = triangles[t];
      let b = triangles[t + 1], c = triangles[t + 2];
      // Columns run east (x), rows north (z): counter-clockwise in the grid is clockwise
      // seen from above in the scene's left-handed axes, Babylon's front.
      const turn = (col(b) - col(a)) * (row(c) - row(a)) - (row(b) - row(a)) * (col(c) - col(a));
      if (turn <= 0) [b, c] = [c, b];
      this.indices.push(corners[a], corners[b], corners[c]);
      for (const [p, q] of [[a, b], [b, c], [c, a]]) if (onBorder(p, q)) this.edges.set(this.edge(corners[p], corners[q]), [corners[p], corners[q]]);
    }
  }

  private edge(i: number, j: number) {
    const p = this.positions;
    return `${p[3 * i]},${p[3 * i + 1]},${p[3 * i + 2]},${p[3 * j]},${p[3 * j + 1]},${p[3 * j + 2]}`;
  }

  /** Another vertex this far under vertex i, lit the same. */
  private under(i: number, depth: number) {
    const { positions: p, normals: n } = this, key = `${i},${depth}`, is = this.lower.get(key);
    if (is !== undefined) return is;
    this.lower.set(key, p.length / 3);
    p.push(p[3 * i], p[3 * i + 1] - depth, p[3 * i + 2]);
    n.push(n[3 * i], n[3 * i + 1], n[3 * i + 2]);
    return p.length / 3 - 1;
  }

  /**
   * A skirt below the edge between vertices i and j, seen from outside its chunk only: from
   * inside, the chunk's own ground hides it, or the neighbour's skirt closes the crack. Shallow
   * where the whole edge is at the terrain's lowest: the mesh's edges are straight, and no
   * vertex of a neighbour is lower.
   */
  private skirt(i: number, j: number, deep: number) {
    const p = this.positions;
    const low = (k: number) => p[3 * k + 1] <= this.lowest + 1e-3;
    const depth = low(i) && low(j) ? SHALLOW_SKIRT : deep;
    const li = this.under(i, depth), lj = this.under(j, depth);
    this.indices.push(i, li, j, j, li, lj);
  }

  /** How far the neighbour across the edge between i and j goes below it, m: only one with another grid can. */
  private gap(i: number, j: number) {
    const { positions: p, terrain: t } = this, reach = terrainReach(t);
    const xi = p[3 * i] + this.x0, zi = p[3 * i + 2] + this.z0, dx = p[3 * j] - p[3 * i], dz = p[3 * j + 2] - p[3 * i + 2], length = Math.hypot(dx, dz);
    // A chunk's edges go round it from east to north, so its neighbour is on their right.
    const ox = dz / length * 1e-3, oz = -dx / length * 1e-3;
    const size = (x: number, z: number) => {
      const ci = Math.floor((x + reach) / t.chunk), cj = Math.floor((z + reach) / t.chunk);
      return ci >= 0 && cj >= 0 && ci < t.count && cj < t.count ? t.chunks[cj * t.count + ci].size : undefined;
    };
    const mx = xi + dx / 2, mz = zi + dz / 2, theirs = size(mx + ox, mz + oz);
    if (!theirs || theirs === size(mx - ox, mz - oz)) return 0;
    const steps = Math.max(1, Math.ceil(length * (theirs - 1) / t.chunk));
    let gap = 0;
    for (let k = 0; k <= steps; k++) {
      const f = k / steps, y = p[3 * i + 1] + (p[3 * j + 1] - p[3 * i + 1]) * f;
      gap = Math.max(gap, y - terrainHeight(t, xi + dx * f + ox, zi + dz * f + oz));
    }
    return gap;
  }

  /** A version is whole: skirts where no neighbour in the block fits. The next block has its own rounding, so all along its sides. */
  close(error: number) {
    for (const [i, j] of this.edges.values()) {
      if (this.edges.has(this.edge(j, i))) continue;
      let depth = SKIRT;
      // In few steps: neighbouring edges share their lower corners.
      for (const gap = this.gap(i, j); depth <= gap; depth *= 2);
      this.skirt(i, j, depth + 2 * error);
    }
    this.edges.clear();
  }

  block(): TerrainBlock {
    return {
      x: this.x0, z: this.z0,
      positions: Float32Array.from(this.positions), normals: Float32Array.from(this.normals), indices: Uint32Array.from(this.indices),
    };
  }
}

/** The file's rounding, m: how closely the exact ground follows it. */
const exactly = (terrain: Terrain) => FLAT + terrain.step;
const lowests = new WeakMap<Terrain, number>();
function lowestOf(terrain: Terrain) {
  let lowest = lowests.get(terrain);
  if (lowest === undefined) {
    lowest = Infinity;
    for (const { heights } of terrain.chunks) for (const h of heights) if (h < lowest) lowest = h;
    lowests.set(terrain, lowest);
  }
  return lowest;
}
const across = (terrain: Terrain) => Math.ceil(terrain.count / BLOCK);
/** Block i begun, and its chunks: column and row. */
function begin(terrain: Terrain, i: number) {
  const reach = terrainReach(terrain), bi = i % across(terrain) * BLOCK, bj = Math.floor(i / across(terrain)) * BLOCK, chunks: [number, number][] = [];
  for (let cj = bj; cj < Math.min(terrain.count, bj + BLOCK); cj++) for (let ci = bi; ci < Math.min(terrain.count, bi + BLOCK); ci++) chunks.push([ci, cj]);
  return { builder: new Builder(terrain, -reach + (bi + BLOCK / 2) * terrain.chunk, -reach + (bj + BLOCK / 2) * terrain.chunk, lowestOf(terrain)), chunks };
}

/** The terrain's blocks, in rows from the south-west, west to east. */
export function terrainBlocks(terrain: Terrain): TerrainBlock[] {
  const steps = terrainSteps(terrain);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** terrainBlocks, a chunk at a time: up to a second or two in all on a phone. */
export function* terrainSteps(terrain: Terrain): Generator<undefined, TerrainBlock[]> {
  const reach = terrainReach(terrain), exact = exactly(terrain), blocks: TerrainBlock[] = [];
  for (let i = 0; i < across(terrain) ** 2; i++) {
    const { builder, chunks } = begin(terrain, i);
    for (const [ci, cj] of chunks) {
      builder.chunk(ci, cj, -reach + ci * terrain.chunk, -reach + cj * terrain.chunk, exact, exact);
      yield;
    }
    builder.close(0);
    blocks.push(builder.block());
  }
  return blocks;
}

/**
 * Of block i, its coarser versions in one mesh, the coarsest first, placed as the block is. They take
 * several times as long to work out as the exact one: a generator, that yields after each chunk.
 */
export function* farBlock(terrain: Terrain, i: number): Generator<void, TerrainBlock & { versions: FarVersion[] }> {
  const reach = terrainReach(terrain), exact = exactly(terrain), versions: FarVersion[] = [], { builder, chunks } = begin(terrain, i);
  for (const error of FAR_BY) {
    const start = builder.indices.length;
    for (const [ci, cj] of chunks) {
      builder.chunk(ci, cj, -reach + ci * terrain.chunk, -reach + cj * terrain.chunk, error, exact);
      yield;
    }
    builder.close(error);
    versions.push({ error, start, count: builder.indices.length - start });
  }
  return { ...builder.block(), versions };
}
