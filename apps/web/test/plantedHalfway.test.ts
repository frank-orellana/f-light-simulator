// A map left while its trees are being planted takes with it all that was made for them, however far it was.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';
import type { FieldMap, Tree } from '@f-light/core/map';

const stub = (code: string) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
registerHooks({ resolve: (id, context, next) => {
  if (id === '../dev/treeSet') return stub(`export const GAME_TREES = 'game', OLD_TREES = 'old-trees', treeSet = () => 'game', treeFolder = () => 'trees';
    export const treeDissolve = () => undefined, treeMargin = () => undefined, treeReach = () => undefined, treesNear = () => undefined, focusAsked = () => ({});`);
  if (id.startsWith('../platform/')) return stub('export const placeFetch = undefined, reportMissing = undefined, keptMaps = { store: () => new Map() };');
  return next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context);
} });
const { plantTrees } = await import('../src/render/vegetation.ts');

const scene = new Scene(new NullEngine());
const info = JSON.parse(readFileSync(new URL('../public/trees/trees.json', import.meta.url), 'utf8')) as Parameters<typeof plantTrees>[6]['info'];
const picture = () => new Texture(null, scene), box = () => { const data = CreateBoxVertexData({ size: 1 }); data.uvs2 = [...data.uvs!]; return data; };
/** As loadTrees gives them: crowns only where the cores are drawn. */
const models = (crowns: boolean) => ({
  info, trunks: info.kinds.map(box), clusters: info.kinds.map(box), corners: info.kinds.map(() => box().uvs2!), heights: info.kinds.map(() => 1),
  near: { bark: picture(), barkNormal: picture(), sprigs: picture() }, billboards: picture(), crowns: crowns ? picture() : undefined, impostor: picture(), impostorNormal: picture(),
});
const trees: Tree[] = Array.from({ length: 3000 }, (_, i) => ({ x: (i * 37) % 2000, z: (i * 91) % 2000, height: 5 + i % 20 }));
const map = { id: 'a', pilot: [0, 0, 0], pois: [], structures: [], hills: 0, trees } as unknown as FieldMap;
const there = () => ({ meshes: scene.meshes.length, geometries: scene.geometries.length, materials: scene.materials.length });

for (const scenery of ['medium', 'high', 'ultra'] as const) {
  test(`a map left while its trees are planted: nothing of them stays (${scenery})`, async (t) => {
    // Every step is a slice of its own, so that it can be left at each.
    let now = 0;
    t.mock.method(performance, 'now', () => (now += 1000));
    const before = there();
    for (const after of [1, 10, 29, 31, 35]) {
      let slices = 0;
      assert.equal(await plantTrees(scene, trees, map, 0.5, 3000, scenery, models(scenery !== 'medium'), () => ++slices >= after), undefined);
      assert.deepEqual(there(), before, `left after ${after}`);
    }
  });
}
