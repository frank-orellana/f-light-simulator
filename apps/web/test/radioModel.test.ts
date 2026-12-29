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
  it('turns a stick by its place, none in the middle', () => {
    const turn = { x: 1, y: 1 };
    turnStick(turn, 0, 0);
    assert.ok(turn.x === 0 && turn.y === 0);
    turnStick(turn, 0.5, -1);
    assert.deepEqual(turn, { x: STICK_THROW, y: -STICK_THROW / 2 });
  });

  it('leans the tips as the pilot holding it sees, and reads its screen from the left', () => {
    const scene = new Scene(new NullEngine());
    // Held before a pilot who looks along +z, x to the right: turned half round.
    const hand = new TransformNode('hand', scene);
    hand.rotation.y = Math.PI;
    const radio = createRadioModel(scene, hand, new RawTexture(null, 1, 1, 5, scene)), [, left, right, face] = radio.meshes;
    const tip = (stick: typeof left) => Vector3.TransformCoordinates(new Vector3(0, 0, 0.037), stick.computeWorldMatrix(true));
    hand.computeWorldMatrix(true);
    radio.pose([{ x: 0, y: 0 }, { x: 0, y: 0 }]);
    const at = [tip(left), tip(right)];
    assert.ok(at[0].x < -0.04 && at[1].x > 0.04, 'the left stick at the left');
    radio.pose([{ x: 0, y: 1 }, { x: 1, y: 0 }]);
    const up = tip(left).subtract(at[0]), aside = tip(right).subtract(at[1]);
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
