import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { cross, dot, sub, type Vec3 } from '../src/math.ts';
import { ModelError, parseModel, type Vec2 } from '../src/model/model.ts';
import { modelMeshes, sidesFor, triangulate, type PartMesh } from '../src/model/mesh.ts';
import type { Detail } from '../src/levels.ts';
import { MODELS } from '../src/model/models.ts';
import { modelBounds, solidBoxes } from '../src/model/solids.ts';
import { boxStructure, catalogueProblems, findProp, modelKind, type ObjectBox, type PropBox } from '../src/props.ts';
import { axesOf } from '../src/turn.ts';
import { insideStructure, touch } from '../src/world.ts';

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;
const nearAll = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.length === b.length && a.every((v, i) => near(v, b[i], eps));
const model = (parts: unknown[], more: object = {}) => ({
  version: 1, id: 'm', source: { origin: 'own', licence: 'own' }, materials: { red: { colour: '#ff0000' }, white: { colour: '#ffffff' } }, parts, ...more,
});
const meshesOf = (parts: unknown[], detail: Detail = 'high') => modelMeshes(parseModel(model(parts)), detail);
const problemsOf = (json: unknown) => {
  try { parseModel(json); return []; } catch (e) { assert.ok(e instanceof ModelError); return e.problems; }
};
const triple = (list: readonly number[], i: number): Vec3 => [list[i * 3], list[i * 3 + 1], list[i * 3 + 2]];
const trianglesOf = (meshes: readonly PartMesh[]) => meshes.flatMap((m) => Array.from({ length: m.indices.length / 3 }, (_, t) => {
  const at = [0, 1, 2].map((k) => m.indices[t * 3 + k]);
  return { p: at.map((i) => triple(m.positions, i)), n: at.map((i) => triple(m.normals, i)) };
}));

/** The volume the triangles close in: right only if they all face out and leave no hole. */
const volumeOf = (meshes: readonly PartMesh[]) => trianglesOf(meshes).reduce((v, { p: [a, b, c] }) => v + dot(a, cross(b, c)) / 6, 0);

/** Closed: every edge is walked once each way. Normals: unit length, on the side the triangle faces. */
function assertSound(meshes: readonly PartMesh[], what: string) {
  const edges = new Map<string, number>();
  const key = (p: Vec3) => p.map((v) => Math.round(v * 1e5) + 0).join();
  for (const { p, n } of trianglesOf(meshes)) {
    const out = cross(sub(p[1], p[0]), sub(p[2], p[0]));
    assert.ok(Math.hypot(...out) > 1e-12, `${what}: a triangle with no area`);
    for (const v of n) {
      assert.ok(near(Math.hypot(...v), 1), `${what}: a normal not of unit length`);
      assert.ok(dot(v, out) > 0, `${what}: a normal that points in`);
    }
    for (let k = 0; k < 3; k++) {
      const [a, b] = [key(p[k]), key(p[(k + 1) % 3])];
      edges.set(`${a}>${b}`, (edges.get(`${a}>${b}`) ?? 0) + 1);
    }
  }
  for (const [e, count] of edges) assert.equal(edges.get(e.split('>').reverse().join('>')), count, `${what}: open at ${e}`);
}

/** The area of a circle drawn with n sides. */
const polygon = (r: number, n: number) => (n / 2) * r * r * Math.sin((2 * Math.PI) / n);
const L: Vec2[] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
const TYRE: Vec2[] = [[0.2, 0], [0.3, 0.05], [0.3, 0.15], [0.2, 0.2]];

test('mesh: every shape is closed, faces out and has the volume it should, in both details', () => {
  for (const detail of ['high', 'low'] as const) {
    const cylinder = polygon(0.5, sidesFor(0.5, detail)), tube = polygon(0.05, sidesFor(0.05, detail));
    // 2 pi, for a circle drawn with so many sides.
    const ring = sidesFor(0.3, detail) * Math.sin((2 * Math.PI) / sidesFor(0.3, detail));
    const shapes: [string, object, number | undefined][] = [
      ['box', { shape: 'box', size: [1, 2, 3] }, 6],
      ['cylinder', { shape: 'cylinder', radius: 0.5, height: 2 }, cylinder * 2],
      ['cone', { shape: 'cylinder', radius: 0.5, topRadius: 0, height: 3 }, cylinder],
      ['taper', { shape: 'cylinder', radius: 0.5, topRadius: 0.25, height: 3 }, cylinder * (1 + 0.5 + 0.25)],
      ['sphere', { shape: 'sphere', radius: 0.5 }, undefined],
      ['egg', { shape: 'sphere', radius: 0.5, stretch: [1, 2, 0.5] }, undefined],
      ['dome', { shape: 'sphere', radius: 0.5, stretch: [1, 0.6, 1.2], dome: true }, undefined],
      // Radius 0.2 to 0.3, its height going from 0.2 to 0.1: the sum of radius times height.
      ['tyre', { shape: 'lathe', profile: TYRE }, ring * (0.01 - 0.019 / 3)],
      ['part of a turn', { shape: 'lathe', profile: TYRE, arc: [-0.5, 1], sides: 6 }, detail === 'high' ? 6 * Math.sin(0.25) * (0.01 - 0.019 / 3) : 3 * Math.sin(0.5) * (0.01 - 0.019 / 3)],
      ['a wedge', { shape: 'lathe', profile: [[0, 0], [1, 0], [1, 1], [0, 1]], arc: [0, 1] }, undefined],
      ['tube', { shape: 'tube', radius: 0.05, path: [[0, 0, 0], [0, 0, 2]] }, tube * 2],
      // Mitred at its bends, a bar holds as much as its middle line is long.
      ['bent tube', { shape: 'tube', radius: 0.05, path: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 1.5, 0.7]] }, tube * (2 + Math.hypot(0.5, 0.7))],
      ['tapered tube', { shape: 'tube', radius: [0.05, 0.025], path: [[0, 0, 0], [0, 0, 3]] }, tube * (1 + 0.5 + 0.25)],
      ['limb', { shape: 'tube', radius: [0.05, 0.03, 0.01], sides: 6, path: [[0, 0, 0], [0.1, 1, 0], [0.6, 1.5, 0.2]] }, undefined],
      ['plate', { shape: 'plate', outline: L, thickness: 0.1 }, 0.3],
      ['wing', {
        shape: 'wing', span: 1, chord: 0.3, tipChord: 0.2, sweep: 0.1, airfoil: 'naca2412',
        controls: [{ kind: 'flap', from: 0, to: 0.4, chord: 0.3, throw: 0.5 }, { kind: 'aileron', from: 0.5, to: 0.9, chord: 0.25, throw: 0.3, material: 'white' }],
      }, undefined],
      ['flat wing', { shape: 'wing', span: 1, chord: 0.3, airfoil: 'flat' }, undefined],
      // Square ends of 1 and 0.25 m², 2 m apart: a cut pyramid.
      ['square loft', { shape: 'loft', sections: [{ z: 1, width: 1, height: 1, round: 0 }, { z: -1, width: 0.5, height: 0.5, round: 0 }] }, 2 * (1 + 0.5 + 0.25) / 3],
      ['round loft', { shape: 'loft', sections: [{ z: -1, width: 0.1, height: 0.2, y: 0.3 }, { z: 0, width: 1, height: 0.6, round: 1 }, { z: 1, width: 0.8, height: 0.6 }] }, undefined],
      ['plate, clockwise', { shape: 'plate', outline: [...L].reverse(), thickness: 0.1 }, 0.3],
    ];
    for (const [name, shape, volume] of shapes) {
      const what = `${name}, ${detail}`;
      const meshes = meshesOf([{ id: 'p', material: 'red', ...shape }], detail);
      assertSound(meshes, what);
      if (volume !== undefined) assert.ok(near(volumeOf(meshes), volume, 1e-6), `${what}: ${volumeOf(meshes)} vs ${volume}`);
      // Mirrored and turned: the same, still facing out.
      const turned = meshesOf([{ id: 'p', material: 'red', ...shape, at: [3, 1, 2], heading: 0.7, pitch: 0.3, roll: -1.1, mirror: 'xz' }], detail);
      assertSound(turned, `${what}, mirrored`);
      assert.ok(near(volumeOf(turned), 4 * volumeOf(meshes), 1e-5), `${what}, mirrored`);
    }
  }
  const ball = volumeOf(meshesOf([{ id: 'p', shape: 'sphere', radius: 0.5, material: 'red' }]));
  assert.ok(ball > 0.48 && ball < Math.PI / 6);
  const part = (more: object) => volumeOf(meshesOf([{ id: 'p', shape: 'sphere', radius: 0.5, material: 'red', ...more }]));
  assert.ok(near(part({ stretch: [1, 2, 0.5] }), ball, 1e-6), 'an egg');
  assert.ok(near(part({ dome: true }) / ball, 0.5, 0.02), 'a dome');
});

test('triangulate: a hollow outline with points along its sides keeps its area', () => {
  const outline: Vec2[] = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 3], [2, 3], [2, 1], [1, 1], [1, 3], [0, 3], [0, 1.5]];
  const area = triangulate(outline).reduce((sum, t) => {
    const [a, b, c] = t.map((i) => outline[i]);
    const s = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    assert.ok(s > 0);
    return sum + s;
  }, 0);
  assert.ok(near(area, 7));
});

test('mesh: a fluted column has every other corner in, closed all round, and none far away', () => {
  const column = { id: 'c', shape: 'cylinder', radius: 1, height: 2, sides: 20, flutes: 0.1, material: 'red' };
  const volume = (detail: 'high' | 'low') => trianglesOf(meshesOf([column], detail)).reduce((sum, { p: [a, b, c] }) => sum + dot(a, [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]]) / 6, 0);
  assert.ok(near(volume('high'), 2 * 10 * 0.9 * Math.sin(Math.PI / 10), 0.001));
  assert.ok(near(volume('low'), 2 * 5 * Math.sin(Math.PI / 5), 0.001));
  for (const wrong of [{ sides: 9 }, { sides: undefined }, { hole: 0.5 }]) assert.match(problemsOf(model([{ ...column, ...wrong }])).join(), /flutes/);
});

test('mesh: a pipe is open all through and closed all round, straight or bent', () => {
  for (const part of [{ shape: 'cylinder', height: 2 }, { shape: 'tube', path: [[0, -1, 0], [0, 0, 0], [1, 0, 0]] }]) {
    const all = trianglesOf(meshesOf([{ id: 'p', ...part, radius: 0.5, hole: 0.4, material: 'red' }]));
    // The volume its faces close in: a ring's area by its length.
    const volume = all.reduce((sum, { p: [a, b, c] }) => sum + dot(a, [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]]) / 6, 0);
    assert.ok(near(volume, Math.PI * (0.25 - 0.16) * 2, 0.03), `${part.shape}: ${volume}`);
  }
  assert.match(problemsOf(model([{ id: 'p', shape: 'cylinder', radius: 0.5, hole: 0.5, height: 1, material: 'red' }])).join(), /hole/);
});

test('mesh: a tree\'s tubes have no end where it is inside another or in the ground', () => {
  const trunk = { id: 'trunk', shape: 'tube', path: [[0, -0.2, 0], [0, 4, 0]], radius: [0.4, 0.3], sides: 8, material: 'red' };
  const limb = (from: number[], more: object = {}) => ({ id: 'limb', shape: 'tube', path: [from, [2, 5, 0]], radius: [0.1, 0.05], sides: 5, material: 'red', ...more });
  /** How many triangles fewer than with every end. */
  const less = (parts: unknown[], surface = 'tree', detail: Detail = 'high') => {
    const count = (kind: string) => trianglesOf(modelMeshes(parseModel(model(parts, { placing: { surface: kind } })), detail)).length;
    return count('grass') - count(surface);
  };
  assert.equal(less([trunk]), 6, 'the foot in the ground, not the top');
  assert.equal(less([trunk, limb([0, 3, 0])]), 6 + 3, 'and the limb\'s start');
  assert.equal(less([trunk, limb([0.3, 3, 0])]), 6, 'which shows where it sticks out in part');
  assert.equal(less([trunk, limb([0, 3, 0], { repeat: { count: 2, step: [0, 0, 1] } })]), 6, 'or in one of its copies');
  assert.equal(less([{ ...trunk, detail: 'low' }, limb([0, 3, 0])]), 0, 'or where the trunk is not in the level');
  assert.equal(less([trunk, limb([0, 3, 0])], 'asphalt'), 0, 'no other model\'s');
});

test('mesh: a picture goes a whole number of times round a tube', () => {
  const [mesh] = modelMeshes(parseModel({
    ...model([{ id: 'p', shape: 'tube', path: [[0, 0, 0], [0, 2, 0]], radius: [0.4, 0.1], material: 'red' }]),
    materials: { red: { colour: '#ffffff', texture: { file: 'bark.jpg', size: 1 } } },
  }), 'high');
  // 2.5 m round at its widest: 3 whole pictures of 1 m, squeezed a little, so no seam.
  assert.equal(Math.max(...mesh.uvs.filter((_, i) => i % 2 === 0)), 3);
});

test('mesh: round sides are shaded smooth, ends and corners sharp', () => {
  const normals = (parts: unknown[]) => trianglesOf(meshesOf(parts)).flatMap((t) => t.p.map((p, i) => ({ p, n: t.n[i] })));
  for (const { p, n } of normals([{ id: 'c', shape: 'cylinder', radius: 1, height: 2, material: 'red' }])) {
    const upright = Math.abs(n[1]) > 0.5;
    if (upright) assert.ok(nearAll(n, [0, Math.sign(p[1]), 0]));
    else assert.ok(nearAll(n, [p[0], 0, p[2]], 0.01), 'straight out from the axis');
  }
  for (const { p, n } of normals([{ id: 's', shape: 'sphere', radius: 1, material: 'red' }])) assert.ok(nearAll(n, p, 0.05));
});

test('mesh: colours: repeats in turn, sides of a box, and textures in metres', () => {
  const kerb = meshesOf([{ id: 'k', shape: 'box', size: [1, 1, 1], material: ['red', 'white'], repeat: { count: 3, step: [0, 0, 1] } }]);
  assert.deepEqual(kerb.map((m) => [m.part, m.material, m.indices.length / 3]), [['k', 'red', 24], ['k', 'white', 12]]);
  const sign = meshesOf([{ id: 'g', shape: 'group', parts: [{ id: 'b', shape: 'box', size: [2, 1, 0.1], material: 'white', faces: { front: 'red' } }] }]);
  const front = sign.find((m) => m.material === 'red') as PartMesh;
  assert.equal(front.part, 'g/b');
  assert.equal(front.indices.length, 6);
  assert.ok(front.normals.every((v, i) => near(v, i % 3 === 2 ? 1 : 0)));
  // 2 m by 1 m, on a picture that covers half a metre: four repeats by two, its top at v 0 and
  // its left where someone looking at the front has their left (+x).
  const json = parseModel(model([{ id: 'b', shape: 'box', size: [2, 1, 0.1], material: 'wood' }], { materials: { wood: { colour: '#ffffff', texture: { file: 'wood.jpg', size: 0.5 } } } }));
  const [m] = modelMeshes(json, 'high');
  for (let i = 0; i < m.positions.length / 3; i++) {
    if (m.normals[i * 3 + 2] < 0.9) continue;
    assert.ok(nearAll([m.uvs[i * 2], m.uvs[i * 2 + 1]], [(1 - m.positions[i * 3]) * 2, (0.5 - m.positions[i * 3 + 1]) * 2]));
  }
});

test('mesh: low detail leaves out small parts and uses fewer triangles, solid boxes stay', () => {
  for (const m of MODELS) {
    const count = (detail: Detail) => trianglesOf(modelMeshes(m, detail).filter((part) => part.seen !== 'never')).length;
    assert.ok(count('low') <= count('high'), m.id);
    // Many of a thing for maps are drawn at once; of an aircraft, a few.
    assert.ok(count('low') <= (m.placing ? 500 : 1000), `${m.id}: ${count('low')} triangles in low detail`);
  }
  const fence = MODELS.find((m) => m.id === 'chainLinkFence') as typeof MODELS[number];
  assert.ok(modelMeshes(fence, 'high').some((m) => m.part === 'fence/wire'));
  assert.ok(!modelMeshes(fence, 'low').some((m) => m.part === 'fence/wire'));
});

/** A model's box as the physics has it. */
const asStructure = (b: PropBox) => boxStructure({
  x: b.at[0], z: b.at[2], width: b.size[0], length: b.size[2], top: b.at[1] + b.size[1] / 2, bottom: b.at[1] - b.size[1] / 2,
  heading: b.heading, pitch: b.pitch, roll: b.roll, shape: b.shape,
} as ObjectBox);
/** An upright round shape, x and z its half sizes. */
const upright = (x: number, z: number) => ({ along: 1, round: true, ends: [{ at: [0, 0], half: [x, z] }, { at: [0, 0], half: [x, z] }] });

test('solids: boxes hold every point of the solid part drawn (nearly, if round), wherever it is turned or mirrored', () => {
  const place = { at: [2, 1, -1], heading: 0.5, pitch: -0.4, roll: 0.3, mirror: 'x', repeat: { count: 2, step: [0, 3, 0.5] }, solid: true, material: 'red' };
  const shapes: Record<string, unknown>[] = [
    { shape: 'box', size: [1, 0.5, 2] }, { shape: 'cylinder', radius: 0.3, height: 1 }, { shape: 'plate', outline: L, thickness: 0.2 },
    { shape: 'lathe', profile: TYRE }, { shape: 'lathe', profile: TYRE, arc: [-0.5, 1] }, { shape: 'sphere', radius: 0.4 }, { shape: 'sphere', radius: 0.4, stretch: [1, 1.5, 0.7] }, { shape: 'sphere', radius: 0.4, stretch: [1, 0.8, 1.3], dome: true }, { shape: 'tube', radius: 0.05, path: [[0, 0, 0], [0.3, 1, 0.2]] }, { shape: 'tube', radius: [0.3, 0.1], path: [[0, 0, 0], [0.3, 1, 0.2]] },
  ];
  const holds = (b: PropBox, p: Vec3, spare: number) => axesOf(b.heading, b.pitch, b.roll).every((a, k) => Math.abs(dot(sub(p, b.at), a)) <= b.size[k] / 2 + spare);
  for (const shape of shapes) {
    const m = parseModel(model([{ id: 'p', ...place, ...shape }]));
    const boxes = solidBoxes(m);
    // A lathe is followed by a few stretches, a little inside it in places.
    const spare = shape.shape === 'lathe' ? 0.04 : 1e-6;
    if (shape.shape !== 'lathe') assert.equal(boxes.length, shape.shape === 'plate' ? 8 : 'dome' in shape ? 16 : 4); // the L is two pieces, a dome four
    for (const { p } of trianglesOf(modelMeshes(m, 'high'))) {
      for (const c of p) assert.ok(boxes.some((b) => holds(b, c, spare)), `${String(shape.shape)} at ${c.join()}`);
    }
  }
  // A curved wall: solid along its arc and nowhere else, also in its hollow.
  const wall = parseModel(model([{ id: 'w', shape: 'lathe', profile: [[9, 0], [10, 0], [10, 3], [9.5, 3]], arc: [0, Math.PI / 2], material: 'red', solid: true }]));
  const inWall = (r: number, y: number, h: number) => solidBoxes(wall).some((b) => insideStructure(asStructure(b), [r * Math.sin(h), y, r * Math.cos(h)], touch()));
  for (const h of [0.02, 0.4, 0.8, 1.55]) assert.deepEqual([[8.8, 0.1], [9.1, 0.1], [9.9, 0.1], [9.2, 2.9], [9.6, 2.9], [10.2, 2.9]].map(([r, y]) => inWall(r, y, h)), [false, true, true, false, true, false], `at ${h}`);
  for (const h of [-0.05, 1.63, 3]) assert.equal(inWall(9.5, 1, h), false);
  assert.ok(near(modelBounds(wall).min[0], 0, 1e-9) && near(modelBounds(wall).max[2], 10, 1e-9));
  assert.match(problemsOf(model([{ ...wall.parts[0], arc: [1, 0] }])).join(), /arc/);
  // A loft: one shape per stretch, that rises with it, whichever way its sections go: open air under the chute.
  const sections = [{ z: -1, y: 1, width: 0.5, height: 0.1 }, { z: 0, width: 0.6, height: 0.1 }, { z: 1, width: 0.6, height: 0.1 }];
  for (const list of [sections, [...sections].reverse()]) {
    const chute = parseModel(model([{ id: 'c', shape: 'loft', sections: list, material: 'red', solid: true, at: [0, 2, 0], heading: 0.4 }]));
    const boxes = solidBoxes(chute);
    assert.equal(boxes.length, 2);
    const solid = (y: number, z: number) => boxes.some((b) => insideStructure(asStructure(b), [z * Math.sin(0.4), y, z * Math.cos(0.4)], touch()));
    for (const [z, y] of [[-0.9, 2.9], [-0.5, 2.5], [0.5, 2]]) assert.deepEqual([-0.07, -0.03, 0, 0.03, 0.07].map((d) => solid(y + d, z)), [false, true, true, true, false], `as thin as the chute at ${z}`);
    for (const { p } of trianglesOf(modelMeshes(chute, 'high'))) for (const c of p) assert.ok(boxes.some((b) => holds(b, c, 1e-6)), c.join());
  }
  // A bent tube: one box per stretch. A solid group: one box round it all.
  const bent = parseModel(model([{ id: 't', shape: 'tube', radius: 0.05, path: [[0, 0, 0], [0, 1, 0], [1, 1, 0]], material: 'red', solid: true }]));
  assert.deepEqual(solidBoxes(bent).map((b) => b.at), [[0, 0.5, 0], [0.5, 1, 0]]);
  const group = parseModel(model([{ id: 'g', shape: 'group', solid: true, at: [0, 1, 0], parts: [
    { id: 'a', shape: 'box', size: [1, 1, 1], material: 'red' }, { id: 'b', shape: 'box', size: [1, 1, 1], at: [2, 0, 0], material: 'red' }] }]));
  assert.deepEqual(solidBoxes(group), [{ at: [1, 1, 0], size: [3, 1, 1] }]);
  const round = parseModel(model([{ ...group.parts[0], solid: 'round' }]));
  assert.deepEqual(solidBoxes(round), [{ at: [1, 1, 0], size: [3, 1, 1], shape: { ...upright(0.5, 0.5), along: 0 } }]);
  assert.match(problemsOf(model([{ id: 'b', shape: 'box', size: [1, 1, 1], material: 'red', solid: 'round' }])).join(), /solid/);
  assert.deepEqual(modelBounds(group), { min: [-0.5, 0.5, -0.5], max: [2.5, 1.5, 0.5] });
});

test('the catalogue: built-in models give the boxes and footprints the karting circuit counts on', () => {
  const boxesOf = (id: string) => findProp(id)?.boxes;
  assert.deepEqual(boxesOf('kerb'), [{ at: [0, 0.04, 0], size: [0.4, 0.08, 2] }]);
  // Each stack on its own, round: a gap between two is a gap.
  assert.deepEqual(boxesOf('tyreWall'), [-0.7, 0, 0.7].map((z) => ({ at: [0, 0.35, z], size: [0.6, 0.7, 0.6], shape: upright(0.3, 0.3) })));
  assert.deepEqual(boxesOf('pillar'), [{ at: [0, 2.3, 0], size: [0.6, 4.6, 0.6] }]);
  // The footbridge: its deck, and on each side 11 posts and two rails, open between them.
  assert.deepEqual(boxesOf('footbridge')?.[0], { at: [0, 4.8, 0], size: [3, 0.4, 16] });
  assert.equal(boxesOf('footbridge')?.length, 1 + 2 * (11 + 2));
  const { width, length } = findProp('footbridge')?.footprint ?? { width: 0, length: 0 };
  assert.ok(near(width, 3) && near(length, 16));
  // A model that is not for maps is no kind; one that stretches may not have turned boxes.
  const ramp = [{ id: 'r', shape: 'box', size: [1, 0.1, 2], pitch: 0.3, material: 'red', solid: true }];
  assert.equal(modelKind(parseModel(model(ramp))), undefined);
  const kind = modelKind(parseModel(model(ramp, { placing: { surface: 'concrete', stretch: true } })));
  assert.ok(kind);
  assert.match(catalogueProblems([kind]).join(), /cannot be turned/);
});

test('solids: what looks open can be flown through', () => {
  // A 0.3 m wide, 0.15 m high drone going through: whether any box is in the way.
  const free = (id: string, from: Vec3, to: Vec3) => (findProp(id)?.boxes ?? []).every((b) => {
    const s = asStructure(b);
    for (let i = 0; i <= 200; i++) {
      const p = from.map((v, k) => v + (to[k] - v) * i / 200) as Vec3;
      for (const dx of [-0.15, 0, 0.15]) for (const dy of [-0.075, 0, 0.075]) for (const dz of [-0.15, 0, 0.15]) {
        if (insideStructure(s, [p[0] + dx, p[1] + dy, p[2] + dz], touch())) return false;
      }
    }
    return true;
  });
  assert.ok(free('footbridge', [3, 5.65, 0.8], [-3, 5.65, 0.8]), 'over the low rail, between two posts');
  assert.ok(!free('footbridge', [3, 5.65, 0], [-3, 5.65, 0]), 'into a post');
  assert.ok(!free('footbridge', [3, 6.07, 0.8], [-3, 6.07, 0.8]), 'into the handrail');
  assert.ok(free('startGantry', [4, 3, 0], [7, 3, 0]), 'sideways through a tower');
  assert.ok(free('merryGoRound', [0.66, 0.6, 1.5], [0.66, 0.6, -1.5]), 'through a hand rail');
  assert.ok(free('dirtBuggy', [2, 1.1, 0.1], [-2, 1.1, 0.1]), 'through the cage');
  assert.ok(free('pitWall', [-0.75, 0.5, 3], [-0.75, 0.5, -3]), 'under the desk');
});

test('every model file is built in, under its own name', () => {
  const files = readdirSync(new URL('../src/data/models/', import.meta.url)).map((f) => f.replace(/\.json$/, ''));
  assert.deepEqual([...files].sort(), MODELS.map((m) => m.id).sort());
});

test('parseModel: lists every problem, with the part it is in', () => {
  const all = problemsOf({
    version: 2, id: 'my model', source: { origin: 'web', licence: 'CC-BY-NC-4.0' }, colour: 'red',
    materials: { red: { colour: 'red' }, wood: { colour: '#ffffff', texture: { file: 'w.jpg' } }, up: { colour: '#ffffff', texture: { file: '../w.jpg', size: 1 } }, leaf: { colour: '#ffffff', texture: { file: 'w.png', size: 1, cutout: false } } },
    parts: [
      { id: 'a', shape: 'box', size: [1, 0, 1], material: 'red' },
      { id: 'a', shape: 'box', size: [1, 1, 1], material: 'blue', faces: { up: 'red' } },
      { id: 'b', shape: 'blob' },
      { id: 'c', shape: 'sphere', radius: 1, material: 'blue', colour: '#ffffff' },
      { id: 'd', shape: 'sphere', radius: 1, material: 'blue' },
      { id: 'g', shape: 'group', solid: true, parts: [
        { id: 'x', shape: 'plate', outline: [[0, 0], [1, 1], [1, 0], [0, 1]], thickness: 0.1, material: 'red', solid: true },
        { id: 'w', shape: 'tube', path: [[0, 0, 0], [0, 0, 1]], radius: [0.1, 0.1, 0.1], material: 'red' },
        { id: 'y', shape: 'tube', path: [[0, 0, 0], [0, 0, 1], [0, 0.1, 0]], radius: 0.1, material: 'red' },
        { id: 'z', shape: 'lathe', profile: [[0, 0], [1, 0], [1, 1]], material: 'red' },
      ] },
      { id: 'r', shape: 'sphere', radius: 1, material: 'red', repeat: { count: 1e6, step: [1, 0, 0] } },
    ],
  });
  assert.deepEqual(all, [
    'version', 'id', 'colour: unknown field', 'materials.red.colour', 'materials.wood.texture', 'materials.up.texture', 'materials.leaf.texture', 'source.origin', 'source.licence',
    'a.size', 'a: id used twice', 'a.faces', 'b.shape blob', 'c.colour: unknown field', 'd.material: no material blue',
    'g/x.solid: its group is solid already', 'g/x.outline: crosses itself', 'g/w.radius: 3 for 2 points', 'g/y.path: bends too sharply at point 1',
    'g/z.profile: may touch the axis only at both ends', 'r.repeat',
  ]);
  assert.deepEqual(problemsOf([]), ['not an object']);
});

test('bevel: a closed box of the same size with 44 triangles, its normals outwards; plain in low detail', () => {
  const m = parseModel(model([{ id: 'b', shape: 'box', size: [1, 0.4, 2], bevel: 0.05, material: 'red' }]));
  const [high] = modelMeshes(m, 'high'), at = (list: number[], i: number) => list.slice(i * 3, i * 3 + 3) as Vec3;
  assert.equal(high.indices.length / 3, 44);
  assert.equal(modelMeshes(m, 'low')[0].indices.length / 3, 12);
  const edges = new Set<string>();
  for (let i = 0; i < high.indices.length; i += 3) {
    const t = [0, 1, 2].map((k) => high.indices[i + k]), [a, b, c] = t.map((k) => at(high.positions, k));
    const n = cross(sub(b, a), sub(c, a));
    assert.ok(dot(n, a) > 0 && t.every((k) => dot(n, at(high.normals, k)) > 0));
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      assert.ok(!edges.has(`${p}|${q}`));
      edges.add(`${p}|${q}`);
    }
  }
  for (const e of edges) assert.ok(edges.has(e.split('|').reverse().join('|')), e);
  assert.ok(nearAll([0, 1, 2].map((k) => Math.max(...high.positions.filter((_, i) => i % 3 === k))), [0.5, 0.2, 1]));
  // Too much for a thin box: as round as it goes, not inside out.
  const thin = modelMeshes(parseModel(model([{ id: 'b', shape: 'box', size: [1, 0.02, 1], bevel: 0.3, material: 'red' }])), 'high')[0];
  assert.ok(Math.max(...thin.positions) <= 0.5);
});
