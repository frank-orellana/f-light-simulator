import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { registerHooks } from 'node:module';
import type { Effect } from '@babylonjs/core/Materials/effect';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) && /\/web\/src\//.test(context.parentURL ?? '') ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { Effect: Shader } = await import('@babylonjs/core/Materials/effect');
const { StandardMaterial } = await import('@babylonjs/core/Materials/standardMaterial');
const { Mesh } = await import('@babylonjs/core/Meshes/mesh');
const { MeshBuilder } = await import('@babylonjs/core/Meshes/meshBuilder');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
await import('@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent');
const { createSun } = await import('../src/render/sun.ts');
const { receiveShade } = await import('../src/render/sceneryShade.ts');

test('A shader still drawn with after the shadows are turned off gets no map, not what lies in its place', () => {
  const scene = new Scene(new NullEngine()), sun = createSun(scene), at = Vector3.Zero(), asked: [string, unknown][] = [];
  const effect = { getSamplers: () => ['diffuseSampler', 'shadowTexture1'], setInt: (name: string, unit: number) => { asked.push([name, unit]); }, setDepthStencilTexture: (name: string, map: unknown) => { asked.push([name, map]); }, setFloat3() {}, setFloat4() {} } as unknown as Effect;
  const light = scene.getLightByName('sun')!;
  light._uniformBuffer.bindToEffect(effect, 'Light1'); // as Babylon does before it asks
  const bind = () => { light.transferTexturesToEffect(effect, '1'); return asked.splice(0); };
  const shadows = (detail: 'aircraft' | 'off') => { sun.update(detail, false, [], at, undefined, at, () => 0); };
  shadows('aircraft');
  assert.deepEqual(bind(), [], 'its map is there: Babylon gives it');
  shadows('off');
  assert.deepEqual(bind(), [['shadowTexture1', null], ['shadowTexture1', 1]], 'and its own unit: a shader that never had a map has none yet');
  scene.dispose();
});

test('Shadows switched ten times while shaders are being made: none is drawn with before each of its shadow maps has a place of its own', async (t) => {
  const engine = new NullEngine(), scene = new Scene(engine), sun = createSun(scene), at = Vector3.Zero(), placed = new WeakMap<Effect, Set<string>>();
  const place = (effect: Effect, name: string) => { placed.set(effect, (placed.get(effect) ?? new Set()).add(name)); };
  for (const method of ['setDepthStencilTexture', 'setTexture'] as const) t.mock.method(Shader.prototype, method, function (this: Effect, name: string, map: unknown) { if (map) place(this, name); });
  t.mock.method(Shader.prototype, 'setInt', function (this: Effect, name: string) { place(this, name); return this; });
  // A shader takes three frames, and the shadows are switched every two: what comes into sight then gets its first shader after they are.
  let frames = 0;
  const due = new WeakMap<Effect, number>();
  t.mock.method(Shader.prototype, 'isReady', function (this: Effect) {
    if (!due.has(this)) due.set(this, frames + 3);
    return frames >= due.get(this)!;
  });
  Object.assign(engine, { _webGLVersion: 2, _setTexture: () => false, getUniforms: (_: unknown, names: string[]) => names.map(() => ({})) });
  let drawn = 0;
  const wrong = new Set<string>();
  Object.assign(engine, { drawElementsType: () => {
    const effect = (engine as unknown as { _currentEffect: Effect })._currentEffect;
    for (const name of effect.getSamplers()) {
      const light = /^shadowTexture(\d)/.exec(name)?.[1], asks = light ? `#define SHADOW${light}\n` : /^shadeMap/.test(name) ? '#define SCENERY_SHADE' : undefined;
      if (asks && `${effect.defines}\n`.includes(asks) && !placed.get(effect)?.has(name)) wrong.add(name);
    }
    drawn++;
  } });
  new FreeCamera('camera', new Vector3(0, 2, -5), scene);
  const boxes: InstanceType<typeof Mesh>[] = [];
  /** Comes into sight now, and no shader made before will do for it. */
  const appear = (casts: boolean) => {
    const box = MeshBuilder.CreateBox('box', {}, scene), material = new StandardMaterial('box', scene);
    receiveShade(material, casts);
    box.material = material;
    box.receiveShadows = true;
    Object.assign(engine, { _compiledEffects: {} });
    boxes.push(box);
  };
  appear(true);
  const frame = async (detail: 'all' | 'aircraft' | 'off') => {
    sun.update(detail, false, [boxes[0]], at, { casters: () => ({ trees: [], buildings: boxes }), version: 1 }, at, () => 0);
    scene.render();
    frames++;
    await new Promise((done) => setTimeout(done));
  };
  for (let i = 0; i < 20; i++) await frame('all');
  for (let i = 0; i < 10; i++) {
    appear(i % 4 > 1);
    for (let k = 0; k < 2; k++) await frame((['aircraft', 'all', 'off', 'all'] as const)[i % 4]);
  }
  for (let i = 0; i < 20; i++) await frame('all');
  assert.ok(drawn > 50, `drawn ${drawn} times`);
  assert.deepEqual([...wrong], []);
  scene.dispose();
});

// A shader readied before there is an aircraft, as behind the menu, is the one drawn with once there is.
test('the ground has its shadows before the aircraft is there', () => {
  const scene = new Scene(new NullEngine()), ground = MeshBuilder.CreateGround('ground', {}, scene), material = new StandardMaterial('ground', scene);
  new FreeCamera('camera', new Vector3(0, 2, -5), scene);
  ground.material = material;
  ground.receiveShadows = true;
  const sun = createSun(scene), at = Vector3.Zero(), flat = () => 0;
  const shader = (aircraft: Parameters<typeof sun.update>[2]) => {
    sun.update('aircraft', false, aircraft, at, undefined, at, flat);
    material.isReadyForSubMesh(ground, ground.subMeshes[0]);
    return ground.subMeshes[0].effect;
  };
  const before = shader([]);
  assert.match(before!.defines, /#define SHADOW1\b/);
  const wing = MeshBuilder.CreateBox('wing', {}, scene);
  assert.equal(shader([wing]), before);
  wing.dispose();
  assert.equal(shader([]), before);
  assert.deepEqual(scene.meshes, [ground], 'nothing of its own in the scene');
});

test('the shadow map covers the aircraft alone, however far it is from the map\'s middle', () => {
  const scene = new Scene(new NullEngine()), sun = createSun(scene), at = new Vector3(3000, 5, -2000);
  const wing = MeshBuilder.CreateBox('wing', {}, scene);
  wing.position.copyFrom(at);
  wing.computeWorldMatrix(true);
  sun.update('aircraft', false, [wing], at, undefined, at, () => 0);
  const light = scene.lights.find((l) => l.name === 'sun')!, list = light.getShadowGenerator()!.getShadowMap()!.renderList!;
  for (const mesh of list) assert.ok(Vector3.Distance(mesh.getBoundingInfo().boundingBox.centerWorld, at) < 1, mesh.name);
});

test('the shadow map covers the aircraft only, also with a part that is not drawn yet', () => {
  const scene = new Scene(new NullEngine()), sun = createSun(scene), at = new Vector3(800, 0, -1200);
  new FreeCamera('camera', new Vector3(800, 2, -1205), scene);
  const plane = MeshBuilder.CreateBox('plane', {}, scene), part = MeshBuilder.CreateBox('part', {}, scene);
  part.parent = plane;
  part.setEnabled(false);
  scene.render();
  plane.position.copyFrom(at);
  sun.update('aircraft', false, [plane, part], at, undefined, at, () => 0);
  scene.render();
  const light = scene.lights.find((one) => one.name === 'sun') as InstanceType<typeof DirectionalLight>;
  light.getShadowGenerator()!.getTransformMatrix();
  assert.ok(light.orthoRight - light.orthoLeft < 5, `${light.orthoRight - light.orthoLeft} m wide`);
});
