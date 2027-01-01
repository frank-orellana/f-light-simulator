// The ground's triangles from a map's terrain (terrain.ts), for the renderer: each chunk's grid
// meshed with as few triangles as keep it exact (rtin.ts; the file's grids are already those
// meshes), in blocks of chunks, one draw call each, so cameras skip the blocks out of sight.
// Normals come from the terrain itself, so the light has no seams between chunks; skirts hang from
// chunk edges where two do not fit, a finer one beside a coarser one, so no crack shows the sky through.
// Each block has coarser versions of itself too, for when it is far away: farBlock.
import { magnitude } from './math.ts';
import { FLAT, layOnMesh, rtinFor, squareTo } from './rtin.ts';
import { terrainHeight, terrainReach, type Terrain } from './terrain.ts';

/** One block's mesh: positions from its centre (x, z), the height as it is; clockwise from above. */
export interface TerrainBlock {
  x: number; z: number; positions: Float32Array; normals: Float32Array; indices: Uint32Array;
}
/** A version of a block in fewer triangles: its part of the indices, and how far off it may be, square to the ground, m. */
export interface FarVersion { error: number; start: number; count: number }

/** Chunks a side in one mesh: what is near a camera is drawn exact, block by block, so large ones draw exact ground from far away. */
const BLOCK = 2;
/** How far off the coarser versions may be, m, the coarsest first. Few: each is worked out for every block, beside the game. */
export const FAR_BY = [6, 3, 1];
/**
 * How far skirts hang below the edge, m, at least: twice, four times... as far where the neighbour may
 * be lower than that, as on a cliff: its grid may be another one, and a coarser version is off by more there.
 */
const SKIRT = 6;
/**
 * Where the edge is at the terrain's lowest (the sea, on a coast), m: no neighbour can be lower
 * there, so this covers the hairline gaps between chunks. Within the 5 cm the ground's colour
 * counts as sea (groundMaterial.ts): a deeper skirt is grass, and showed through as faint lines.
 */
const SHALLOW_SKIRT = 0.04;

const doubles = (list: Float64Array, length: number) => { const more = new Float64Array(length); more.set(list); return more; };
const numbers = (list: Int32Array, length: number) => { const more = new Int32Array(length); more.set(list); return more; };

/** Those not in use: a map's blocks and one's far versions may be under way at once. */
const idle: Builder[] = [];

/**
 * A mesh being built: vertices with the terrain's normals, and triangles. Vertices are kept
 * relative to the block's centre (x0, z0), where the mesh is placed: 32-bit vertex positions
 * stay sharp however far the block is from the map's origin.
 * The lists it works in are kept for the next block: growing ones, and an edge's ends written out as text to find
 * its neighbour's by, were most of the garbage of loading a map, and a good part of the time.
 */
class Builder {
  // Doubles: two chunks' edges are the same only where they are to the last bit. Rounded once, at the end.
  private positions = new Float64Array(3 * 4096);
  private normals = new Float64Array(3 * 4096);
  private indices = new Uint32Array(3 * 8192);
  private vertices = 0;
  private count = 0;
  /**
   * Under each vertex, the last of the skirts' corners made, or -1; under one of those, the one made before it.
   * drop: how deep each hangs, m.
   */
  private lower = new Int32Array(4096);
  private drop = new Float64Array(4096);
  /** The version's chunks' edges by their two ends, in the order that their own chunk goes round: a neighbour that fits has the same one the other way. */
  private edges = new Int32Array(2 * 1024);
  private edgeCount = 0;
  /** Finds those by where their ends are: the edge's number, or -1, from its place by edgeHash on. Twice as many as there may be edges, a power of two. */
  private found = new Int32Array(4096);
  /** Each chunk's vertices so far, by grid point, one chunk after another: the versions share them. */
  private made = new Int32Array(0);
  /** The chunk's vertices, by its own mesh's numbers. */
  private corners = new Uint32Array(4096);
  private terrain!: Terrain;
  private x0 = 0;
  private z0 = 0;
  /** The terrain's lowest height (SHALLOW_SKIRT). */
  private lowest = 0;

  /** One to build a block of so many chunks with, centred at x0, z0. Should it go before done(), it is simply let go. */
  static take(terrain: Terrain, x0: number, z0: number, lowest: number, chunks: number): Builder {
    const builder = idle.pop() ?? new Builder(), points = chunks * largestOf(terrain) ** 2;
    builder.terrain = terrain;
    builder.x0 = x0;
    builder.z0 = z0;
    builder.lowest = lowest;
    builder.vertices = builder.count = builder.edgeCount = 0;
    builder.found.fill(-1);
    if (builder.made.length < points) builder.made = new Int32Array(points);
    builder.made.fill(-1, 0, points);
    return builder;
  }

  /** How many indices there are so far. */
  get indexCount() { return this.count; }

  /** Room for one more vertex, whose number it gives. */
  private another() {
    const n = this.vertices++;
    if (3 * n + 3 > this.positions.length) {
      this.positions = doubles(this.positions, 6 * n);
      this.normals = doubles(this.normals, 6 * n);
      this.lower = numbers(this.lower, 2 * n);
      this.drop = doubles(this.drop, 2 * n);
    }
    this.lower[n] = -1;
    return n;
  }

  private triangle(a: number, b: number, c: number) {
    if (this.count + 3 > this.indices.length) { const more = new Uint32Array(2 * this.indices.length); more.set(this.indices); this.indices = more; }
    this.indices[this.count++] = a;
    this.indices[this.count++] = b;
    this.indices[this.count++] = c;
  }

  /** A vertex at x, y, z (map axes); e: how far apart to sample the slope (the chunk's spacing). */
  private vertex(x: number, y: number, z: number, e: number) {
    const t = this.terrain, n = this.another(), { positions, normals } = this;
    positions[3 * n] = x - this.x0;
    positions[3 * n + 1] = y;
    positions[3 * n + 2] = z - this.z0;
    const dx = (terrainHeight(t, x + e, z) - terrainHeight(t, x - e, z)) / (2 * e);
    const dz = (terrainHeight(t, x, z + e) - terrainHeight(t, x, z - e)) / (2 * e);
    const l = magnitude(dx, 1, dz);
    normals[3 * n] = -dx / l;
    normals[3 * n + 1] = 1 / l;
    normals[3 * n + 2] = -dz / l;
    return n;
  }

  /** The block's chunk n, at column ci and row cj, its south-west corner at x0, z0; exact: how closely the shore and what is as low is kept. Its own mesh. */
  chunk(n: number, ci: number, cj: number, x0: number, z0: number, tolerance: number, exact: number) {
    const { size, heights } = this.terrain.chunks[cj * this.terrain.count + ci];
    const rtin = rtinFor(size), max = size - 1, spacing = this.terrain.chunk / max;
    // Ground at the lowest is painted as sea: none may sink to there, nor the sea rise out of it.
    // So nothing is off by more than half its height above that; nor by more than the tolerance, square to the ground.
    let weights: Float32Array | undefined;
    if (tolerance > exact) {
      weights = squareTo(heights, size, spacing);
      for (let k = 0; k < weights.length; k++) weights[k] = Math.max(weights[k], tolerance / Math.max(exact, (heights[k] - this.lowest) / 2));
    }
    const mesh = rtin.mesh(rtin.errors(heights, tolerance, weights), tolerance), { vertices, triangles } = mesh;
    const first = n * largestOf(this.terrain) ** 2, { made } = this;
    if (this.corners.length < vertices.length / 2) this.corners = new Uint32Array(vertices.length);
    const { corners } = this;
    for (let v = 0; v < vertices.length; v += 2) {
      const col = vertices[v], row = vertices[v + 1], k = row * size + col, at = first + k;
      if (made[at] < 0) made[at] = this.vertex(x0 + col * spacing, heights[k], z0 + row * spacing, spacing);
      corners[v / 2] = made[at];
    }
    for (let t = 0; t < triangles.length; t += 3) {
      const a = triangles[t];
      let b = triangles[t + 1], c = triangles[t + 2];
      // Columns run east (x), rows north (z): counter-clockwise in the grid is clockwise
      // seen from above in the scene's left-handed axes, Babylon's front.
      const col = vertices[2 * a], row = vertices[2 * a + 1];
      if ((vertices[2 * b] - col) * (vertices[2 * c + 1] - row) - (vertices[2 * b + 1] - row) * (vertices[2 * c] - col) <= 0) { const other = b; b = c; c = other; }
      this.triangle(corners[a], corners[b], corners[c]);
      if (onBorder(vertices, a, b, max)) this.keepEdge(corners[a], corners[b]);
      if (onBorder(vertices, b, c, max)) this.keepEdge(corners[b], corners[c]);
      if (onBorder(vertices, c, a, max)) this.keepEdge(corners[c], corners[a]);
    }
    return mesh;
  }

  /** The place in `found` of the edge that goes from where i is to where j is, or of none where it would be. */
  private edgeAt(i: number, j: number) {
    const { positions: p, edges, found } = this, last = found.length - 1;
    let hash = 0;
    for (let k = 0; k < 3; k++) hash = Math.imul(Math.imul(hash ^ (p[3 * i + k] * 64), 0x9e3779b1) ^ (p[3 * j + k] * 64), 0x85ebca6b);
    for (let at = (hash ^ (hash >>> 15)) & last; ; at = (at + 1) & last) {
      if (found[at] < 0 || (this.sameAt(edges[2 * found[at]], i) && this.sameAt(edges[2 * found[at] + 1], j))) return at;
    }
  }
  private sameAt(i: number, j: number) {
    const p = this.positions;
    return p[3 * i] === p[3 * j] && p[3 * i + 1] === p[3 * j + 1] && p[3 * i + 2] === p[3 * j + 2];
  }

  private keepEdge(i: number, j: number) {
    if (2 * this.edgeCount + 2 > this.edges.length) {
      this.edges = numbers(this.edges, 2 * this.edges.length);
      this.found = new Int32Array(2 * this.edges.length).fill(-1);
      for (let n = 0; n < this.edgeCount; n++) this.found[this.edgeAt(this.edges[2 * n], this.edges[2 * n + 1])] = n;
    }
    this.edges[2 * this.edgeCount] = i;
    this.edges[2 * this.edgeCount + 1] = j;
    this.found[this.edgeAt(i, j)] = this.edgeCount++;
  }

  /** A skirt's corner this far under vertex i, lit the same; its normal is half as long, by which the game knows it (groundOffset.ts). */
  private under(i: number, depth: number) {
    for (let is = this.lower[i]; is >= 0; is = this.lower[is]) if (this.drop[is] === depth) return is;
    const n = this.another(), { positions: p, normals, lower } = this;
    p[3 * n] = p[3 * i];
    p[3 * n + 1] = p[3 * i + 1] - depth;
    p[3 * n + 2] = p[3 * i + 2];
    for (let k = 0; k < 3; k++) normals[3 * n + k] = normals[3 * i + k] / 2;
    this.drop[n] = depth;
    lower[n] = lower[i];
    lower[i] = n;
    return n;
  }

  /**
   * A skirt below the edge between vertices i and j, seen from outside its chunk only: from
   * inside, the chunk's own ground hides it, or the neighbour's skirt closes the crack. Shallow
   * where the whole edge is at the terrain's lowest: the mesh's edges are straight, and no
   * vertex of a neighbour is lower.
   */
  private skirt(i: number, j: number, deep: number) {
    const p = this.positions, low = this.lowest + 1e-3, depth = p[3 * i + 1] <= low && p[3 * j + 1] <= low ? SHALLOW_SKIRT : deep;
    const ti = this.under(i, 0), tj = this.under(j, 0), li = this.under(i, depth), lj = this.under(j, depth);
    this.triangle(ti, li, tj);
    this.triangle(tj, li, lj);
  }

  /**
   * How far below the edge between i and j the neighbour across it may be, m, where its version is off by
   * no more than error, square to its ground (squareTo): on a wall, many times as much straight down.
   */
  private gap(i: number, j: number, error: number) {
    const { positions: p, terrain: t } = this, reach = terrainReach(t);
    const xi = p[3 * i] + this.x0, zi = p[3 * i + 2] + this.z0, dx = p[3 * j] - p[3 * i], dz = p[3 * j + 2] - p[3 * i + 2], length = Math.hypot(dx, dz);
    // A chunk's edges go round it from east to north, so its neighbour is on their right.
    const ax = dx / length, az = dz / length, ox = az * 1e-3, oz = -ax * 1e-3;
    const ci = Math.floor((xi + dx / 2 + ox + reach) / t.chunk), cj = Math.floor((zi + dz / 2 + oz + reach) / t.chunk);
    if (ci < 0 || cj < 0 || ci >= t.count || cj >= t.count) return 0;
    const apart = t.chunk / (t.chunks[cj * t.count + ci].size - 1), steps = Math.max(1, Math.ceil(length / apart));
    let gap = 0;
    for (let k = 0; k <= steps; k++) {
      const f = k / steps, y = p[3 * i + 1] + (p[3 * j + 1] - p[3 * i + 1]) * f, x = xi + dx * f + ox, z = zi + dz * f + oz;
      const h = terrainHeight(t, x, z), rise = (sx: number, sz: number) => Math.abs(terrainHeight(t, x + sx * apart, z + sz * apart) - h) / apart;
      gap = Math.max(gap, y - h + error * Math.hypot(1, Math.max(rise(ax, az), rise(-ax, -az)), rise(az, -ax)));
    }
    return gap;
  }

  /**
   * A version is whole: skirts where no neighbour in the block fits. The next block has its own rounding,
   * so all along its sides. error: how far off the neighbours may be, the next block's coarser version too.
   */
  close(error: number) {
    for (let n = 0; n < this.edgeCount; n++) {
      const i = this.edges[2 * n], j = this.edges[2 * n + 1];
      if (this.found[this.edgeAt(j, i)] >= 0) continue;
      let depth = SKIRT;
      // In few steps: neighbouring edges share their lower corners.
      for (const gap = this.gap(i, j, error); depth <= gap; depth *= 2);
      this.skirt(i, j, depth);
    }
    this.edgeCount = 0;
    this.found.fill(-1);
  }

  /** The mesh. The builder is another block's after this, and holds on to no terrain: a map left behind has to go from memory. */
  done(): TerrainBlock {
    const block = {
      x: this.x0, z: this.z0,
      positions: new Float32Array(this.positions.subarray(0, 3 * this.vertices)), normals: new Float32Array(this.normals.subarray(0, 3 * this.vertices)),
      indices: this.indices.slice(0, this.count),
    };
    this.terrain = undefined!;
    idle.push(this);
    return block;
  }
}

/** Whether the side from p to q is on the grid's border, max its last row and column. */
function onBorder(v: Uint16Array, p: number, q: number, max: number) {
  const col = v[2 * p], row = v[2 * p + 1];
  return (col === v[2 * q] && (col === 0 || col === max)) || (row === v[2 * q + 1] && (row === 0 || row === max));
}

/** The file's rounding, m: how closely the exact ground follows it. */
const exactly = (terrain: Terrain) => FLAT + terrain.step;
const lowests = new WeakMap<Terrain, number>();
function lowestOf(terrain: Terrain) {
  let lowest = lowests.get(terrain);
  if (lowest === undefined) {
    lowest = Infinity;
    for (const { heights } of terrain.chunks) for (let k = 0; k < heights.length; k++) if (heights[k] < lowest) lowest = heights[k];
    lowests.set(terrain, lowest);
  }
  return lowest;
}
const largest = new WeakMap<Terrain, number>();
/** The most samples a side that any of its chunks has. */
function largestOf(terrain: Terrain) {
  let size = largest.get(terrain);
  if (size === undefined) largest.set(terrain, size = terrain.chunks.reduce((most, c) => Math.max(most, c.size), 0));
  return size;
}
const across = (terrain: Terrain) => Math.ceil(terrain.count / BLOCK);
/** Block i begun, and its chunks: column and row. */
function begin(terrain: Terrain, i: number) {
  const reach = terrainReach(terrain), bi = i % across(terrain) * BLOCK, bj = Math.floor(i / across(terrain)) * BLOCK, chunks: [number, number][] = [];
  for (let cj = bj; cj < Math.min(terrain.count, bj + BLOCK); cj++) for (let ci = bi; ci < Math.min(terrain.count, bi + BLOCK); ci++) chunks.push([ci, cj]);
  return { builder: Builder.take(terrain, -reach + (bi + BLOCK / 2) * terrain.chunk, -reach + (bj + BLOCK / 2) * terrain.chunk, lowestOf(terrain), chunks.length), chunks };
}

/** The terrain's blocks, in rows from the south-west, west to east. */
export function terrainBlocks(terrain: Terrain): TerrainBlock[] {
  const steps = terrainSteps(terrain);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * terrainBlocks, a chunk at a time: up to a second or two in all on a phone. Then the terrain's heights are those of
 * the triangles drawn, not the file's, up to 2 cm off: what the physics stands on is what is seen, to the millimetre.
 */
export function* terrainSteps(terrain: Terrain): Generator<undefined, TerrainBlock[]> {
  const reach = terrainReach(terrain), exact = exactly(terrain), blocks: TerrainBlock[] = [], stood: Float32Array[] = [];
  for (let i = 0; i < across(terrain) ** 2; i++) {
    const { builder, chunks } = begin(terrain, i);
    for (const [n, [ci, cj]] of chunks.entries()) {
      const mesh = builder.chunk(n, ci, cj, -reach + ci * terrain.chunk, -reach + cj * terrain.chunk, exact, exact);
      const at = cj * terrain.count + ci, { heights, size } = terrain.chunks[at];
      layOnMesh(heights, stood[at] = heights.slice(), size, mesh);
      yield;
    }
    builder.close(FAR_BY[FAR_BY.length - 1]);
    blocks.push(builder.done());
  }
  // Only now: a block's light and skirts are worked out from its neighbours' heights too.
  terrain.chunks.forEach((chunk, i) => { chunk.heights = stood[i]; });
  return blocks;
}

/**
 * Of block i, its coarser versions in one mesh, the coarsest first, placed as the block is. They take
 * several times as long to work out as the exact one: a generator, that yields after each chunk.
 */
export function* farBlock(terrain: Terrain, i: number): Generator<void, TerrainBlock & { versions: FarVersion[] }> {
  const reach = terrainReach(terrain), exact = exactly(terrain), versions: FarVersion[] = [], { builder, chunks } = begin(terrain, i);
  for (const [k, error] of FAR_BY.entries()) {
    const start = builder.indexCount;
    for (const [n, [ci, cj]] of chunks.entries()) {
      builder.chunk(n, ci, cj, -reach + ci * terrain.chunk, -reach + cj * terrain.chunk, error, exact);
      yield;
    }
    builder.close(FAR_BY[Math.max(0, k - 1)]);
    versions.push({ error, start, count: builder.indexCount - start });
  }
  return { ...builder.done(), versions };
}
