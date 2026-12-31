// Far from a map's origin (San Francisco's Yerba Buena: 21 km) what is near the camera stays as still as near it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { PerformanceConfigurator } from '@babylonjs/core/Engines/performanceConfigurator.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { FloatingOriginCurrentScene, OverrideMatrixFunctions } from '@babylonjs/core/Materials/floatingOriginMatrixOverrides.js';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Scene } from '@babylonjs/core/scene.js';

/** The engines the game makes: their options, as written. The first of a visit decides the precision of the matrices that Babylon keeps for all of them. */
const engines = globSync('../src/**/*.ts', { cwd: import.meta.dirname }).flatMap((file) =>
  [...readFileSync(new URL(file.replaceAll('\\', '/'), import.meta.url), 'utf8').matchAll(/new (?:Flight)?Engine\([\s\S]*?\);/g)].map(([made]) => ({ file, precise: /use(HighPrecisionMatrix|LargeWorldRendering): true/.test(made) })));

/** How far a part half a metre before the eye wanders there, m, as both roll slowly over the ground: by the matrices that shaders are given. */
function wanders(far: number) {
  const engine = new NullEngine({ renderWidth: 800, renderHeight: 600, textureSize: 512, useHighPrecisionMatrix: true } as never), scene = new Scene(engine, { useFloatingOrigin: true });
  const camera = new FreeCamera('eye', Vector3.Zero(), scene), seen: Vector3[] = [];
  OverrideMatrixFunctions();
  FloatingOriginCurrentScene.getScene = () => scene as never;
  for (let i = 0; i < 100; i++) {
    camera.position.set(735.5 + i * 0.00064, 49.8, far - i * 0.0001);
    camera.rotation.set(0.02, 4.9, 0.01);
    scene.activeCamera = camera;
    scene.setTransformMatrix(camera.getViewMatrix(true), camera.getProjectionMatrix(true));
    const at = camera.position.add(camera.getDirection(new Vector3(0.05, -0.1, 0.5))), world = Matrix.Translation(at.x, at.y, at.z);
    Effect.prototype.setMatrix.call({ _setMatrixOverride: (_: string, m: Matrix) => seen.push(Vector3.TransformCoordinates(Vector3.Zero(), m)) } as never, 'worldViewProjection', world.multiply(scene.getTransformMatrix()) as never);
  }
  return Math.max(...seen.map((p) => Math.hypot(p.x - seen[0].x, p.y - seen[0].y))) * 0.5;
}

test('a cockpit 21 km from the origin does not shake, after the menu has shown the aircraft', () => {
  assert.ok(engines.length >= 2, 'the preview and the game make an engine each');
  for (const { file, precise } of engines) assert.ok(precise, `${file}: an engine without 64-bit matrices takes them from the game's`);
  PerformanceConfigurator.SetMatrixPrecision(true); // as an engine does with that option (NullEngine's own comes too late)
  const far = wanders(21_027.5);
  assert.ok(far < 1e-5, `${far} m`);
});
