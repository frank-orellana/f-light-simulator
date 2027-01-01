// A world tile's ground as a mesh, for the renderer (worldTerrain.ts): the corners and triangles of its grid
// (rtin.ts), with skirts below its edges and the tunnels' ways cut out. It is built as one flies, so it makes
// next to no garbage: the lists it works in are kept for the next tile, and what it gives has its exact size.
// Positions are from the tile's middle; clockwise seen from above, Babylon's front.
import type { GridMesh } from './rtin.ts';
import { cutGround, type Bore } from './tunnels.ts';
import type { TileRect } from './worldTiles.ts';

type Colour = readonly number[];

/** A tile's ground: its heights, and what is made of them. */
export interface GridGround {
  /** Where it is, m. */
  rect: TileRect;
  /** Heights a side, rows from the south, and the heights over the sea; what is drawn is them less base. */
  size: number;
  heights: ArrayLike<number>;
  base: number;
  /** How far the strips below its edges hang, m. */
  skirt: number;
  /** Triangles all within so many metres of the map's middle, along x and z, are left out; 0: none. */
  skip: number;
  /** red, green and blue, by whether these heights are at the sea's or above. */
  colour: { heights: ArrayLike<number>; sea: number; below: Colour; above: Colour };
}

/** What a mesh is made of, in typed arrays of its own. Only to read (ArrayLike), or to hand over whole (buffer): the mesh goes on using them. */
export type GroundData = Readonly<Record<'positions' | 'normals' | 'uvs' | 'colors' | 'indices', ArrayLike<number> & { readonly buffer: ArrayBuffer }>>;

/** The most indices a triangle adds: itself, and a skirt of two under each side. */
const MOST = 21;
/** Whose a corner is: the ground's, or a skirt's upper or lower edge's. */
const GROUND = 0, TOP = 1, FOOT = 2;
const grown = (list: Float64Array, length: number) => { const more = new Float64Array(length); more.set(list); return more; };

/** Those not in use: a tile and another's far versions may be under way at once. */
const idle: GroundBuilder[] = [];

export class GroundBuilder {
  // Doubles, as a tunnel's cuts are worked out from them; rounded once, at the end.
  private positions = new Float64Array(3 * 4096);
  private normals = new Float64Array(3 * 4096);
  private uvs = new Float64Array(2 * 4096);
  private colors = new Float64Array(4 * 4096);
  private indices = new Uint32Array(3 * 8192);
  private corners = 0;
  private count = 0;
  /** The corners made, by grid point; those of the skirts' upper edges after all of the ground's, and then those of their lower. */
  private made = new Int32Array(0);
  private ground!: GridGround;

  /** One to build this ground with. Should its tile go before done(), it is simply let go. */
  static take(ground: GridGround): GroundBuilder {
    const builder = idle.pop() ?? new GroundBuilder(), points = 3 * ground.size ** 2;
    builder.ground = ground;
    builder.corners = builder.count = 0;
    if (builder.made.length < points) builder.made = new Int32Array(points);
    builder.made.fill(-1);
    return builder;
  }

  /** How many indices there are so far. */
  get indexCount() { return this.count; }

  /** Adds the grid's triangles whose first indices are from `from` up to `to`. Corners are shared with those added before. */
  add({ vertices: v, triangles }: GridMesh, from = 0, to = triangles.length) {
    const { rect: { x0, z0, x1, z1 }, size, skip } = this.ground, max = size - 1, dx = (x1 - x0) / max, dz = (z1 - z0) / max;
    const inside = (i: number) => Math.abs(x0 + v[2 * i] * dx) < skip && Math.abs(z0 + v[2 * i + 1] * dz) < skip;
    for (let t = from; t < Math.min(to, triangles.length); t += 3) {
      const a = triangles[t];
      let b = triangles[t + 1], c = triangles[t + 2];
      if (inside(a) && inside(b) && inside(c)) continue;
      const ax = v[2 * a], ay = v[2 * a + 1];
      if ((v[2 * b] - ax) * (v[2 * c + 1] - ay) - (v[2 * b + 1] - ay) * (v[2 * c] - ax) <= 0) { const other = b; b = c; c = other; }
      if (this.count + MOST > this.indices.length) { const more = new Uint32Array(2 * this.indices.length); more.set(this.indices); this.indices = more; }
      this.indices[this.count++] = this.corner(v[2 * a], v[2 * a + 1], GROUND);
      this.indices[this.count++] = this.corner(v[2 * b], v[2 * b + 1], GROUND);
      this.indices[this.count++] = this.corner(v[2 * c], v[2 * c + 1], GROUND);
      this.edge(v, a, b, max);
      this.edge(v, b, c, max);
      this.edge(v, c, a, max);
    }
  }

  /** A skirt under the side from p to q, if it is on the tile's border: seen from outside only, as from inside its own ground hides it. */
  private edge(v: Uint16Array, p: number, q: number, max: number) {
    const px = v[2 * p], py = v[2 * p + 1], qx = v[2 * q], qy = v[2 * q + 1];
    if (!((px === qx && (px === 0 || px === max)) || (py === qy && (py === 0 || py === max)))) return;
    const top = this.corner(px, py, TOP), under = this.corner(px, py, FOOT), next = this.corner(qx, qy, TOP), { indices } = this;
    indices[this.count++] = top;
    indices[this.count++] = under;
    indices[this.count++] = next;
    indices[this.count++] = next;
    indices[this.count++] = under;
    indices[this.count++] = this.corner(qx, qy, FOOT);
  }

  /** A grid point's height as drawn, that of the nearest on the tile for one beside it. */
  private heightAt(col: number, row: number) {
    const { size, heights, base } = this.ground, max = size - 1;
    return heights[(row < 0 ? 0 : row > max ? max : row) * size + (col < 0 ? 0 : col > max ? max : col)] - base;
  }

  /** The corner at a grid point, of the ground or of a skirt: made once. */
  private corner(col: number, row: number, of: 0 | 1 | 2) {
    const { rect: { x0, z0, x1, z1 }, size, skirt, colour } = this.ground, at = row * size + col, key = of * size * size + at;
    if (this.made[key] >= 0) return this.made[key];
    const n = this.corners++, max = size - 1, dx = (x1 - x0) / max, dz = (z1 - z0) / max;
    this.room(this.corners);
    const { positions, normals, uvs, colors } = this;
    positions[3 * n] = col * dx - ((x0 + x1) / 2 - x0);
    positions[3 * n + 1] = this.heightAt(col, row) - (of === FOOT ? skirt : 0);
    positions[3 * n + 2] = row * dz - ((z0 + z1) / 2 - z0);
    const east = (this.heightAt(col + 1, row) - this.heightAt(col - 1, row)) / (2 * dx), north = (this.heightAt(col, row + 1) - this.heightAt(col, row - 1)) / (2 * dz);
    // not Math.hypot: it makes garbage. A skirt's is half as long, by which the game knows it (groundDetail.ts, groundOffset.ts).
    const long = Math.sqrt(east * east + 1 + north * north) * (of === GROUND ? 1 : 2);
    normals[3 * n] = -east / long;
    normals[3 * n + 1] = 1 / long;
    normals[3 * n + 2] = -north / long;
    // West to east (u 0..1), south to north (v 0..1 with invertY = true).
    uvs[2 * n] = col / max;
    uvs[2 * n + 1] = row / max;
    const c = colour.heights[at] <= colour.sea ? colour.below : colour.above;
    colors[4 * n] = c[0];
    colors[4 * n + 1] = c[1];
    colors[4 * n + 2] = c[2];
    colors[4 * n + 3] = 1;
    return this.made[key] = n;
  }

  /** Makes room for so many corners. */
  private room(corners: number) {
    if (3 * corners <= this.positions.length) return;
    const most = Math.max(corners, 2 * this.positions.length / 3);
    this.positions = grown(this.positions, 3 * most);
    this.normals = grown(this.normals, 3 * most);
    this.uvs = grown(this.uvs, 2 * most);
    this.colors = grown(this.colors, 4 * most);
  }

  /** Cuts the tunnels' ways out of the triangles added since there were `start` indices. Few tiles have one, so in plain lists. */
  cut(start: number, bores: readonly Bore[]) {
    if (!bores.length) return;
    const { rect: { x0, z0, x1, z1 } } = this.ground, list = (all: Float64Array, size: number) => ({ data: Array.from(all.subarray(0, size * this.corners)), size });
    const kinds = [list(this.positions, 3), list(this.normals, 3), list(this.uvs, 2), list(this.colors, 4)];
    const kept = cutGround(bores, (x0 + x1) / 2, (z0 + z1) / 2, kinds, Array.from(this.indices.subarray(start, this.count)));
    if (!kept) return;
    this.corners = kinds[0].data.length / 3;
    this.room(this.corners);
    [this.positions, this.normals, this.uvs, this.colors].forEach((all, i) => { all.set(kinds[i].data); });
    this.count = start + kept.length;
    if (this.count > this.indices.length) { const more = new Uint32Array(2 * this.count); more.set(this.indices); this.indices = more; }
    this.indices.set(kept, start);
  }

  /** The mesh. The builder is another tile's after this. */
  done(): GroundData {
    const { corners, count } = this, data = {
      positions: new Float32Array(this.positions.subarray(0, 3 * corners)), normals: new Float32Array(this.normals.subarray(0, 3 * corners)),
      uvs: new Float32Array(this.uvs.subarray(0, 2 * corners)), colors: new Float32Array(this.colors.subarray(0, 4 * corners)),
      indices: this.indices.slice(0, count),
    };
    idle.push(this);
    return data;
  }
}
