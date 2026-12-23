// VR's comfort chase (render/cameras.ts, seat): the airplane keeps its size when it flies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';
import { cadetSpec, findAircraft } from '@f-light/core/aircraft';

const CADET = cadetSpec();

type Rig = { seat(node: TransformNode, view: 'chase', recentre: boolean, dt: number): number };

/** cameras.ts run as Vite would: its imports have no file endings, which Node needs. */
async function rig(scene: Scene, plane: TransformNode): Promise<Rig> {
  const source = readFileSync(new URL('../src/render/cameras.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const modules = new Map<string, unknown>();
  for (const [, id] of js.matchAll(/require\("([^"]+)"\)/g)) modules.set(id, await import(id.startsWith('@babylonjs') ? `${id}.js` : id));
  const exports: { createCameraRig?: (...args: unknown[]) => Rig } = {};
  runInNewContext(js, { exports, require: (id: string) => modules.get(id) });
  const look = findAircraft('cadet')!.flight!.look;
  return exports.createCameraRig!(scene, plane, () => look);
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
