import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
import type { Effect } from '@babylonjs/core/Materials/effect';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) && /\/web\/src\//.test(context.parentURL ?? '') ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { createSun } = await import('../src/render/sun.ts');

test('A shader still drawn with after the shadows are turned off gets no map, not what lies in its place', () => {
  const scene = new Scene(new NullEngine()), sun = createSun(scene), at = Vector3.Zero(), asked: [string, unknown][] = [];
  const effect = { setDepthStencilTexture: (name: string, map: unknown) => { asked.push([name, map]); }, setFloat3() {}, setFloat4() {} } as unknown as Effect;
  const light = scene.getLightByName('sun')!;
  light._uniformBuffer.bindToEffect(effect, 'Light1'); // as Babylon does before it asks
  const bind = () => { light.transferTexturesToEffect(effect, '1'); return asked.splice(0); };
  const shadows = (detail: 'aircraft' | 'off') => { sun.update(detail, false, [], at, undefined, at, () => 0); };
  shadows('aircraft');
  assert.deepEqual(bind(), [], 'its map is there: Babylon gives it');
  shadows('off');
  assert.deepEqual(bind(), [['shadowTexture1', null]]);
  scene.dispose();
});
