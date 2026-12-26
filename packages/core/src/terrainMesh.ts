// The ground's triangles from a map's terrain (terrain.ts), for the renderer: each chunk's grid
// meshed with as few triangles as keep it exact (rtin.ts; the file's grids are already those
// meshes), in blocks of chunks, one draw call each, so cameras skip the blocks out of sight.
// Normals come from the terrain itself, so the light has no seams between chunks; skirts hang from
// chunk edges where two do not fit, a finer one beside a coarser one, so no crack shows the sky through.
import { FLAT, rtinFor } from './rtin.ts';
import { terrainHeight, terrainReach, type Terrain } from './terrain.ts';

/** One block's mesh: positions from its centre (x, z), the height as it is; clockwise from above. */
export interface TerrainBlock { x: number; z: number; positions: Float32Array; normals: Float32Array; indices: Uint32Array }

/** Chunks a side in one mesh. */
const BLOCK = 4;
/** How far skirts hang below the edge, m: more than neighbouring chunks can disagree. */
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
  /** The chunks' edges by their two ends, in the order that their own chunk goes round: a neighbour that fits has the same one the other way. */
  private readonly edges = new Map<string, readonly [number, number]>();
  /** The skirts' lower corners, by the one above and the depth. */
  private readonly lower = new Map<number, number>();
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

  /** Chunk ci, cj, its south-west corner at x0, z0. */
  chunk(ci: number, cj: number, x0: number, z0: number, tolerance: number) {
    const { size, heights } = this.terrain.chunks[cj * this.terrain.count + ci];
    const rtin = rtinFor(size);
    const { vertices, triangles } = rtin.mesh(rtin.errors(heights, tolerance), tolerance);
    const max = size - 1, spacing = this.terrain.chunk / max;
    const first = this.positions.length / 3;
    for (let v = 0; v < vertices.length; v += 2) {
      const col = vertices[v], row = vertices[v + 1];
      this.vertex(x0 + col * spacing, heights[row * size + col], z0 + row * spacing, spacing);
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
      this.indices.push(first + a, first + b, first + c);
      for (const [p, q] of [[a, b], [b, c], [c, a]]) if (onBorder(p, q)) this.edges.set(this.edge(first + p, first + q), [first + p, first + q]);
    }
  }

  private edge(i: number, j: number) {
    const p = this.positions;
    return `${p[3 * i]},${p[3 * i + 1]},${p[3 * i + 2]},${p[3 * j]},${p[3 * j + 1]},${p[3 * j + 2]}`;
  }

  /** Another vertex this far under vertex i, lit the same. */
  private under(i: number, depth: number) {
    const { positions: p, normals: n } = this, key = 2 * i + (depth === SKIRT ? 1 : 0), is = this.lower.get(key);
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
  private skirt(i: number, j: number) {
    const p = this.positions;
    const low = (k: number) => p[3 * k + 1] <= this.lowest + 1e-3;
    const depth = low(i) && low(j) ? SHALLOW_SKIRT : SKIRT;
    const li = this.under(i, depth), lj = this.under(j, depth);
    this.indices.push(i, li, j, j, li, lj);
  }

  /** With skirts where no neighbour in the block fits: the next block has its own rounding, so all along its sides. */
  block(): TerrainBlock {
    for (const [i, j] of this.edges.values()) if (!this.edges.has(this.edge(j, i))) this.skirt(i, j);
    return {
      x: this.x0, z: this.z0,
      positions: Float32Array.from(this.positions), normals: Float32Array.from(this.normals), indices: Uint32Array.from(this.indices),
    };
  }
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
  const reach = terrainReach(terrain), blocks: TerrainBlock[] = [];
  const tolerance = FLAT + terrain.step; // the file's rounding
  let lowest = Infinity;
  for (const { heights } of terrain.chunks) for (const h of heights) if (h < lowest) lowest = h;
  for (let bj = 0; bj < terrain.count; bj += BLOCK) {
    for (let bi = 0; bi < terrain.count; bi += BLOCK) {
      const block = new Builder(terrain, -reach + (bi + BLOCK / 2) * terrain.chunk, -reach + (bj + BLOCK / 2) * terrain.chunk, lowest);
      for (let cj = bj; cj < Math.min(terrain.count, bj + BLOCK); cj++) {
        for (let ci = bi; ci < Math.min(terrain.count, bi + BLOCK); ci++) {
          block.chunk(ci, cj, -reach + ci * terrain.chunk, -reach + cj * terrain.chunk, tolerance);
          yield;
        }
      }
      blocks.push(block.block());
    }
  }
  return blocks;
}
