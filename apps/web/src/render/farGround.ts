// Ground has coarser versions of itself, for when it is so far away that nobody can tell. They are made when
// a camera first is that far from it, after all else there is to build: at the start they cost as much
// time again as the ground itself, most of it beside the aircraft, where they are of no use (docs/PERFORMANCE.md).
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { FarVersion } from '@f-light/core/terrainMesh';
import type { Hooks } from './batch';
import type { BuildQueue } from './buildQueue';

/** A version is drawn only where it is off by less than this many pixels of the screen, at the camera's zoom. */
const FAR_PIXELS = 0.8;

/** The corners and triangles of a mesh, from its place; uvs and colors as the mesh has them or not. Only to read (ArrayLike): a mesh may have them already. */
export type GroundPart = Readonly<Record<'positions' | 'normals' | 'indices', ArrayLike<number>> & Partial<Record<'uvs' | 'colors', ArrayLike<number>>>>;
/** The coarser versions, in one part with corners of their own, the coarsest first. */
export type FarPart = GroundPart & { versions: readonly FarVersion[] };
/** A version, and the mesh whose indices it is in. */
export type KeptVersion = FarVersion & { mesh: Mesh };

/** Puts the part into the mesh, with the kinds of data that it has. The mesh keeps these very arrays: Babylon's types ask for ones to write to, but only updates write, and ground gets none. */
export function fillGround(mesh: Mesh, part: GroundPart) {
  const data = new VertexData();
  data.positions = part.positions as Float32Array;
  data.normals = part.normals as Float32Array;
  if (part.uvs) data.uvs = part.uvs as Float32Array;
  if (part.colors) data.colors = part.colors as Float32Array;
  data.indices = part.indices as Uint32Array;
  data.applyToMesh(mesh);
}

function joined(a: ArrayLike<number>, b: ArrayLike<number>) {
  const all = new Float32Array(a.length + b.length);
  all.set(a);
  all.set(b, a.length);
  return all;
}

/** Adds the versions after the mesh's own, exact ground, which stays its first and only part for all but a batch. */
function join(mesh: Mesh, far: FarPart) {
  const corners = mesh.getTotalVertices(), own = mesh.getIndices()!, count = own.length, { x, y, z } = mesh.position;
  const indices = new Uint32Array(count + far.indices.length);
  indices.set(own);
  for (let i = 0; i < far.indices.length; i++) indices[count + i] = far.indices[i] + corners;
  const kind = (name: string, more?: ArrayLike<number>) => (more ? joined(mesh.getVerticesData(name)!, more) : undefined);
  fillGround(mesh, {
    positions: kind(VertexBuffer.PositionKind, far.positions)!, normals: kind(VertexBuffer.NormalKind, far.normals)!,
    uvs: kind(VertexBuffer.UVKind, far.uvs), colors: kind(VertexBuffer.ColorKind, far.colors), indices,
  });
  mesh.position.set(x, y, z);
  mesh.getBoundingInfo().update(mesh.getWorldMatrix()); // it is frozen, and its new box where the scene's middle is
  mesh.subMeshes[0].indexCount = count;
  return far.versions.map((v) => ({ ...v, start: v.start + count, mesh }));
}

/**
 * Picks for a camera the first version that will do, the coarsest first; none: the mesh's own ground.
 * finest: how far off the last one is, m; make: makes them; keep: puts them in a mesh, this one if not told otherwise. The mesh has its place already.
 */
export function pickFar(mesh: Mesh, finest: number, builds: BuildQueue | undefined, make?: () => Generator<void, FarPart>, keep: (mesh: Mesh, far: FarPart) => KeptVersion[] = join): Hooks['pick'] {
  if (!builds) return undefined;
  const engine = mesh.getScene().getEngine();
  const box = mesh.getBoundingInfo().boundingBox, low = box.minimumWorld.clone(), high = box.maximumWorld.clone();
  let versions: readonly KeptVersion[] | undefined;
  return (camera, out) => {
    const { x, y, z } = camera.globalPosition;
    const dx = Math.max(0, low.x - x, x - high.x), dy = Math.max(0, low.y - y, y - high.y), dz = Math.max(0, low.z - z, z - high.z);
    const away = Math.sqrt(dx * dx + dy * dy + dz * dz); // not Math.hypot: it makes garbage, and this runs for each mesh and camera
    /** What a version may be off by from here, m. */
    const most = away * FAR_PIXELS * 2 * Math.tan(camera.fov / 2) / engine.getRenderHeight();
    if (!versions) {
      if (!make || finest >= most) return;
      const steps = make;
      make = undefined; // once, and what it holds on to is let go
      builds.addLast(mesh, function* () {
        if (mesh.isDisposed()) return;
        const far = yield* steps();
        if (!mesh.isDisposed()) versions = keep(mesh, far);
      });
      return;
    }
    for (const { error, start, count, mesh: kept } of versions) {
      if (error >= most) continue;
      out.start = start;
      out.count = count;
      out.mesh = kept;
      return;
    }
  };
}
