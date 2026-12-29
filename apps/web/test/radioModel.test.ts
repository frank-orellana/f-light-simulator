// The RC pilot's radio as a model: its sticks lean where the pilot's do, and its screen is not mirrored.
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';

registerHooks({ resolve: (id, context, next) => (
  next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.{1,2}\/.*(?<!\.\w+)$/.test(id) ? `${id}.ts` : id, context)) });
const { createRadioModel, STICK_THROW, turnStick } = await import('../src/render/radioModel.ts');

describe('the radio model', () => {
  it('turns a stick on its pivot by its place, none in the middle', () => {
    const tip = new Float32Array([0, 0, 1]), at = [1, 2, 3], to = new Float32Array(3);
    turnStick(tip, at, 0, 0, to);
    assert.deepEqual([...to], [1, 2, 4]);
    turnStick(tip, at, 0, 1, to);
    assert.deepEqual([...to], [...Float32Array.of(1, 2 + Math.sin(STICK_THROW), 3 + Math.cos(STICK_THROW))]);
  });

  it('leans the tips as the pilot holding it sees, and reads its screen from the left', () => {
    const scene = new Scene(new NullEngine());
    // Held before a pilot who looks along +z, x to the right: turned half round.
    const hand = new TransformNode('hand', scene);
    hand.rotation.y = Math.PI;
    const radio = createRadioModel(scene, hand, new RawTexture(null, 1, 1, 5, scene)), [body, face] = radio.meshes;
    // The sticks' points come first, the left one's before the right one's; its tip is the one farthest out at rest.
    const half = radio.stickPoints / 2, points = body.getVerticesData('position')!, out = points.filter((_, i) => i % 3 === 2);
    const tips = [0, half].map((first) => out.indexOf(Math.max(...out.slice(first, first + half)), first));
    const tip = (side: number) => Vector3.TransformCoordinates(Vector3.FromArray(body.getVerticesData('position')!, tips[side] * 3), body.computeWorldMatrix(true));
    hand.computeWorldMatrix(true);
    radio.pose([{ x: 0, y: 0 }, { x: 0, y: 0 }]);
    const at = [tip(0), tip(1)];
    assert.ok(at[0].x < -0.04 && at[1].x > 0.04, 'the left stick at the left');
    radio.pose([{ x: 0, y: 1 }, { x: 1, y: 0 }]);
    const up = tip(0).subtract(at[0]), aside = tip(1).subtract(at[1]);
    assert.ok(up.y > 0.01 && Math.abs(up.x) < 1e-6, 'the left one up');
    assert.ok(aside.x > 0.01 && Math.abs(aside.y) < 1e-6, 'the right one to the right');
    const places = face.getVerticesData('position')!, uvs = face.getVerticesData('uv')!;
    const first = [...uvs.keys()].filter((i) => i % 2 === 0 && Math.abs(uvs[i]) < 1e-6);
    assert.ok(first.length > 0 && first.every((i) => places[i / 2 * 3] > 0), "the text starts at the pilot's left, the model's +x");
    const down = [...uvs].filter((_, i) => i % 2);
    assert.ok(Math.min(...down) > -0.01 && Math.max(...down) < 1.01, 'the whole picture, none of it cut off');
    scene.dispose();
  });
});
