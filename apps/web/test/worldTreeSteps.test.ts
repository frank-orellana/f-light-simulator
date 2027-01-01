// A streamed forest's tile is made in steps, which the build queue spreads over frames: nothing of it shows before all of it is there,
// and one left halfway takes with it what it made.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { Scene } from '@babylonjs/core/scene.js';
import { FOREST, TREE_KINDS } from '@f-light/core/trees';
import { encodeWorldTrees, type WorldTree } from '@f-light/core/worldTrees';

const stub = (exports: Record<string, unknown>) => {
  const key = `stub${Object.keys(globalThis).length}`;
  Object.assign(globalThis, { [key]: exports });
  return { url: `data:text/javascript,${encodeURIComponent(Object.keys(exports).map((name) => `export const ${name} = globalThis.${key}.${name};`).join('\n'))}`, shortCircuit: true };
};
const scene = new Scene(new NullEngine()), trees: WorldTree[] = Array.from({ length: 6000 }, (_, i) => ({ u: (i * 0.618) % 1, v: (i * 0.755) % 1, height: 5 + i % 20, kind: i % 4 }));
const file = encodeWorldTrees(trees);
/** Which tile has a file. */
let forest = '';
const kinds = TREE_KINDS.map((kind) => { const m = MeshBuilder.CreatePlane(`worldTreeCaster_${kind}`, {}, scene); m.material = new StandardMaterial('caster', scene); return m; });
const vegetation = stub({
  loadTreeImpostors: async () => ({ forest: FOREST, impostor: { dispose() {} }, impostorNormal: { dispose() {} } }),
  createWorldImpostorTemplate: () => { const quad = MeshBuilder.CreatePlane('worldTreeImpostor', {}, scene), material = new StandardMaterial('impostor', scene); quad.material = material; quad.setEnabled(false); return { quad, material }; },
  createWorldTreeCasters: () => ({ meshes: kinds, dispose() {} }),
});
const files = stub({
  fetchTileFile: async (_: string, name: string) => { forest ||= name; return name === forest ? file.slice().buffer : undefined; },
  groundUnder: () => true, pavingOf: () => [], onPaving: () => false, later: () => ({ at: Infinity, gone: 0 }), isDue: () => false,
});
const errors = stub({ reportMissing: (what: string, e: unknown) => { throw new Error(what, { cause: e }); }, memoryRoom: () => 'plenty' });
registerHooks({ resolve: (id, context, next) => {
  if (id === './vegetation') return vegetation;
  if (id === './worldFiles') return files;
  if (id.startsWith('../platform/')) return errors;
  return next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context);
} });
const { createWorldTrees } = await import('../src/render/worldTrees.ts');
const { isBatched } = await import('../src/render/batch.ts');

type Job = () => void | Generator<void, void>;
/** The game's queue, a step at a time. */
function stepped() {
  const jobs = new Map<object, Job>();
  let steps: Generator<void, void> | undefined;
  return {
    add: (key: object, job: Job) => { jobs.set(key, job); }, addGround() {}, addFirst() {}, addQuick() {}, addLast() {}, run() {},
    /** False when there is nothing to do. */
    step() {
      if (steps) { if (steps.next().done) steps = undefined; return true; }
      const [next] = jobs;
      if (!next) return false;
      jobs.delete(next[0]);
      steps = next[1]() ?? undefined;
      return true;
    },
  };
}
const map = (id: string) => ({ id, origin: { lat: 42.1, lon: -70.8, elevation: 0 }, pilot: [0, 0, 0], pois: [], structures: [], hills: 0, trees: [] }) as unknown as Parameters<ReturnType<typeof createWorldTrees>['setMap']>[0];
const made = () => scene.meshes.filter((m) => /^world\w+@/.test(m.name)) as Mesh[];
const settled = () => new Promise((done) => { setTimeout(done, 5); });

async function begun(season: 'summer' | 'autumn') {
  const queue = stepped(), world = createWorldTrees(scene, queue);
  await settled();
  world.setMap(map('a'), 'high', season);
  world.update(1, 0, 0);
  await settled();
  return { queue, world };
}

test('nothing of a tile shows before all of it is there, and then all of its trees do', async () => {
  const { queue, world } = await begun('summer');
  let steps = 0, making = 0;
  for (; queue.step(); steps++) {
    const all = made(), shown = all.filter((m) => m.isEnabled(false));
    if (shown.length) break;
    if (all.length) making++;
    assert.equal(world.casters().length, 0, 'no shadows without their trees');
  }
  const [trees0] = made().filter((m) => m.name.startsWith('worldTrees@')), casters = world.casters();
  assert.ok(trees0.isEnabled(false) && trees0.thinInstanceCount === trees.length, `${trees0.thinInstanceCount} trees`);
  assert.equal(casters.reduce((sum, m) => sum + m.thinInstanceCount, 0), trees.length);
  assert.ok(casters.length > 1 && casters.every((m) => !m.isEnabled(false)));
  assert.ok(casters.every(isBatched), 'no camera looks through what only casts shadows');
  assert.ok(making >= casters.length, `made over ${making} steps`);
  world.dispose();
  assert.equal(made().length, 0);
});

test('a season that changes while a tile is made is the one it shows', async () => {
  const tint = (m: Mesh) => (m as unknown as { _userThinInstanceBuffersStorage: { data: { tint: Float32Array } } })._userThinInstanceBuffersStorage.data.tint;
  const colours = async (first: 'summer' | 'autumn', then: 'summer' | 'autumn') => {
    const { queue, world } = await begun(first);
    while (queue.step()) if (made().length) world.setSeason(then);
    const own = [...tint(made().find((m) => m.name.startsWith('worldTrees@'))!)];
    world.dispose();
    return own;
  };
  const autumn = await colours('autumn', 'autumn');
  assert.deepEqual(await colours('summer', 'autumn'), autumn);
  assert.notDeepEqual(await colours('summer', 'summer'), autumn);
});

test('another map while a tile is made: nothing of it is left', async () => {
  for (let after = 1; after < 8; after++) {
    const { queue, world } = await begun('summer');
    while (made().length < 1) assert.ok(queue.step());
    for (let i = 1; i < after; i++) queue.step();
    world.setMap(undefined, 'high', 'summer');
    while (queue.step());
    assert.equal(made().length, 0, `left after ${after}`);
    world.dispose();
  }
});
