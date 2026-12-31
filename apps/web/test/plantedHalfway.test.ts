// A map left while its trees are being planted takes with it all that was made for them, however far it was.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';
import type { FieldMap, Tree } from '@f-light/core/map';
import { forestOf } from '@f-light/core/trees';

const stub = (code: string) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
registerHooks({ resolve: (id, context, next) => {
  if (id === '../dev/treeSet') return stub(`export const GAME_TREES = 'game', OLD_TREES = 'old-trees', treeSet = () => 'game', treeFolder = () => 'trees';
    export const treeDissolve = () => undefined, treeMargin = () => undefined, treeReach = () => undefined, treeSharp = () => globalThis.asked, treesNear = () => undefined, focusAsked = () => ({});`);
  if (id.startsWith('../platform/')) return stub('export const placeFetch = undefined, reportMissing = undefined, keptMaps = { store: () => new Map() };');
  return next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context);
} });
const { plantTrees } = await import('../src/render/vegetation.ts');

const scene = new Scene(new NullEngine()), asked = globalThis as { asked?: number };
const info = JSON.parse(readFileSync(new URL('../public/trees/trees.json', import.meta.url), 'utf8')) as Parameters<typeof plantTrees>[6]['info'];
const picture = () => new Texture(null, scene), box = () => CreateBoxVertexData({ size: 1 });
/** As loadTrees gives them for the game's set: the nearest trees as models, no trunks and clusters. */
const models = () => ({
  info, forest: forestOf(info.kinds, info.heights, info.species), trunks: [], clusters: [], corners: [],
  models: info.kinds.map(() => [{ data: box(), texture: picture(), leaves: false }, { data: box(), texture: picture(), leaves: true }]),
  billboards: picture(), impostor: picture(), impostorNormal: picture(),
});
const trees: Tree[] = Array.from({ length: 3000 }, (_, i) => ({ x: (i * 37) % 2000, z: (i * 91) % 2000, height: 5 + i % 20 }));
const map = { id: 'a', pilot: [0, 0, 0], pois: [], structures: [], hills: 0, trees } as unknown as FieldMap;
const there = () => ({ meshes: scene.meshes.length, geometries: scene.geometries.length, materials: scene.materials.length });

for (const scenery of ['low', 'medium', 'high', 'ultra'] as const) {
  test(`a map left while its trees are planted: nothing of them stays (${scenery})`, async (t) => {
    // Every step is a slice of its own, so that it can be left at each.
    let now = 0;
    t.mock.method(performance, 'now', () => (now += 1000));
    const before = there();
    for (const after of [1, 10, 29, 31, 35]) {
      let slices = 0;
      assert.equal(await plantTrees(scene, trees, map, 0.5, 3000, scenery, models(), () => ++slices >= after), undefined);
      assert.deepEqual(there(), before, `left after ${after}`);
    }
  });
}

test('a map left in the last steps, while the near models get to know where the trees are: nothing of them stays', async (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => (now += 1000));
  const many: Tree[] = Array.from({ length: 9000 }, (_, i) => ({ x: (i * 37) % 2000, z: (i * 91) % 2000, height: 5 + i % 20 })), all = { ...map, trees: many };
  const plant = (stopped: () => boolean) => plantTrees(scene, many, all, 1, 3000, 'high', models(), stopped);
  let steps = 0;
  const whole = await plant(() => { steps++; return false; });
  assert.ok(whole?.nearest);
  const before = { ...there(), textures: scene.textures.length };
  for (let last = 0; last < 8; last++) {
    let slices = 0;
    assert.equal(await plant(() => ++slices >= steps - last), undefined);
    assert.deepEqual({ ...there(), textures: scene.textures.length }, before, `left ${last} steps before the end`);
  }
});

test('only on Low does a tree need more pixels than its picture has to be a model, unless the address says otherwise', async () => {
  const camera = new FreeCamera('camera', new Vector3(1000, 20, 1000), scene), low = [];
  for (const [scenery, sharp, share] of [['low', undefined, 1], ['medium', undefined, 0], ['high', undefined, 0], ['ultra', undefined, 0], ['low', 0, 0], ['low', 2, 2], ['ultra', 1, 1]] as const) {
    asked.asked = sharp;
    const trees3D = models();
    trees3D.billboards.getSize = () => ({ width: 1792, height: 3072 });
    const planted = (await plantTrees(scene, trees, map, 0.5, 3000, scenery, trees3D, () => false))!, nearest = planted.nearest!;
    nearest.update(camera.position, camera.position, camera);
    let far = NaN;
    nearest.materials[0].pluginManager!.getPlugin('NearestFade')!.bindForSubMesh({ updateFloat3() {}, updateFloat4: (name: string, ...at: number[]) => { if (name === 'nearestStarts') far = at[3]; } } as never, scene, scene.getEngine() as never, scene.meshes[0].subMeshes[0]);
    low.push(far);
    assert.equal(far < 0, !share, `${scenery}, ${sharp}: ${far}`);
    if (share) assert.ok(far > 0 && Math.abs(far * share / low[0] - 1) < 1e-6, `${scenery}, ${sharp}: ${far}, ${low[0]}`);
  }
  asked.asked = undefined;
});
