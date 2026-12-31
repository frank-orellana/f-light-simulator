// Developers' tree viewer (pnpm dev, then /trees.html): every kind of the game's trees in its levels of
// detail, a row each: the near model, billboards and the impostor, each a tree 15 m tall, lit and
// shadowed as in the game, with an orbit camera. To tune a set of trees (docs/TREES.md).
// Not for players: its text is not translated, and it is not in the build.
//   ?solids=1 (what the physics makes solid, in red over the near trees)
//   ?tree_set=<set> (another set of trees, with its own solids; old-trees: those the game had before)
//   ?season=summer|autumn  &alpha=<rad>&beta=<rad>&radius=<m> (camera)
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import { registerBuiltInLoaders } from '@babylonjs/loaders/dynamic';
import type { FieldMap } from '@f-light/core/map';
import { treeSolids, type TreeSolids } from '@f-light/core/trees';
import { treeFolder } from './treeSet';
import { receiveShade } from '../render/sceneryShade';
import { createSun } from '../render/sun';
import { loadTrees, modelMeshes, treeMeshes } from '../render/vegetation';

registerBuiltInLoaders();
const params = new URLSearchParams(location.search);
const number = (name: string, fallback: number) => Number(params.get(name) ?? fallback);
const autumn = params.get('season') === 'autumn';
const HEIGHT = 15, SPACING = 22;

const canvas = document.getElementById('view') as HTMLCanvasElement;
const engine = new Engine(canvas, true, { useLargeWorldRendering: true });
const scene = new Scene(engine);
(window as unknown as { scene: Scene }).scene = scene; // for poking at from the console
scene.clearColor = new Color4(0.55, 0.72, 0.92, 1);

const camera = new ArcRotateCamera('orbit', number('alpha', -Math.PI / 2), number('beta', 1.35), number('radius', 110), new Vector3(0, HEIGHT * 0.5, 0), scene);
camera.minZ = 0.1;
camera.attachControl(canvas, true);

const sun = createSun(scene);
sun.place({} as FieldMap, autumn ? 'autumn' : 'summer');
const ground = MeshBuilder.CreateGround('ground', { width: 400, height: 400 }, scene);
const grass = new StandardMaterial('grass', scene);
grass.diffuseColor = new Color3(0.25, 0.45, 0.2);
grass.specularColor = Color3.Black();
ground.material = grass;
receiveShade(grass, false);
ground.receiveShadows = true;

const label = document.createElement('div');
label.style.cssText = 'position:fixed;left:8px;top:8px;font:13px monospace;color:#fff;background:#0008;padding:4px 8px;';
document.body.appendChild(label);

const trees = await loadTrees(scene).catch((e: unknown) => {
  label.textContent = String(e);
  throw e;
});
const row = (k: number) => (k - (trees.info.kinds.length - 1) / 2) * SPACING;
const meshes = treeMeshes(scene, trees);
// An oak's summer green, or a russet autumn, as field.ts tints them; the kind in w.
const tint = autumn ? [0.46, 0.27, 0.1] : [0.24, 0.36, 0.13];
const near = trees.models ? modelMeshes(scene, trees, trees.models, false) : trees.info.kinds.map((_, k) => [meshes.trunks, meshes.clusters, meshes.cores].flatMap((parts) => parts[k] ?? []));
const columns = [near, meshes.billboards.map((mesh) => [mesh]), trees.info.kinds.map(() => [meshes.impostor])];
const placed = new Map<Mesh, { at: number[]; tint: number[] }>();
columns.forEach((kinds, column) => kinds.forEach((parts, k) => parts.forEach((mesh) => {
  const at = Matrix.Compose(new Vector3(HEIGHT, HEIGHT / trees.info.heights[k], HEIGHT), Quaternion.Identity(),
    new Vector3((column - 1) * SPACING, 0, row(k)));
  const p = placed.get(mesh) ?? placed.set(mesh, { at: [], tint: [] }).get(mesh)!;
  p.at.push(...at.m);
  p.tint.push(...tint, k);
})));
for (const [mesh, { at, tint: tints }] of placed) {
  mesh.thinInstanceSetBuffer('matrix', new Float32Array(at), 16, true);
  mesh.thinInstanceSetBuffer('tint', new Float32Array(tints), 4, true);
  mesh.thinInstanceRefreshBoundingInfo();
  mesh.receiveShadows = false; // as in the game: see vegetation.ts
}
if (params.get('solids')) {
  const red = new StandardMaterial('solids', scene);
  red.emissiveColor = Color3.Red();
  red.disableLighting = red.wireframe = true;
  // The game's own trees' are core's, which the physics reads.
  const own = treeFolder() === 'trees' ? undefined : await fetch(`${treeFolder()}/solids.json`).then((r) => r.json() as Promise<TreeSolids>);
  trees.info.kinds.forEach((kind, k) => {
    const foot = new Vector3(-SPACING, 0, row(k)), tall = HEIGHT / trees.info.heights[k];
    const at = (p: number[]) => new Vector3(p[0] * HEIGHT, p[1] * tall, p[2] * HEIGHT).add(foot);
    const { leaves, wood } = own ? own.kinds[kind] : treeSolids(kind);
    for (const ball of leaves) {
      const mesh = MeshBuilder.CreateSphere('solid', { diameter: 2 * ball[3] * tall, segments: 4 }, scene);
      mesh.position = at(ball);
      mesh.material = red;
    }
    for (const w of wood) {
      MeshBuilder.CreateTube('solid', {
        path: [at(w), at(w.slice(4))], radiusFunction: (i) => w[i ? 7 : 3] * HEIGHT, tessellation: 6,
      }, scene).material = red;
    }
  });
}
const casting = { casters: () => ({ trees: meshes.billboards, buildings: [] }), version: 0 }; // only the billboards cast in the game
const triangles = near.map((parts) => parts.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3, 0)).join('/');
label.textContent = `kinds ${trees.info.kinds.join('/')} (front to back) | near ${triangles} tris | billboards 12 tris | impostor 2`;

const aircraft = [MeshBuilder.CreateBox('aircraft', { size: 0.01 }, scene)]; // without one Babylon leaves all shadows out
engine.runRenderLoop(() => {
  sun.update('all', false, aircraft, camera.target, casting, camera.target, () => 0);
  scene.render();
});
window.addEventListener('resize', () => engine.resize());
