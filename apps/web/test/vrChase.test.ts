// The chase views (render/cameras.ts): the aircraft keeps its size when it flies. VR's comfort
// chase (seat), and the flat screen's behind drones and helicopters (update). And the onboard view's width.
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
import { cadetSpec, findAircraft } from '@f-light/core/aircraft';

const CADET = cadetSpec();

type Rig = {
  camera: Camera;
  seat(node: TransformNode, view: 'chase', recentre: boolean, dt: number): number;
  update(view: 'chase' | 'onboard', dt: number, fov: { ground: number; cockpit: number; onboard: number; chase: number }): void;
};

/** cameras.ts run as Vite would: its imports have no file endings, which Node needs. */
async function rig(scene: Scene, plane: TransformNode, aircraft = 'cadet'): Promise<Rig> {
  const source = readFileSync(new URL('../src/render/cameras.ts', import.meta.url), 'utf8');
  const js = transformSync(source, { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
  const modules = new Map<string, unknown>();
  for (const [, id] of js.matchAll(/require\("([^"]+)"\)/g)) modules.set(id, await import(id.startsWith('@babylonjs') ? `${id}.js` : id));
  const module: { exports: { createCameraRig?: (...args: unknown[]) => Rig } } = { exports: {} };
  runInNewContext(js, { module, require: (id: string) => modules.get(id) });
  const look = findAircraft(aircraft)!.flight!.look;
  return module.exports.createCameraRig!(scene, plane, () => look);
}

for (const fps of [72, 36]) {
  test(`the comfort chase is as near in flight as parked, at ${fps} frames a second`, async () => {
    const engine = new NullEngine(), scene = new Scene(engine);
    const plane = new TransformNode('plane', scene), seat = new TransformNode('seat', scene);
    plane.rotationQuaternion = Quaternion.Identity();
    const { seat: place } = await rig(scene, plane);
    place(seat, 'chase', true, 1 / fps);
    const parked = plane.position.z - seat.position.z;
    assert.ok(parked > CADET.wing.span && parked < 2 * CADET.wing.span, `parked ${parked}`);
    const fly = (seconds: number, speed: number) => {
      let farthest = 0, nearest = Infinity;
      for (let i = 0; i < seconds * fps; i++) {
        plane.position.z += speed / fps;
        place(seat, 'chase', false, 1 / fps);
        farthest = Math.max(farthest, plane.position.z - seat.position.z);
        nearest = Math.min(nearest, plane.position.z - seat.position.z);
      }
      return { now: plane.position.z - seat.position.z, farthest, nearest };
    };
    const off = fly(2, 15);
    assert.ok(Math.abs(off.now - parked) < 0.02, `flying ${off.now}, parked ${parked}`);
    assert.ok(off.farthest < parked + 1.2, `farthest ${off.farthest}`);
    const stopped = fly(2, 0);
    assert.ok(Math.abs(stopped.now - parked) < 0.02, `stopped ${stopped.now}`);
    assert.ok(stopped.nearest > 0.5, `nearest ${stopped.nearest}`);
    // A scene's start, far away: there at once, not swept across the field.
    plane.position.set(200, 60, -300);
    place(seat, 'chase', false, 1 / fps);
    assert.ok(Math.abs(plane.position.z - seat.position.z - parked) < 1e-6);
    engine.dispose();
  });
}

test('the comfort chase looks down on every airplane enough to see its surfaces move', async () => {
  for (const id of ['cadet', 'kestrel', 'tourer']) {
    const engine = new NullEngine(), scene = new Scene(engine);
    const plane = new TransformNode('plane', scene), seat = new TransformNode('seat', scene);
    plane.position.y = 300;
    plane.rotationQuaternion = Quaternion.Identity();
    (await rig(scene, plane, id)).seat(seat, 'chase', true, 1 / 72);
    const down = Math.atan2(seat.position.y - plane.position.y, plane.position.z - seat.position.z) * 180 / Math.PI;
    assert.ok(down > 10 && down < 13, `${id}: ${down}°`);
    engine.dispose();
  }
});

for (const id of ['whoop', 'racer', 'heliTrainer', 'heliPiston']) {
  test(`the chase view keeps the ${id} large, still or fast, any way it goes`, async () => {
    const engine = new NullEngine(), scene = new Scene(engine);
    const plane = new TransformNode('plane', scene);
    plane.position.y = 50;
    plane.rotationQuaternion = Quaternion.Identity();
    const { camera, update } = await rig(scene, plane, id);
    const span = findAircraft(id)!.span, dt = 1 / 60;
    /** Its span's share of the screen's width, once settled at a speed (m/s right and ahead). */
    const share = (right: number, ahead: number) => {
      for (let i = 0; i < 3 / dt; i++) {
        plane.position.x += right * dt;
        plane.position.z += ahead * dt;
        update('chase', dt, { ground: 0, cockpit: 0, onboard: 0, chase: 0 });
      }
      const away = Math.hypot(plane.position.x - camera.position.x, plane.position.z - camera.position.z);
      return span / (2 * away * Math.tan(camera.fov / 2) * engine.getAspectRatio(camera));
    };
    const still = share(0, 0);
    assert.ok(Math.abs(still - 1 / 3) < 0.01, `still ${still}`);
    for (const [right, ahead] of [[0, 30], [0, -10], [15, 0], [-15, 0]]) {
      const moving = share(right, ahead);
      assert.ok(moving > 0.2 && moving < 0.6, `${right}, ${ahead} m/s: ${moving}`);
    }
    assert.ok(camera.minZ < 0.3 * plane.position.subtract(camera.position).length(), 'nothing of it cut');
    engine.dispose();
  });
}

test('the onboard view is as wide as its camera on a phone held sideways, and narrower on one held upright', async () => {
  const fov = async (renderWidth: number, renderHeight: number) => {
    const engine = new NullEngine({ renderWidth, renderHeight, textureSize: 256, deterministicLockstep: false, lockstepMaxSteps: 1 }), scene = new Scene(engine);
    const plane = new TransformNode('plane', scene);
    plane.rotationQuaternion = Quaternion.Identity();
    const { camera, update } = await rig(scene, plane);
    update('onboard', 1 / 60, { ground: 0, cockpit: 0, onboard: 0, chase: 0 });
    engine.dispose();
    return camera.fov;
  };
  const own = findAircraft('cadet')!.flight!.look.onboard.fov;
  assert.equal(await fov(914, 354), own);
  const upright = await fov(354, 914);
  assert.ok(upright < own && 2 * Math.atan(Math.tan(upright / 2) * 914 / 354) < 1.61, `upright ${upright}`);
});
