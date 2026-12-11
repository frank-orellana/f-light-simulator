// Developers' tree viewer (pnpm dev, then /trees.html): a species' levels of detail side by
// side, LOD0, LOD1 and the impostor, each a tree 15 m tall, lit and shadowed as in the game,
// with an orbit camera. To tune the models made by tools/models/trees.py (docs/TREES.md).
// Not for players: its text is not translated, and it is not in the build.
//   ?species=oak  &season=summer|autumn  &alpha=<rad>&beta=<rad>&radius=<m> (camera)
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import { registerBuiltInLoaders } from '@babylonjs/loaders/dynamic';
import type { FieldMap } from '@f-light/core/map';
import { createSun } from '../render/sun';
import { levelMeshes, loadSpecies } from '../render/vegetation';

registerBuiltInLoaders();
const params = new URLSearchParams(location.search);
const number = (name: string, fallback: number) => Number(params.get(name) ?? fallback);
const species = params.get('species') ?? 'oak';
const autumn = params.get('season') === 'autumn';
const HEIGHT = 15, SPACING = 22;

const canvas = document.getElementById('view') as HTMLCanvasElement;
const engine = new Engine(canvas, true, { useLargeWorldRendering: true });
const scene = new Scene(engine);
(window as unknown as { scene: Scene }).scene = scene; // for poking at from the console
scene.clearColor = new Color4(0.55, 0.72, 0.92, 1);

const camera = new ArcRotateCamera('orbit', number('alpha', -Math.PI / 2), number('beta', 1.35), number('radius', 70), new Vector3(0, HEIGHT * 0.5, 0), scene);
camera.minZ = 0.1;
camera.attachControl(canvas, true);

const sun = createSun(scene);
sun.place({} as FieldMap, autumn ? 'autumn' : 'summer');
const ground = MeshBuilder.CreateGround('ground', { width: 400, height: 400 }, scene);
const grass = new StandardMaterial('grass', scene);
grass.diffuseColor = new Color3(0.25, 0.45, 0.2);
grass.specularColor = Color3.Black();
ground.material = grass;
ground.receiveShadows = true;

const label = document.createElement('div');
label.style.cssText = 'position:fixed;left:8px;top:8px;font:13px monospace;color:#fff;background:#0008;padding:4px 8px;';
document.body.appendChild(label);

const loaded = await loadSpecies(scene, species);
const levels = levelMeshes(scene, loaded);
// An oak's summer green, or a russet autumn, as field.ts tints them.
const tint = autumn ? [0.46, 0.27, 0.1, 1] : [0.24, 0.36, 0.13, 1];
levels.forEach((mesh, i) => {
  const at = Matrix.Compose(new Vector3(HEIGHT, HEIGHT, HEIGHT), Quaternion.Identity(), new Vector3((i - 1) * SPACING, 0, 0));
  mesh.thinInstanceSetBuffer('matrix', new Float32Array(at.m), 16, true);
  mesh.thinInstanceSetBuffer('tint', new Float32Array(tint), 4, true);
  mesh.thinInstanceRefreshBoundingInfo();
  mesh.receiveShadows = false; // as in the game: see vegetation.ts
});
const { triangles, grid } = loaded.info;
label.textContent = `${species}: LOD0 ${triangles.lod0} tris | LOD1 ${triangles.lod1} tris | impostor ${grid}x${grid} views`;

engine.runRenderLoop(() => {
  sun.update('all', [], levels.slice(0, 2), levels, camera.target); // the impostor casts none in the game either
  scene.render();
});
window.addEventListener('resize', () => engine.resize());
