// The near plane of a drone's FPV camera (render/cameras.ts): as far out as what is near lets it, as with 1 cm far
// hills have holes, and never past something solid, which would be cut open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import type { Camera } from '@babylonjs/core/Cameras/camera.js';
import { Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';
import { findAircraft } from '@f-light/core/aircraft';

type State = { crashed?: boolean; landed?: boolean; headset?: boolean };

/** The near plane with the lens this high over flat ground, and a wall this far ahead of it. */
async function near(...args: Parameters<typeof standing>) {
  return (await standing(...args)).camera.minZ;
}

async function standing(aircraft: string, height: number, { crashed = false, landed = false, headset = false }: State, wall = Infinity) {
  const js = transformSync(readFileSync(new URL('../src/render/cameras.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
  const modules = new Map<string, unknown>();
  for (const [, id] of js.matchAll(/require\("([^"]+)"\)/g)) modules.set(id, await import(id.startsWith('@babylonjs') ? `${id}.js` : id));
  const module: { exports: { createCameraRig?: (...args: unknown[]) => { camera: Camera; update(...args: unknown[]): void } } } = { exports: {} };
  runInNewContext(js, { module, require: (id: string) => modules.get(id) });
  const scene = new Scene(new NullEngine()), plane = new TransformNode('plane', scene);
  plane.rotationQuaternion = Quaternion.Identity();
  const look = findAircraft(aircraft)!.flight!.look;
  let lens = 0;
  const ground = { y: 0, looks: 0 };
  const solid = (_x: number, y: number, z: number) => { ground.looks++; return y < ground.y || z > lens + wall; };
  const { camera, update } = module.exports.createCameraRig!(scene, plane, () => look, 'camera', () => 0, solid);
  const frame = () => update('cockpit', 1 / 60, { ground: 1, cockpit: look.cockpit.fpv!.fov, chase: 1 }, crashed, undefined, 0, landed, headset);
  plane.position.y = 10;
  frame();
  plane.position.y += height - camera.position.y;
  lens = camera.position.z;
  frame();
  return { camera, plane, ground, frame };
}

test('landed, it stays out as far as the ground below lets it', async () => {
  assert.equal(await near('racer', 0.059, { landed: true }), 0.05);
  const whoop = await near('whoop', 0.019, { landed: true });
  assert.ok(whoop > 0.015 && whoop < 0.03, `whoop ${whoop}`);
});

test('crashed, a wall or the ground at the lens is not cut open', async () => {
  assert.equal(await near('racer', 0.059, { crashed: true }), 0.05);
  const wall = await near('racer', 0.059, { crashed: true }, 0.03);
  assert.ok(wall >= 0.01 && wall < 0.03, `wall ${wall}`);
  assert.equal(await near('racer', 0.004, { crashed: true }), 0.01);
});

test('in a headset, which looks aside, it keeps to 1 cm on the ground', async () => {
  assert.equal(await near('racer', 0.059, { landed: true, headset: true }), 0.01);
});

test('standing still, the world is not asked every frame, but again once it moves or something may have loaded', async () => {
  const { camera, plane, ground, frame } = await standing('racer', 0.059, { landed: true });
  ground.looks = 0;
  for (let i = 0; i < 20; i++) frame();
  assert.equal(ground.looks, 0);
  plane.position.y -= 0.045;
  frame();
  assert.ok(ground.looks > 0 && camera.minZ < 0.05, `moved: ${camera.minZ}`);
  plane.position.y += 0.045;
  frame();
  assert.equal(camera.minZ, 0.05);
  ground.y = 0.045; // paving that loads under it
  for (let i = 0; i < 32; i++) frame();
  assert.ok(camera.minZ < 0.05, `loaded: ${camera.minZ}`);
});
