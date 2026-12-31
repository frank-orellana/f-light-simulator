// The few nearest trees are models: how many must not depend on the wood, and moving must not make them pop.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Material } from '@babylonjs/core/Materials/material.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';

// The game's own imports leave Babylon's .js out, which Vite adds and Node does not.
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { NearestPlaces, nearestTrees, newSight, picturesOnly, pixelsOf, sightOf, squaresOf } = await import('../src/render/nearestTrees.ts');


/** Places all over a square, the same every time. */
function wood(count: number, size: number) {
  let seed = 1;
  const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  return Float32Array.from({ length: 3 * count }, (_, i) => i % 3 === 1 ? 10 * next() : size * (next() - 0.5));
}

test('the nearest places are those that measuring every one gives, near to far', () => {
  const places = wood(4000, 600), search = new NearestPlaces(places, 12);
  for (const [x, y, z] of [[0, 2, 0], [-250, 40, 120], [299, 0, -299], [330, 5, 0], [900, 0, 0]]) {
    const all = Array.from({ length: 4000 }, (_, i) => Math.hypot(places[3 * i] - x, places[3 * i + 1] - y, places[3 * i + 2] - z)).sort((a, b) => a - b).filter((d) => d < 80);
    const n = search.search(x, y, z, 12, 80);
    assert.equal(n, Math.min(12, all.length));
    for (let i = 0; i < n; i++) {
      const id = search.found[i];
      assert.ok(Math.abs(Math.hypot(places[3 * id] - x, places[3 * id + 1] - y, places[3 * id + 2] - z) - all[i]) < 1e-6);
    }
    assert.ok(Math.abs(search.radius - (all[12] ?? 80)) < 1e-6, 'and how far the first one left out is');
  }
  assert.equal(new NearestPlaces(new Float32Array(0), 12).search(0, 0, 0, 12, 80), 0);
});

test('hundreds of them come near to far too, some hidden, and the first left out is known', () => {
  const places = wood(9000, 700), search = new NearestPlaces(places, 256), hidden = (id: number) => id % 3 === 0;
  for (const [x, y, z] of [[0, 2, 0], [-300, 60, 120], [349, 0, -349]]) {
    const far = (i: number) => (places[3 * i] - x) ** 2 + (places[3 * i + 1] - y) ** 2 + (places[3 * i + 2] - z) ** 2;
    const all = Array.from({ length: 9000 }, (_, i) => i).filter((i) => !hidden(i) && far(i) < 300 ** 2).sort((a, b) => far(a) - far(b));
    assert.equal(search.search(x, y, z, 256, 300, undefined, undefined, hidden), 256);
    assert.deepEqual([...search.found.subarray(0, 256)], all.slice(0, 256));
    assert.ok(Math.abs(search.radius - Math.sqrt(far(all[256]))) < 1e-6);
  }
});

test('a large wood is sorted into squares a little at a time, each place in its own', () => {
  const places = wood(30_000, 3000), steps = squaresOf(places);
  let pauses = 0, step = steps.next();
  for (; !step.done; step = steps.next()) pauses++;
  assert.ok(pauses >= 3 * Math.floor(30_000 / 4096), `${pauses} pauses`);
  const { x0, z0, cell, across, down, starts, order } = step.value;
  assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: 30_000 }, (_, i) => i));
  for (let c = 0; c < across * down; c++) {
    for (let i = starts[c]; i < starts[c + 1]; i++) {
      const id = order[i];
      assert.equal(Math.floor((places[3 * id + 2] - z0) / cell) * across + Math.floor((places[3 * id] - x0) / cell), c);
      if (i > starts[c]) assert.ok(order[i - 1] < id);
    }
  }
});

test('the hand-over lies between two trees, past the first that are always models', () => {
  // From the air, all about as far away.
  const places = wood(4000, 600), search = new NearestPlaces(places, 12), n = search.search(0, 50, 0, 12, 80);
  search.gap(n, 8);
  assert.ok(search.end > search.start && search.end <= search.radius);
  const far = Array.from(search.found.subarray(0, n), (id) => Math.hypot(places[3 * id], places[3 * id + 1] - 50, places[3 * id + 2]));
  assert.ok(far.every((d) => d <= search.start + 1e-4 || d >= search.end - 1e-4), 'no tree is half and half');
  assert.ok(far.filter((d) => d <= search.start + 1e-4).length >= 8);
});

test('the last two are left out of the hand-over, so one that joins pushes out none that shows', () => {
  const places = wood(4000, 600), search = new NearestPlaces(places, 12);
  for (let x = -200; x < 200; x += 10) {
    const n = search.search(x, 3, 0, 12, 80), next = search.found[10];
    search.gap(n, 8);
    assert.ok(search.end <= Math.hypot(places[3 * next] - x, places[3 * next + 1] - 3, places[3 * next + 2]) + 1e-4);
  }
  const few = search.search(0, 3, 0, 12, 12);
  search.gap(few, 0);
  assert.ok(few < 10 && search.end === 12, 'with room for more, all of them are models');
});

test('the farthest model moves no faster than the camera, so no tree pops', () => {
  const search = new NearestPlaces(wood(4000, 600), 12), step = 0.25;
  let before: number | undefined;
  for (let x = -200; x < 200; x += step) {
    search.search(x, 3, 0.3 * x, 12, 80);
    if (before !== undefined) assert.ok(Math.abs(search.radius - before) <= step * Math.hypot(1, 0.3) + 1e-4);
    before = search.radius;
  }
});

/** Turned by `turn` about the vertical, 0.9 rad to each side and 0.5 up and down. */
const facing = (turn: number) => Float32Array.of(Math.sin(turn), 0, Math.cos(turn), 0, 1, 0, Math.cos(0.9), Math.sin(0.9), Math.cos(0.5), Math.sin(0.5));
const ahead = facing(0);

test('most of the models are ahead and reach farther there, and the closest all round stay', () => {
  const places = wood(8000, 800), search = new NearestPlaces(places, 64);
  const round = search.search(0, 2, 0, 64, 150) && search.radius;
  const n = search.search(0, 2, 0, 64, 150, ahead), found = [...search.found.subarray(0, n)];
  const away = (i: number) => Math.hypot(places[3 * i], places[3 * i + 1] - 2, places[3 * i + 2]);
  const inView = (i: number) => {
    const z = places[3 * i + 2];
    return Math.abs(places[3 * i]) < z * Math.tan(0.9) && Math.abs(places[3 * i + 1] - 2) < z * Math.tan(0.5);
  };
  assert.equal(n, 64);
  assert.ok(search.radius > 1.3 * round, `${search.radius} m ahead, ${round} m all round`);
  assert.ok(found.filter(inView).length > 0.5 * n);
  for (let i = 0; i < 8000; i++) {
    if (away(i) < 7 || inView(i) && away(i) < search.radius - 1e-3) assert.ok(found.includes(i), `tree ${i}, ${away(i)} m away`);
  }
});

test('from the air the ground under the picture takes few of the models', () => {
  // 55 m up, looking 14 degrees down: the picture's lower edge meets the ground 64 m ahead, the margin's 40 m, a tree's crown there some 20 m.
  const places = wood(8000, 800), search = new NearestPlaces(places, 64), down = 0.25;
  const sight = Float32Array.of(0, -Math.sin(down), Math.cos(down), 0, Math.cos(down), Math.sin(down), Math.cos(0.98), Math.sin(0.98), Math.cos(0.62), Math.sin(0.62));
  const n = search.search(0, 55, 0, 64, 300, sight), found = [...search.found.subarray(0, n)];
  assert.equal(n, 64);
  assert.ok(found.filter((i) => places[3 * i + 2] > 20).length > 0.95 * n, 'nearly all of them ahead');
});

test('turning the camera moves the hand-over little by little', () => {
  const search = new NearestPlaces(wood(8000, 800), 64), step = 0.01;
  let before: number | undefined;
  for (let turn = 0; turn < 6.28; turn += step) {
    search.search(0, 2, 0, 64, 150, facing(turn));
    if (before !== undefined) assert.ok(Math.abs(search.radius - before) < 4 * step * search.radius);
    before = search.radius;
  }
});

test('with a shape, the models are those its smallest copies hold, within reach', () => {
  const places = wood(12000, 1400), search = new NearestPlaces(places, 64), from = [30, 60, -20];
  for (const [turn, fill, bend] of [[0, 150, 6], [2, 40, 1.2], [-1, 450, 20], [0.7, 900, 3]]) {
    const curve = Float32Array.of(Math.sin(turn), Math.cos(turn), fill, bend), sight = facing(turn);
    const hidden = (id: number) => id % 5 === 0;
    // Every tree measured, as the shader does.
    const far = Array.from({ length: 12000 }, (_, i) => {
      const [dx, dy, dz] = [0, 1, 2].map((k) => places[3 * i + k] - from[k]), along = dx * Math.sin(turn) + dz * Math.cos(turn), side = dx * Math.cos(turn) - dz * Math.sin(turn);
      const out = Math.max(Math.abs(side) * Math.cos(0.9) - along * Math.sin(0.9), Math.abs(dy + 8) * Math.cos(0.5) - along * Math.sin(0.5)) - 8;
      const cost = (along - fill + Math.hypot(along - fill, Math.sqrt(bend) * side)) / 2 + 6 * Math.max(out, 0);
      return { i, cost: Math.hypot(dx, dy, dz) < 500 && !hidden(i) ? cost : Infinity };
    }).sort((a, b) => a.cost - b.cost);
    const n = search.search(from[0], from[1], from[2], 64, 500, sight, curve, hidden);
    assert.equal(n, 64);
    assert.ok(Math.abs(search.radius - far[64].cost) < 1e-2, `${search.radius} m, ${far[64].cost} m`);
    const found = new Set(search.found.subarray(0, n));
    for (const { i, cost } of far.slice(0, 64)) assert.ok(found.has(i) || cost > search.radius - 1e-2);
  }
  const few = search.search(5000, 60, 0, 64, 500, ahead, Float32Array.of(0, 1, 100, 4));
  assert.deepEqual([few, search.radius], [0, 0], 'none within reach');
});

const { isBatched } = await import('../src/render/batch.ts');
const { createTreeFocus, FOCUS } = await import('../src/render/treeFocus.ts');
const { CoverGrid } = await import('../src/render/coverGrid.ts');

test('the shape lies where the eyes are: ahead in straight flight, into the turn and nearer in a banked one', () => {
  const scene = new Scene(new NullEngine()), camera = new FreeCamera('camera', new Vector3(0, 50, 0), scene), plane = new TransformNode('plane', scene);
  camera.fov = 1.2;
  /** 3 s of flight at `rate` rad/s to the right, banked, looking down by 0.2 rad: the last shape. */
  function fly(view: 'cockpit' | 'chase', rate: number, bank: number) {
    const focus = createTreeFocus();
    let curve, yaw = 0;
    for (let t = 0; t < 180; t++) {
      yaw = rate * t / 60;
      plane.rotationQuaternion = Quaternion.RotationYawPitchRoll(yaw, 0, -bank);
      camera.rotationQuaternion = Quaternion.RotationYawPitchRoll(yaw, 0.2, 0);
      camera.computeWorldMatrix();
      curve = focus.update(1 / 60, view, camera, plane, 0);
    }
    const [x, z, from] = curve!;
    return { turned: Math.atan2(x, z) - yaw, focal: from / FOCUS[view]!.fill };
  }
  const far = 50 / Math.tan(0.2), straight = fly('cockpit', 0, 0), right = fly('cockpit', 0.2, 0.6), left = fly('cockpit', -0.2, 0.6), behind = fly('chase', 0.2, 0.6);
  assert.ok(Math.abs(straight.turned) < 1e-3 && Math.abs(straight.focal - far) < 1);
  assert.ok(Math.abs(right.turned - 0.5) < 0.01, `${right.turned} rad: where it points in 2.5 s`);
  assert.ok(Math.abs(left.turned + 0.5) < 0.01);
  assert.ok(right.focal < 0.6 * far && Math.abs(right.focal - left.focal) < 1);
  assert.ok(Math.abs(behind.turned - 0.4) < 0.01 && Math.abs(behind.focal - far) < 1, 'the camera behind keeps its distance');
  assert.equal(createTreeFocus().update(1 / 60, 'ground', camera, plane, 0), undefined);
  assert.equal(createTreeFocus(null).update(1 / 60, 'chase', camera, plane, 0), undefined);
});

test('a tree is hidden only when all of it is behind what covers the view', () => {
  const grid = new CoverGrid(40, 20);
  grid.set((at) => at % 40 >= 10 && at % 40 < 30 && at < 40 * 12); // its lower part, 10 squares from each side
  assert.ok(grid.hides(0, -0.5, 0.1, 0.1));
  assert.ok(grid.hides(-0.4, -0.5, 0.04, 0.1), 'up to a square from its edge');
  assert.ok(!grid.hides(-0.47, -0.5, 0.04, 0.1), 'not on it');
  assert.ok(!grid.hides(0, 0.2, 0.1, 0.2), 'its top shows');
  assert.ok(grid.hides(0, -0.95, 0.1, 0.2), 'the rest of it is out of the picture');
  assert.ok(!grid.hides(0, -1.5, 0.1, 0.2), 'all of it is: not for this to say');
});

test('kinds are drawn a material at a time, those with trees alone, and wood after the leaves of every one', () => {
  const scene = new Scene(new NullEngine()), paint = (name: string, mode: number) => {
    const material = new StandardMaterial(name, scene);
    material.transparencyMode = mode;
    return material;
  };
  const wood = paint('wood', Material.MATERIAL_OPAQUE), leaves = [paint('leaves', Material.MATERIAL_ALPHATEST), paint('needles', Material.MATERIAL_ALPHATEST), paint('unused', Material.MATERIAL_ALPHATEST)];
  // The last two have no trees; the second has the nearest, and the first shares its leaves' picture.
  const kinds = [0, 0, 1, 1, 2].map((picture, k) => [wood, leaves[picture]].map((material) => Object.assign(MeshBuilder.CreateBox(`${material.name}${k}`, {}, scene), { material })));
  const treeAt = (i: number) => ({ kind: [1, 0, 2][i % 3], matrix: Matrix.Translation(0, 0, 10 + 5 * i), looks: [[0, 1, 0, 1]] });
  const trees = nearestTrees(kinds, 8, new StandardMaterial('pictures', scene), undefined, 8, treeAt, 150), eye = Vector3.Zero();
  for (let i = 0; i < 8; i++) trees.add(treeAt(i).matrix, treeAt(i).kind);
  [...trees.build()];
  const hosts = [...trees.meshes] as (Mesh & { parts: Mesh[] })[];
  assert.equal(hosts.length, 4, 'one for each material');
  assert.ok(hosts.every((host) => !host.isVisible), 'none before the first choice');
  trees.update(eye, eye, new FreeCamera('camera', eye, scene));
  const drawn = Object.fromEntries(hosts.filter((host) => host.isVisible).map((host) => [host.material!.name, [host.getBoundingInfo().boundingSphere.centerWorld.length(), ...host.parts.map((mesh) => mesh.name)]]));
  assert.deepEqual(drawn, { leaves: [10, 'leaves1', 'leaves0'], needles: [20, 'needles2'], wood: [45, 'wood1', 'wood0', 'wood2'] }, 'leaves by their nearest tree, wood by the farthest of all; the nearest kind first');
  for (const mesh of hosts) assert.ok(mesh.material!.needAlphaTestingForMesh(mesh), 'sorted together');
  assert.ok(kinds.flat().every(isBatched), 'cameras do not look through the kinds');
});

test('the nearest trees are drawn by count, sent to the graphics card only when they change', () => {
  const scene = new Scene(new NullEngine()), kinds = [0, 1].map((k) => {
    const mesh = MeshBuilder.CreateBox(`tree${k}`, {}, scene);
    mesh.material = new StandardMaterial(`leaves${k}`, scene);
    return [mesh];
  });
  const camera = new FreeCamera('camera', new Vector3(50, 0, -300), scene); // all of them in its view
  let asked = 0;
  const treeAt = (i: number) => {
    asked++;
    return { kind: i % 2, matrix: Matrix.Translation(5 * (i % 20), 0, 5 * Math.floor(i / 20)), looks: [[0, 1, 0, 1], [1, 0, 0, 1]] };
  };
  const trees = nearestTrees(kinds, 8, new StandardMaterial('pictures', scene), undefined, 400, treeAt, 150);
  let sent = 0;
  for (const [mesh] of kinds) {
    const send = mesh.thinInstanceBufferUpdated.bind(mesh);
    mesh.thinInstanceBufferUpdated = (kind) => { sent++; send(kind); };
  }
  for (let i = 0; i < 400; i++) trees.add(treeAt(i).matrix, i % 2);
  [...trees.build()];
  const drawn = () => kinds.reduce((sum, [mesh]) => sum + (mesh.isVisible ? mesh.thinInstanceCount : 0), 0);

  trees.update(new Vector3(21, 2, 21), new Vector3(91, 2, 91), camera);
  assert.equal(drawn(), 8, 'six round the camera and two round the aircraft');
  trees.update(new Vector3(21, 2, 21), new Vector3(21, 2, 21), camera);
  assert.equal(drawn(), 8, 'all of them round the camera, with the aircraft there');
  const sight = sightOf(camera, newSight());
  assert.deepEqual([...sight.subarray(0, 6)].map((v) => v + 0), [0, 0, 1, 0, 1, 0]);
  assert.ok(sight[8] < Math.cos(camera.fov / 2) && sight[6] < sight[8], 'wider than the picture, and as wide as it is');
  sent = asked = 0;
  trees.update(new Vector3(21.01, 2, 21), new Vector3(21, 2, 21), camera);
  assert.equal(sent, 0, 'the same trees: nothing to send');
  trees.show(1);
  trees.update(new Vector3(21.01, 2, 21), new Vector3(21, 2, 21), camera);
  assert.ok(sent > 0, 'another season: other tints, with the camera still');
  assert.equal(asked, 0, 'a tree still near is not made again');

  trees.update(new Vector3(5000, 2, 0), new Vector3(5000, 2, 0), camera);
  assert.equal(drawn(), 0, 'none within reach');
  trees.showAll(false);
  trees.update(new Vector3(21, 2, 21), new Vector3(21, 2, 21), camera);
  assert.equal(drawn(), 0);
  trees.dispose();
  assert.equal(scene.meshes.length, 0);
});

test('in flight each tree is asked for once as it comes near, and stands and looks as it should', () => {
  const scene = new Scene(new NullEngine()), camera = new FreeCamera('camera', new Vector3(0, 0, -2000), scene) /* all in its view */, places = wood(3000, 900), KINDS = 3, sent = new Map<string, Float32Array>();
  const kinds = Array.from({ length: KINDS }, (_, k) => {
    const mesh = MeshBuilder.CreateBox(`tree${k}`, {}, scene);
    mesh.material = new StandardMaterial(`leaves${k}`, scene);
    const set = mesh.thinInstanceSetBuffer.bind(mesh);
    mesh.thinInstanceSetBuffer = (name, data, ...rest) => { sent.set(`${name}${k}`, data!); set(name, data, ...rest); };
    return [mesh];
  });
  let asked: number[] = [];
  const treeAt = (i: number) => {
    asked.push(i);
    return { kind: i % KINDS, matrix: Matrix.Scaling(1 + i % 7, 5 + i % 11, 1).setTranslationFromFloats(places[3 * i], places[3 * i + 1], places[3 * i + 2]), looks: [[i, 0, 0, 1], [0, i, 0, 1]] };
  };
  const trees = nearestTrees(kinds, 24, new StandardMaterial('pictures', scene), undefined, 3000, treeAt, 150);
  for (let i = 0; i < 3000; i++) trees.add(treeAt(i).matrix, i % KINDS);
  [...trees.build()];
  let before = new Set<number>(), came = 0;
  for (let frame = 0; frame < 400; frame++) {
    const look = frame < 200 ? 0 : 1, eye = new Vector3(2.5 * frame - 500, 20, 100 * Math.sin(frame / 30)); // in from outside the wood, and out again
    if (frame === 200) trees.show(1);
    asked = [];
    trees.update(eye, eye.add(new Vector3(frame % 90, 0, 0)), camera);
    const drawn = new Set<number>();
    for (const [i, [mesh]] of kinds.entries()) {
      const matrices = sent.get(`matrix${i}`)!, tint = sent.get(`tint${i}`)!;
      for (let n = 0; mesh.isVisible && n < mesh.thinInstanceCount; n++) {
        const id = tint[4 * n + look], { matrix: { m } } = treeAt(id);
        asked.pop();
        assert.ok(i === id % KINDS && !drawn.has(id));
        drawn.add(id);
        for (let k = 0; k < 16; k++) {
          const from = k === 12 ? mesh.position.x : k === 13 ? mesh.position.y : k === 14 ? mesh.position.z : 0;
          assert.ok(Math.abs(matrices[16 * n + k] + from - m[k]) < 1e-3, `tree ${id}, ${k}`);
        }
      }
    }
    assert.deepEqual(asked.toSorted((a, b) => a - b), [...drawn].filter((id) => !before.has(id)).sort((a, b) => a - b), `frame ${frame}: the newcomers only`);
    came += asked.length;
    before = drawn;
  }
  assert.ok(came > 200, `${came} came`);
});

test('in VR the view holds what each eye sees, however wide the headset and wherever its eyes look', () => {
  const scene = new Scene(new NullEngine()), head = new FreeCamera('head', Vector3.Zero(), scene), turn = Quaternion.RotationYawPitchRoll(0.7, 0.2, 0);
  head.rotationQuaternion = turn.clone();
  head.computeWorldMatrix();
  for (const [outer, inner, high, cant] of [[0.96, 0.75, 0.9, 0], [1.1, 0.7, 1.15, 0.1]]) {
    head.rigCameras.length = 0;
    for (const side of [-1, 1]) {
      const eye = new FreeCamera('eye', Vector3.Zero(), scene, false), left = Math.tan(side < 0 ? outer : inner), right = Math.tan(side < 0 ? inner : outer), up = Math.tan(high), down = Math.tan(0.6);
      eye.rotationQuaternion = turn.multiply(Quaternion.RotationYawPitchRoll(side * cant, 0, 0));
      eye.computeWorldMatrix();
      eye.freezeProjectionMatrix(Matrix.FromValues(2 / (left + right), 0, 0, 0, 0, 2 / (up + down), 0, 0, (left - right) / (left + right), (down - up) / (up + down), 1, 1, 0, 0, -0.1, 0));
      head.rigCameras.push(eye);
    }
    const sight = sightOf(head, newSight(), 0.05), across = Math.acos(sight[6]), up = Math.acos(sight[8]);
    assert.ok(across >= outer + cant && across < 1.4, `${across} rad to the side`);
    assert.ok(up >= high && up < 1.4, `${up} rad up`);
  }
});

// Without the size of a tree's picture, or with one of so few pixels that a tree is better as a model wherever it stands.
for (const detail of [undefined, () => 1e-3]) test(`all along a flight the models are, of the trees that measuring every one gives, those in view, and with nothing moving none is looked for${detail ? ', by poor pictures' : ''}`, () => {
  const ALL = 6000, MODELS = 48, REACH = 260, places = wood(ALL, 1200), scene = new Scene(new NullEngine());
  const mesh = MeshBuilder.CreateBox('tree', {}, scene), camera = new FreeCamera('camera', Vector3.Zero(), scene), plane = new TransformNode('plane', scene), focus = createTreeFocus();
  mesh.material = new StandardMaterial('leaves', scene);
  let tints!: Float32Array, searches = 0;
  const set = mesh.thinInstanceSetBuffer.bind(mesh), search = NearestPlaces.prototype.search;
  mesh.thinInstanceSetBuffer = (name, data, ...rest) => { if (name === 'tint') tints = data as Float32Array; set(name, data, ...rest); };
  NearestPlaces.prototype.search = function (...asked) { searches++; return search.apply(this, asked); };
  const treeAt = (i: number) => ({ kind: 0, matrix: Matrix.Translation(places[3 * i], places[3 * i + 1], places[3 * i + 2]), looks: [[i, 0, 0, 1]] });
  const trees = nearestTrees([[mesh]], MODELS, new StandardMaterial('pictures', scene), detail, ALL, treeAt, REACH);
  for (let i = 0; i < ALL; i++) trees.add(treeAt(i).matrix, 0);
  [...trees.build()];
  const sight = newSight(), hides = ([x, , z]: ArrayLike<number> & Iterable<number>) => (Math.round(x + camera.position.x) + Math.round(z + camera.position.z)) % 4 === 0;
  /** The nearest to a point, every tree measured as the shader does. */
  function nearest(p: Vector3, most: number, curve?: Float32Array, hidden?: typeof hides, sight?: Float32Array) {
    const far = Array.from({ length: ALL }, (_, i) => {
      const dx = places[3 * i] - p.x, dy = places[3 * i + 1] - p.y, dz = places[3 * i + 2] - p.z, away = Math.hypot(dx, dy, dz);
      if (away >= REACH || hidden?.([dx, dy, dz])) return { i, d: Infinity };
      let d = away;
      if (curve) {
        const along = dx * curve[0] + dz * curve[1] - curve[2], side = dx * curve[1] - dz * curve[0];
        d = (along + Math.sqrt(along * along + curve[3] * side * side)) / 2;
      }
      if (sight) {
        const [ax, ay, az, ux, uy, uz, ca, sa, ch, sh] = sight, middle = dy + 8, along = dx * ax + middle * ay + dz * az;
        const across = Math.abs(dx * (uy * az - uz * ay) + middle * (uz * ax - ux * az) + dz * (ux * ay - uy * ax)) * ca - along * sa;
        d += 6 * Math.max(Math.max(across, Math.abs(dx * ux + middle * uy + dz * uz) * ch - along * sh) - 8, 0);
      }
      return { i, d: curve || d < REACH ? d : Infinity };
    }).filter(({ d }) => d < Infinity).sort((a, b) => a.d - b.d);
    return far.slice(0, most).map(({ i }) => i);
  }
  /** Whether a camera sees some of a tree 1 m tall, by its own picture. */
  function sees(camera: FreeCamera, i: number) {
    const { m } = camera.getViewMatrix(true), up = Math.tan(camera.fov / 2), wide = up * camera.getEngine().getAspectRatio(camera);
    return [0, 1].some((top) => {
      const [x, y, z] = [places[3 * i], places[3 * i + 1] + top, places[3 * i + 2]];
      const [a, b, c] = [0, 1, 2].map((k) => x * m[k] + y * m[4 + k] + z * m[8 + k] + m[12 + k]);
      return c > 0 && Math.abs(a) < c * wide && Math.abs(b) < c * up;
    });
  }
  let x = -300, z = -450, yaw = 0, few = 0, chosen = 0, sent = 0;
  for (let frame = 0; frame < 600; frame++) {
    // Chase, cockpit and from the ground in turns, out of the wood and back, and once put somewhere else.
    const view = (['chase', 'cockpit', 'ground'] as const)[Math.floor(frame / 40) % 3], y = view === 'ground' ? 2 : 40 + 20 * Math.sin(frame / 25), rate = 0.8 * Math.sin(frame / 30);
    yaw += rate / 20;
    x += 1.5 * Math.sin(yaw) + (frame === 300 ? 250 : 0);
    z += 1.5 * Math.cos(yaw);
    if (frame === 450) x = 640;
    plane.position.set(x + (view === 'ground' ? 70 : 0), y, z);
    plane.rotationQuaternion = Quaternion.RotationYawPitchRoll(yaw, 0, -rate);
    camera.position.set(x, y + 1, z);
    camera.rotationQuaternion = Quaternion.RotationYawPitchRoll(yaw, 0.1, view === 'cockpit' ? -rate : 0);
    camera.computeWorldMatrix();
    const curve = focus.update(1 / 20, view, camera, plane, 0), hidden = view === 'cockpit' ? hides : undefined, forAircraft = view === 'ground' ? Math.round(MODELS / 4 * Math.min(Vector3.Distance(camera.position, plane.position) / 80, 1)) : 0;
    const share = view === 'ground' ? forAircraft : Math.round(MODELS / 4 / 80);
    trees.update(camera.position, plane.position, camera, curve, hidden);
    const drawn = mesh.isVisible ? Array.from({ length: mesh.thinInstanceCount }, (_, i) => tints[4 * i]) : [];
    const mine = new Set([...nearest(camera.position, MODELS - share, curve, hidden, sightOf(camera, sight)), ...nearest(plane.position, share)]);
    assert.ok(drawn.every((i) => mine.has(i)) && new Set(drawn).size === drawn.length, `frame ${frame}, ${view}`);
    const left = [...mine].filter((i) => !drawn.includes(i));
    assert.ok(!left.some((i) => sees(camera, i)), `frame ${frame}, ${view}: one in view is not drawn`);
    chosen += mine.size;
    sent += drawn.length;
    if (mine.size < MODELS / 2) few++;
    searches = 0;
    trees.update(camera.position, plane.position, camera, curve);
    trees.update(camera.position, plane.position, camera, curve);
    assert.ok(searches <= (hidden ? 2 : 0) , `${searches} searches with nothing moving`);
  }
  assert.ok(sent < 0.7 * chosen, `${sent} of ${chosen} drawn`);
  assert.ok(few > 20, `${few} frames with few trees about`);
  NearestPlaces.prototype.search = search;
});

test('a camera of pictures only is told of no models, so every tree has its picture there', () => {
  const scene = new Scene(new NullEngine()), camera = new FreeCamera('camera', new Vector3(0, 1, -20), scene), radio = new FreeCamera('radio', Vector3.Zero(), scene);
  const mesh = MeshBuilder.CreateBox('leaves', {}, scene), pictures = new StandardMaterial('pictures', scene);
  mesh.material = new StandardMaterial('leaves', scene);
  const treeAt = (i: number) => ({ kind: 0, matrix: Matrix.Translation(3 * i, 0, 0), looks: [[1, 1, 1, 1]] });
  const trees = nearestTrees([[mesh]], 4, pictures, undefined, 9, treeAt, 100);
  for (let i = 0; i < 9; i++) trees.add(treeAt(i).matrix, 0);
  [...trees.build()];
  camera.computeWorldMatrix();
  trees.update(camera.position, new Vector3(0, 5, 90), camera);
  picturesOnly(radio);
  const plugin = pictures.pluginManager!.getPlugin('NearestFade')!;
  const reaches = [camera, radio].map((active) => {
    const far: Record<string, number> = {};
    scene.activeCamera = active;
    plugin.bindForSubMesh({ updateFloat4: (name: string, _x: number, _y: number, _z: number, w: number) => { far[name] = w; }, updateFloat3() {} } as never, scene, scene.getEngine() as never, mesh.subMeshes[0]);
    return [far.nearestEye, far.nearestAircraft];
  });
  assert.ok(reaches[0].every((far) => far > 0), `${reaches[0]}`);
  assert.deepEqual(reaches[1], [0, 0]);
  assert.deepEqual([...trees.meshes].map(({ material }) => material), [mesh.material], 'and its models can be told from the rest');
});

/** A wood of trees 4 to 22 m tall, whose pictures have `detail` pixels a metre of the model (0: that does not count), seen by a camera `high` pixels tall. */
function sizedWood(all: number, size: number, count: number, high: number, detail = 172) {
  const engine = new NullEngine({ renderWidth: 2 * high, renderHeight: high, textureSize: 512, deterministicLockstep: false, lockstepMaxSteps: 4 }), scene = new Scene(engine);
  engine.getDeltaTime = () => 1000 / 60;
  const mesh = MeshBuilder.CreateBox('tree', {}, scene), pictures = new StandardMaterial('pictures', scene), camera = new FreeCamera('camera', Vector3.Zero(), scene), places = wood(all, size);
  mesh.material = new StandardMaterial('leaves', scene);
  let tints!: Float32Array, sends = 0;
  const set = mesh.thinInstanceSetBuffer.bind(mesh), send = mesh.thinInstanceBufferUpdated.bind(mesh);
  mesh.thinInstanceSetBuffer = (name, data, ...rest) => { if (name === 'tint') tints = data as Float32Array; set(name, data, ...rest); };
  mesh.thinInstanceBufferUpdated = (kind) => { sends++; send(kind); };
  const tall = (i: number) => 4 + i * 7 % 19;
  const treeAt = (i: number) => ({ kind: 0, matrix: Matrix.Scaling(0.8 * tall(i), tall(i), 0.8 * tall(i)).setTranslationFromFloats(places[3 * i], 0, places[3 * i + 2]), looks: [[i, 0, 0, 1]] });
  const trees = nearestTrees([[mesh]], count, pictures, detail ? () => detail : undefined, all, treeAt, 500);
  for (let i = 0; i < all; i++) trees.add(treeAt(i).matrix, 0);
  [...trees.build()];
  const plugin = pictures.pluginManager!.getPlugin('NearestFade')!, given: Record<string, number[]> = {};
  const take = (name: string, ...numbers: number[]) => { given[name] = numbers; };
  return {
    camera, trees, places, tall, sends: () => sends,
    drawn: () => new Set(mesh.isVisible ? Array.from({ length: mesh.thinInstanceCount }, (_, i) => tints[4 * i]) : []),
    /** Farther than this, m, the picture of tree i has a pixel for each of the screen's. */
    sharp: (i: number) => high / 2 / Math.tan(camera.fov / 2) / detail * tall(i),
    /** How much of each tree is its model, 0..1, as the shader works it out. */
    shares() {
      scene.activeCamera = camera;
      plugin.bindForSubMesh({ updateFloat4: take, updateFloat3: take } as never, scene, scene.getEngine() as never, mesh.subMeshes[0]);
      if (!given.nearestEye[3] && !given.nearestAircraft[3]) return new Float32Array(all); // the shader reads no more, nor is it given
      const { nearestEye: e, nearestAircraft: a, nearestStarts: s, nearestAhead: [ax, ay, az], nearestUp: [ux, uy, uz], nearestView: [ca, sa, ch, sh], nearestCurve: c } = given;
      const part = (radius: number, start: number, far: number) => (radius > 0 ? Math.min(Math.max((radius - far) / (radius - start), 0), 1) : 0);
      return Float32Array.from({ length: all }, (_, i) => {
        const dx = places[3 * i] - e[0], dy = -e[1], dz = places[3 * i + 2] - e[2], own = s[3] * tall(i), away = Math.hypot(dx, dy, dz);
        const sharp = s[3] < 0 ? 1 : Math.min((own - Math.hypot(dx, dy + tall(i) / 2, dz)) / Math.min(4, 0.1 * own), 1);
        if (Math.max(e[3], a[3]) <= 0 || sharp <= 0) return 0;
        const y = dy + 8, along = dx * ax + y * ay + dz * az, side = Math.abs(dx * (uy * az - uz * ay) + y * (uz * ax - ux * az) + dz * (ux * ay - uy * ax)) * ca - along * sa;
        const out = 6 * Math.max(Math.max(side, Math.abs(dx * ux + y * uy + dz * uz) * ch - along * sh) - 8, 0);
        const beyond = dx * c[0] + dz * c[1] - c[2], far = c[3] < 0 ? away : (beyond + Math.sqrt(beyond * beyond + c[3] * (dx * c[1] - dz * c[0]) ** 2)) / 2;
        const within = c[3] < 0 ? 1 : Math.min(Math.max((s[2] - away) / 20, 0), 1);
        return sharp * Math.max(within * part(e[3], s[0], far + out), part(a[3], s[1], Math.hypot(places[3 * i] - a[0], a[1], places[3 * i + 2] - a[2])));
      });
    },
  };
}

test('a tree is a model only where its picture has fewer pixels than the screen shows it with, whatever its size, the screen and the zoom', () => {
  for (const [high, fov, detail] of [[280, 0.8, 172], [1080, 0.8, 172], [1080, 0.2, 172], [1080, 0.8, 86]]) {
    const { camera, trees, places, tall, sharp, drawn, shares } = sizedWood(12000, 1000, 256, high, detail);
    camera.fov = fov;
    camera.position.y = 2;
    camera.computeWorldMatrix();
    trees.update(camera.position, camera.position, camera);
    const models = drawn(), part = shares();
    let some = 0;
    for (let i = 0; i < 12000; i++) {
      const far = Math.min(sharp(i), 500), away = Math.hypot(places[3 * i], tall(i) / 2 - 2, places[3 * i + 2]), size = `${tall(i)} m tall, ${away} m away, ${far} m`;
      if (away > far) assert.ok(!models.has(i) && !part[i], size);
      else if (away < 0.9 * far - 4 && places[3 * i + 2] * Math.tan(fov / 2) > Math.abs(places[3 * i]) && part[i]) { assert.ok(models.has(i) && part[i] === 1, size); some++; }
    }
    assert.ok(some > 0, `${some} models at ${high} px, ${fov} rad`);
  }
});

test('with no tree near enough none is sent or drawn, and the aircraft is not looked about', () => {
  const { camera, trees, drawn, sends, shares } = sizedWood(3000, 500, 32, 280), search = NearestPlaces.prototype.search, plane = new Vector3();
  let searches = 0;
  NearestPlaces.prototype.search = function (...asked) { searches++; return search.apply(this, asked); };
  for (let frame = 0; frame < 60; frame++) {
    camera.position.set(frame, 80, 0);
    camera.computeWorldMatrix();
    trees.update(camera.position, plane.set(frame, 60, 40), camera);
  }
  NearestPlaces.prototype.search = search;
  assert.deepEqual([searches, sends(), drawn().size, [...trees.meshes].some((host) => host.isVisible), shares().some((share) => share > 0)], [60, 0, 0, false, false]);
});

test('no tree in view pops in flight, nor comes and goes where the camera trembles', () => {
  // In the last the count alone says which are models; in the one before the picture is too poor to matter.
  for (const [count, high, y, detail] of [[32, 280, 2, 172], [32, 280, 15, 172], [64, 600, 2, 172], [256, 1080, 40, 172], [64, 600, 2, 1e-3], [64, 600, 2, 0]]) {
    const { camera, trees, places, tall, shares, drawn, sends } = sizedWood(6000, 700, count, high, detail);
    let before: Float32Array | undefined, pops = 0, models = 0;
    for (let frame = 0; frame < 400; frame++) {
      const yaw = 0.6 * Math.sin(frame / 80);
      camera.position.set(camera.position.x + 0.25 * Math.sin(yaw), y, camera.position.z + 0.25 * Math.cos(yaw));
      camera.rotation.set(0.1, yaw, 0);
      camera.computeWorldMatrix();
      trees.update(camera.position, camera.position, camera);
      const now = shares(), there = drawn();
      for (let i = 0; i < now.length; i++) {
        const dx = places[3 * i] - camera.position.x, dy = tall(i) / 2 - y, dz = places[3 * i + 2] - camera.position.z;
        if (dx * Math.sin(yaw) + dz * Math.cos(yaw) < 0.93 * Math.hypot(dx, dy, dz)) continue; // to the picture's side or behind
        if (now[i] > 0) { assert.ok(there.has(i), `tree ${i} is neither`); models++; }
        if (before && Math.abs(now[i] - before[i]) > 0.4) pops++;
      }
      before = now;
    }
    assert.ok(models > 100 && pops === 0, `${pops} pops at ${high} px, ${models} models`);
    const { x, z } = camera.position;
    for (let frame = 0; frame < 60; frame++) trees.update(camera.position.set(x, y, z), camera.position, camera);
    const settled = sends();
    for (let frame = 0; frame < 60; frame++) trees.update(camera.position.set(x + 0.2 * (frame % 2), y, z), camera.position, camera);
    assert.ok(sends() - settled <= 1, `${sends() - settled} times sent`);
  }
});

test('where the picture does not count, as many trees as may be are models, far from the camera and about the aircraft, however good the picture', () => {
  const { camera, trees, places, drawn } = sizedWood(3000, 900, 32, 280, 0), plane = new Vector3(0, 60, 400), flat = (i: number, p: Vector3) => Math.hypot(places[3 * i] - p.x, places[3 * i + 2] - p.z);
  camera.position.y = 80;
  camera.rotation.x = 0.5;
  camera.computeWorldMatrix();
  trees.update(camera.position, plane, camera);
  const models = [...drawn()], near = Array.from({ length: 3000 }, (_, i) => i).sort((a, b) => flat(a, plane) - flat(b, plane)).slice(0, 8);
  assert.ok(near.every((i) => models.includes(i)), 'a quarter are the nearest to the aircraft');
  assert.ok(models.filter((i) => !near.includes(i)).length > 12, 'most of the rest are ahead of the camera');
});

test('what a camera draws a metre with: its height, its share of the screen and its zoom, or an eye\'s', () => {
  const scene = new Scene(new NullEngine({ renderWidth: 800, renderHeight: 600, textureSize: 512, deterministicLockstep: false, lockstepMaxSteps: 4 })), camera = new FreeCamera('camera', Vector3.Zero(), scene);
  camera.fov = 2 * Math.atan(0.5);
  assert.ok(Math.abs(pixelsOf(camera) - 600) < 1e-6);
  camera.viewport.height = 0.5;
  assert.ok(Math.abs(pixelsOf(camera) - 300) < 1e-6);
  const eye = new FreeCamera('eye', Vector3.Zero(), scene, false);
  eye.freezeProjectionMatrix(Matrix.FromValues(1, 0, 0, 0, 0, -0.8, 0, 0, 0, 0, 1, 1, 0, 0, -0.1, 0));
  eye.outputRenderTarget = { getRenderHeight: () => 2000, dispose() {} } as never;
  camera.rigCameras.push(eye);
  assert.ok(Math.abs(pixelsOf(camera) - 800) < 1e-3);
});
