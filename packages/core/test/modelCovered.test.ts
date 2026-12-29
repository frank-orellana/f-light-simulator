import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cross, sub, type Vec3 } from '../src/math.ts';
import { flickers, withoutCovered } from '../src/model/covered.ts';
import { modelMeshes, type PartMesh } from '../src/model/mesh.ts';
import { parseModel } from '../src/model/model.ts';
import { MODELS } from '../src/model/models.ts';

const model = (...parts: object[]) => parseModel({
  version: 1, id: 'm', source: { origin: 'own', licence: 'own' },
  materials: { red: { colour: '#ff0000' }, white: { colour: '#ffffff' }, glass: { colour: '#203040', opacity: 0.4 }, leaves: { colour: '#ffffff', texture: { file: 'l.png', size: 1, cutout: true } } }, parts,
});
const box = (id: string, at: Vec3, size: Vec3, material: string, more: object = {}) => ({ id, shape: 'box', at, size, material, ...more });
const area = (m: PartMesh) => m.indices.reduce((sum, _, i) => {
  if (i % 3) return sum;
  const [a, b, c] = [0, 1, 2].map((k) => m.positions.slice(m.indices[i + k] * 3, m.indices[i + k] * 3 + 3) as Vec3);
  return sum + Math.hypot(...cross(sub(b, a), sub(c, a))) / 2;
}, 0);
/** How much of the first part's surface goes. */
const gone = (...parts: object[]) => {
  const m = model(...parts), meshes = modelMeshes(m, 'high');
  return area(meshes[0]) - area(withoutCovered(meshes, m.materials)[0]);
};
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const van = box('van', [0, 1, 0], [2, 2, 4], 'white');

test('covered: a badge leaves a hole of its own size behind it, a round one too', () => {
  near(gone(van, box('badge', [1, 1, 0], [0.002, 0.5, 1], 'red')), 0.5);
  const round = gone(van, { id: 'disc', shape: 'cylinder', at: [1, 1, 0], roll: Math.PI / 2, radius: 0.5, height: 0.002, sides: 24, material: 'red' });
  near(round, 12 * 0.25 * Math.sin(Math.PI / 12));
  // A band as long as the body: its ends are in the body's ends, and its sides over them.
  near(gone(van, box('band', [0, 1, 0], [2.02, 0.2, 4], 'red')), 2 * 0.2 * 4 + 2 * 0.2 * 2);
});

test('covered: where the two cross, only what is under the other goes', () => {
  // Leaning so little that it is out of the van's side above and in it below.
  const lost = gone(van, box('leaning', [0.99, 1, 0], [0.02, 1, 1], 'red', { roll: -0.0012 }));
  assert.ok(lost > 0.5 && lost < 0.8, `${lost}`);
});

test('covered: stays where one can see it: through glass, under a shelf, behind what turns or only others see', () => {
  near(gone(van, box('window', [1, 1, 0], [0.002, 0.5, 1], 'glass')), 0);
  near(gone(van, box('ivy', [1, 1, 0], [0.002, 0.5, 1], 'leaves')), 0);
  near(gone(van, box('shelf', [1.001, 1, 0], [0.001, 0.5, 1], 'red')), 0);
  near(gone(van, box('badge', [1, 1, 0], [0.002, 0.5, 1], 'red', { seen: 'outside' })), 0);
  near(gone(van, box('far', [1, 1, 0], [0.4, 0.5, 1], 'red')), 0);
});

test('flickers: two surfaces in one place, but not once the lower one is cut', () => {
  const m = model(van, box('band', [0, 1, 0], [2.004, 0.2, 4], 'red')), meshes = modelMeshes(m, 'high');
  assert.deepEqual(flickers(meshes, m.materials).map((f) => [f.over, f.under, Math.round(f.gap * 1000)]), [['band', 'van', 0]]);
  assert.deepEqual(flickers(withoutCovered(meshes, m.materials), m.materials), []);
});

for (const detail of ['high', 'low'] as const) {
  test(`no built-in model flickers, ${detail} detail`, () => {
    for (const m of MODELS) {
      const left = flickers(withoutCovered(modelMeshes(m, detail), m.materials), m.materials).filter((f) => f.gap < 0.004); // a round shape slanting through another is near it for a little
      assert.deepEqual(left, [], m.id);
    }
  });
}
