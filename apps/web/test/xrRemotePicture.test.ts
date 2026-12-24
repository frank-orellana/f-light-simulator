// The remote in 3D on a lesson's card: whose hand it follows, and what it leaves behind.
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';
import type { WebXRInputSource } from '@babylonjs/core/XR/webXRInputSource.js';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

registerHooks({ resolve: (id, context, next) => (
  next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.{1,2}\/.*(?<!\.\w+)$/.test(id) ? `${id}.ts` : id, context)) });
const { createRemoteGlow, remotePart } = await import('../src/render/xrGlow.ts');
const { createRemotePicture, showing } = await import('../src/render/xrRemotePicture.ts');

const BOX = { x: 0, y: 0, w: 0.36, h: 0.15 };
let scene: Scene, card: Mesh, clock = 0;

/** A left remote as the WebXR input profiles name its parts: a body, the stick, the trigger. */
function remote() {
  const root = CreateBox('remote', { size: 0.1 }, scene);
  const node = (name: string, parent: TransformNode, turn = 0) => {
    const n = new TransformNode(name, scene);
    n.parent = parent;
    n.rotationQuaternion = Quaternion.FromEulerAngles(turn, 0, 0);
    return n;
  };
  const part = (name: string, parent: TransformNode) => {
    node(`${name}_pressed_min`, parent, -0.3);
    node(`${name}_pressed_max`, parent, 0.3);
    return node(`${name}_pressed_value`, parent);
  };
  const stick = part('xr_standard_thumbstick_yaxis', part('xr_standard_thumbstick_xaxis', part('xr_standard_thumbstick', root)));
  for (const [name, parent] of [['stick', stick], ['trigger', part('xr_standard_trigger', root)]] as const) {
    const mesh = CreateBox(name, { size: 0.02 }, scene);
    mesh.parent = parent;
    mesh.material = new StandardMaterial(name, scene);
  }
  const gamepad = { axes: [0, 0, 0, 0], buttons: [{ value: 0 }] };
  const source = { inputSource: { handedness: 'left', gamepad }, motionController: { rootMesh: root } };
  return { root, gamepad, source: source as unknown as WebXRInputSource };
}
const turned = (root: Mesh, name: string) => (root.getDescendants(false, (n) => n.name.endsWith(name))[0] as TransformNode).rotationQuaternion!.toEulerAngles().x;

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);

beforeEach(() => {
  scene = new Scene(new NullEngine());
  card = CreatePlane('card', { size: 0.4 }, scene);
  mock.method(performance, 'now', () => clock);
  clock = 0;
});
afterEach(() => {
  mock.restoreAll();
  scene.getEngine().dispose();
});

describe('the remote on the lesson card', () => {
  it('moves out, holds, and comes back', () => {
    assert.deepEqual([0, 0.5, 0.9, 1].map(showing), [0, 1, 0, 0]);
  });

  it('is not there without a model, or for the Menu button', () => {
    const picture = createRemotePicture(scene, card, 2), { source } = remote();
    const none = { inputSource: { handedness: 'left' } } as unknown as WebXRInputSource;
    assert.equal(picture.ready([none], [{ hand: 'left', input: 'x', way: 1 }]), false);
    assert.equal(picture.ready([source], [{ hand: 'left', input: 'menu', way: 0 }]), false);
    assert.equal(picture.ready([source], [{ hand: 'right', input: 'x', way: 1 }]), false);
    assert.equal(picture.ready([source], [{ hand: 'left', input: 'x', way: 1 }]), true);
  });

  it('shows the way asked, then follows the hand', () => {
    const picture = createRemotePicture(scene, card, 2), { source, gamepad, root } = remote();
    const cues = [{ hand: 'left', input: 'y', way: 1 }] as const;
    picture.ready([source], cues);
    const run = (ms: number) => { for (let i = 0; i < ms; i += 16) { clock += 16; picture.update([source], cues, BOX); } };
    const copy = picture.models()[0].root as Mesh;
    run(850); // the middle of a showing
    near(turned(copy, 'yaxis_pressed_value'), 0.3);
    gamepad.axes[3] = -1;
    run(700);
    near(turned(copy, 'yaxis_pressed_value'), -0.3);
    near(turned(root, 'yaxis_pressed_value'), 0); // the hand's own is Babylon's to move
  });

  it('lights the part on both, and gives each its paint back', () => {
    const picture = createRemotePicture(scene, card, 2), glow = createRemoteGlow(scene), { source, root } = remote();
    const cues = [{ hand: 'left', input: 'trigger', way: 1 }] as const;
    picture.ready([source], cues);
    const models = [{ hand: 'left', root }, ...picture.models()];
    const paints = () => models.map((m) => remotePart(m.root, 'trigger')[0].material?.name);
    glow.update(models, cues);
    assert.deepEqual(paints(), ['vr-remote-glow', 'vr-remote-glow']);
    glow.update(models, []);
    assert.deepEqual(paints(), ['trigger', 'trigger']);
  });

  it('leaves the hand\'s model whole when it goes', () => {
    const picture = createRemotePicture(scene, card, 2), { source, root } = remote();
    picture.ready([source], [{ hand: 'left', input: 'x', way: 1 }]);
    const before = scene.meshes.length;
    picture.dispose();
    assert.equal(scene.meshes.length, before - 3);
    assert.equal(remotePart(root, 'x')[0].material?.name, 'stick');
  });
});
