// The ground from a map's terrain file (core terrain.ts): each chunk's grid meshed with as
// few triangles as keep it exact (core rtin.ts; the file's grids are already those meshes),
// in blocks of chunks, one draw call each, so cameras skip the blocks out of sight. Normals
// come from the terrain itself, so the light has no seams between chunks; skirts hang from
// chunk edges, where a finer chunk meets a coarser one, so no crack shows the sky through.
import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { FLAT, rtinFor } from '@f-light/core/rtin';
import { terrainHeight, terrainReach, type Terrain } from '@f-light/core/terrain';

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
  /** lowest: the terrain's lowest height (SHALLOW_SKIRT). */
  constructor(private readonly terrain: Terrain, private readonly x0: number, private readonly z0: number, private readonly lowest: number) {}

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
    const { vertices, triangles } = rtin.mesh(rtin.errors(heights), tolerance);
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
      const a = triangles[t], b = triangles[t + 1], c = triangles[t + 2];
      // Columns run east (x), rows north (z): counter-clockwise in the grid is clockwise
      // seen from above in the scene's left-handed axes, Babylon's front.
      const turn = (col(b) - col(a)) * (row(c) - row(a)) - (row(b) - row(a)) * (col(c) - col(a));
      if (turn > 0) this.indices.push(first + a, first + b, first + c);
      else this.indices.push(first + a, first + c, first + b);
      for (const [p, q] of [[a, b], [b, c], [c, a]]) if (onBorder(p, q)) this.skirt(first + p, first + q, spacing);
    }
  }

  /**
   * A skirt below the edge between vertices i and j, both faces: seen from either side. Shallow
   * where the whole edge is at the terrain's lowest: the mesh's edges are straight, and no
   * vertex of a neighbour is lower.
   */
  private skirt(i: number, j: number, spacing: number) {
    const p = this.positions;
    const low = (k: number) => p[3 * k + 1] <= this.lowest + 1e-3;
    const depth = low(i) && low(j) ? SHALLOW_SKIRT : SKIRT;
    const li = this.vertex(p[3 * i] + this.x0, p[3 * i + 1] - depth, p[3 * i + 2] + this.z0, spacing);
    const lj = this.vertex(p[3 * j] + this.x0, p[3 * j + 1] - depth, p[3 * j + 2] + this.z0, spacing);
    this.indices.push(i, li, j, j, li, lj, i, j, li, j, lj, li);
  }

  mesh(name: string, scene: Scene, material: Material) {
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.indices = this.indices;
    data.applyToMesh(mesh);
    mesh.position.set(this.x0, 0, this.z0);
    mesh.material = material;
    return mesh;
  }
}

export function terrainMeshes(scene: Scene, terrain: Terrain, material: Material): Mesh[] {
  const reach = terrainReach(terrain), meshes: Mesh[] = [];
  const tolerance = FLAT + terrain.step; // the file's rounding
  let lowest = Infinity;
  for (const { heights } of terrain.chunks) for (const h of heights) if (h < lowest) lowest = h;
  for (let bj = 0; bj < terrain.count; bj += BLOCK) {
    for (let bi = 0; bi < terrain.count; bi += BLOCK) {
      const block = new Builder(terrain, -reach + (bi + BLOCK / 2) * terrain.chunk, -reach + (bj + BLOCK / 2) * terrain.chunk, lowest);
      for (let cj = bj; cj < Math.min(terrain.count, bj + BLOCK); cj++) {
        for (let ci = bi; ci < Math.min(terrain.count, bi + BLOCK); ci++) {
          block.chunk(ci, cj, -reach + ci * terrain.chunk, -reach + cj * terrain.chunk, tolerance);
        }
      }
      meshes.push(block.mesh(`terrain${bi / BLOCK},${bj / BLOCK}`, scene, material));
    }
  }
  return meshes;
}
