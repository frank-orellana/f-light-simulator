// The world's ground around the camera, beyond the map's own: terrain tiles on the world grid
// (core worldTiles.ts, baked by geodata: pnpm world-terrain) fetched as the camera moves, fine
// nearby and coarse far away. Until a tile has loaded, its nearest loaded parent stands in
// (never both, so they do not overlap). Where the map has terrain of its own, it is drawn
// instead: tiles leave out their triangles inside it, and sit a little behind it in depth
// where the two overlap at its edge. Plain colours (land and sea) for now: no photos.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { FieldMap } from '@f-light/core/map';
import { FLAT, rtinFor } from '@f-light/core/rtin';
import { decodeTerrain, terrainReach, type TerrainChunk } from '@f-light/core/terrain';
import { tileName, tileRect, tilesAround, WORLD_TILES, type TileKey } from '@f-light/core/worldTiles';
import { GRASS, SEA, SEA_LEVEL } from './groundMaterial';
import { PLACES_BASE_URL, resolveUrlPath } from '../platform/places';

/** Seconds between choosing tiles: the camera moves little in between. */
const EVERY = 0.5;
/** Tiles kept loaded (shown or not) before the least recently wanted are dropped. */
const KEEP = 160;

interface Loaded { tile: TileKey; mesh?: Mesh; chunk?: TerrainChunk; used: number }

/** A tile's ground as a mesh placed at its centre; triangles inside skip (the map's own terrain) left out. */
function tileMesh(scene: Scene, material: StandardMaterial, map: FieldMap, tile: TileKey, chunk: TerrainChunk, skip: number) {
  const r = tileRect(map.origin!, tile), base = map.origin!.elevation;
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
  const { size, heights } = chunk, max = size - 1;
  const dx = (r.x1 - r.x0) / max, dz = (r.z1 - r.z0) / max;
  const rtin = rtinFor(size);
  const { vertices, triangles } = rtin.mesh(rtin.errors(heights), FLAT + 0.01);
  const h = (col: number, row: number) => heights[Math.min(max, Math.max(0, row)) * size + Math.min(max, Math.max(0, col))];
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = [];
  const add = (x: number, y: number, z: number, col: number, row: number, height: number) => {
    positions.push(x - cx, y, z - cz);
    const sx = (h(col + 1, row) - h(col - 1, row)) / (2 * dx), sz = (h(col, row + 1) - h(col, row - 1)) / (2 * dz);
    const l = Math.hypot(sx, 1, sz);
    normals.push(-sx / l, 1 / l, -sz / l);
    const c = height <= SEA_LEVEL ? SEA : GRASS;
    colors.push(c.r, c.g, c.b, 1);
    return positions.length / 3 - 1;
  };
  for (let v = 0; v < vertices.length; v += 2) {
    const col = vertices[v], row = vertices[v + 1], height = heights[row * size + col];
    add(r.x0 + col * dx, height - base, r.z0 + row * dz, col, row, height);
  }
  const col = (i: number) => vertices[2 * i], row = (i: number) => vertices[2 * i + 1];
  const inside = (i: number) => Math.abs(r.x0 + col(i) * dx) < skip && Math.abs(r.z0 + row(i) * dz) < skip;
  const onBorder = (p: number, q: number) => (col(p) === col(q) && (col(p) === 0 || col(p) === max))
    || (row(p) === row(q) && (row(p) === 0 || row(p) === max));
  // Skirts hang below the tile's edges, deeper on coarser tiles, whose neighbours disagree more.
  const skirt = Math.max(6, dx / 4);
  for (let t = 0; t < triangles.length; t += 3) {
    const a = triangles[t], b = triangles[t + 1], c = triangles[t + 2];
    if (inside(a) && inside(b) && inside(c)) continue;
    // Clockwise seen from above in Babylon's left-handed axes (as in terrain.ts).
    const turn = (col(b) - col(a)) * (row(c) - row(a)) - (row(b) - row(a)) * (col(c) - col(a));
    if (turn > 0) indices.push(a, b, c);
    else indices.push(a, c, b);
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      if (!onBorder(p, q)) continue;
      const lp = add(positions[3 * p] + cx, positions[3 * p + 1] - skirt, positions[3 * p + 2] + cz, col(p), row(p), heights[row(p) * size + col(p)]);
      const lq = add(positions[3 * q] + cx, positions[3 * q + 1] - skirt, positions[3 * q + 2] + cz, col(q), row(q), heights[row(q) * size + col(q)]);
      indices.push(p, lp, q, q, lp, lq, p, q, lp, q, lq, lp);
    }
  }
  const mesh = new Mesh(`world ${tileName(tile)}`, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.colors = colors;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.position.set(cx, 0, cz);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

export function createWorldTerrain(scene: Scene) {
  const material = new StandardMaterial('worldGround', scene);
  material.diffuseColor = Color3.White(); // the vertices' colours
  material.specularColor = Color3.Black();
  material.zOffset = 2; // behind the map's own ground where they overlap
  const loaded = new Map<string, Loaded>();
  let map: FieldMap | undefined, skip = 0, wait = 0, clock = 0, enabled = true;

  const parent = (t: TileKey): TileKey => ({ z: t.z - 1, x: t.x >> 1, y: t.y >> 1 });

  async function fetchTile(name: string): Promise<ArrayBuffer> {
    const local = await fetch(`tiles/terrain/${name}.bin`);
    if (local.ok) return local.arrayBuffer();
    if (PLACES_BASE_URL) {
      const remote = await fetch(resolveUrlPath(PLACES_BASE_URL, `tiles/terrain/${name}.bin`));
      if (remote.ok) return remote.arrayBuffer();
    }
    throw new Error(String(local.status));
  }

  function load(tile: TileKey) {
    const name = tileName(tile), forMap = map!;
    const entry: Loaded = { tile, used: clock };
    loaded.set(name, entry);
    fetchTile(name)
      .then((buffer) => {
        if (map !== forMap || loaded.get(name) !== entry) return; // moved on meanwhile
        entry.chunk = decodeTerrain(buffer).chunks[0];
        entry.mesh = tileMesh(scene, material, forMap, tile, entry.chunk, skip);
        entry.mesh.setEnabled(false);
      })
      .catch(() => { /* not baked here: its parents stand in */ });
  }

  /** Shows a tile or not, to the eye and to the physics (FieldMap.world). */
  function show(entry: Loaded, on: boolean) {
    const visible = on && enabled;
    if (!entry.mesh || entry.mesh.isEnabled(false) === visible) return;
    entry.mesh.setEnabled(visible);
    if (visible) map?.world?.show(entry.tile, entry.chunk!);
    else map?.world?.hide(entry.tile);
  }

  function drop(name: string) {
    const entry = loaded.get(name);
    if (entry) show(entry, false);
    entry?.mesh?.dispose();
    loaded.delete(name);
  }

  return {
    /** The map whose surroundings to draw; none without a place on Earth (an invented map). */
    setMap(next: FieldMap | undefined) {
      if (next === map) return;
      for (const name of [...loaded.keys()]) drop(name);
      map = next?.origin ? next : undefined;
      skip = map?.terrain ? terrainReach(map.terrain) : 0;
      wait = 0;
    },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      wait = 0;
      if (!on) for (const entry of loaded.values()) show(entry, false);
    },
    /** Each frame: the camera at x, z (map frame), height m above the map's origin. */
    update(dt: number, x: number, z: number, height: number) {
      if (!map || !enabled) return;
      clock += dt;
      if ((wait -= dt) > 0) return;
      wait = EVERY;
      const wanted = tilesAround(map.origin!, x, z, Math.max(0, height), WORLD_TILES);
      // Each wanted tile, or the nearest loaded parent standing in for it.
      const shown = new Map<string, Mesh>();
      for (const tile of wanted) {
        // The tile and its parents: the coarsest are there first, to stand in for the rest.
        for (let t = tile; t.z >= WORLD_TILES.minZoom; t = parent(t)) if (!loaded.has(tileName(t))) load(t);
        for (let t = tile; t.z >= WORLD_TILES.minZoom; t = parent(t)) {
          const entry = loaded.get(tileName(t));
          if (!entry) continue;
          entry.used = clock;
          if (entry.mesh) {
            shown.set(tileName(t), entry.mesh);
            break;
          }
        }
      }
      // A parent standing in hides its children, so the two never overlap.
      for (const name of [...shown.keys()]) {
        let t = loaded.get(name)!.tile;
        while (t.z > WORLD_TILES.minZoom) {
          t = parent(t);
          if (shown.has(tileName(t))) {
            shown.delete(name);
            break;
          }
        }
      }
      for (const [name, entry] of loaded) show(entry, shown.has(name));
      if (loaded.size > KEEP) {
        const old = [...loaded.entries()].filter(([name]) => !shown.has(name)).sort((a, b) => a[1].used - b[1].used);
        for (const [name] of old.slice(0, loaded.size - KEEP)) drop(name);
      }
    },
    dispose() {
      for (const name of [...loaded.keys()]) drop(name);
      material.dispose();
    },
  };
}
