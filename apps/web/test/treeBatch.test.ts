import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { StandardMaterial } = await import('@babylonjs/core/Materials/standardMaterial');
const { Matrix, Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { Mesh } = await import('@babylonjs/core/Meshes/mesh');
const { CreateBox } = await import('@babylonjs/core/Meshes/Builders/boxBuilder');
const { createTreeBatches, skipTiles } = await import('../src/render/treeBatch.ts');
const { fadeWithDistance } = await import('../src/render/distanceFade.ts');
const { isBatched } = await import('../src/render/batch.ts');
const { createTreeGather } = await import('../src/render/treeGather.ts');
const { freezeStill, instances } = await import('../src/render/tiles.ts');
const { asBuilt, createTreeOrder } = await import('../src/render/treeOrder.ts');

test('For a camera that skips tiles, one mesh draws them, those shown, in reach and in sight, nearest first', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', Vector3.Zero(), scene);
  camera.setTarget(new Vector3(0, 0, 1));
  const material = new StandardMaterial('leaves', scene), batches = createTreeBatches(scene);
  /** Told by how many trees it has. */
  const tile = (trees: number, z: number, reach = 1000, x = 0, apart = 0.01) => {
    const mesh = CreateBox(`oak@${z}`, { size: 1 }, scene);
    mesh.material = material;
    instances(mesh, Array.from({ length: trees }, (_, i) => Matrix.Translation(x + i * apart, 0, z)));
    mesh.thinInstanceSetBuffer('tint', new Float32Array(4 * trees), 4, true);
    mesh.addLODLevel(reach, null);
    mesh.freezeWorldMatrix();
    batches.add(mesh, 'oak');
    assert.ok(isBatched(mesh));
    return mesh;
  };
  tile(5, 300);
  const near = tile(2, 10), hidden = tile(3, 20);
  tile(7, -20); // behind
  tile(8, 200, 100); // out of reach
  tile(9, 60, 1000, 60, 20); // beside what is seen, only the ball around them in it
  hidden.setEnabled(false);
  const others = scene.meshes.length;
  scene.getActiveMeshCandidates = () => { const data = scene.meshes.filter((m) => !isBatched(m)); return { data, length: data.length }; };
  const drawn: number[] = [], draw = engine.drawElementsType.bind(engine);
  engine.drawElementsType = (...args: Parameters<typeof draw>) => { drawn.push(args[3] ?? 0); draw(...args); };
  const frame = async () => {
    for (let tries = 0; tries < 50; tries++) { // until its shaders are made
      drawn.length = 0;
      scene.render();
      if (drawn.length) return [...drawn];
      await new Promise((done) => { setTimeout(done, 10); });
    }
    return drawn;
  };
  skipTiles(camera, () => false);
  assert.deepEqual(await frame(), [2, 5]);
  assert.equal(others, 7, 'one mesh for them all');
  near.dispose();
  batches.look();
  hidden.setEnabled(true);
  batches.look();
  assert.deepEqual(await frame(), [3, 5]);
  skipTiles(camera, (_, eye) => eye.z === 0 && _ === hidden);
  assert.deepEqual(await frame(), [5]);
  batches.dispose();
  assert.equal(scene.meshes.length, 5);
  scene.dispose();
});

test('Tiles wholly nearer or farther than their material draws are left out, by their nearest and farthest corners', () => {
  const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', Vector3.Zero(), scene);
  camera.setTarget(new Vector3(0, 0, 1));
  const material = new StandardMaterial('leaves', scene), batches = createTreeBatches(scene);
  fadeWithDistance(material, 900, 1000, 400, 500);
  /** Trees at these distances ahead. */
  const tile = (name: string, ...z: number[]) => {
    const mesh = CreateBox(name, { size: 1 }, scene);
    mesh.material = material;
    instances(mesh, z.map((at) => Matrix.Translation(0, 0, at)));
    mesh.freezeWorldMatrix();
    batches.add(mesh, 'oak');
  };
  const asked: string[] = [];
  skipTiles(camera, ({ name }) => { asked.push(name); return true; });
  tile('near', 50, 350);
  tile('into the band', 50, 450);
  tile('across it', 50, 1500);
  tile('out of the band', 950, 1500);
  tile('far', 1050, 1500);
  scene.updateTransformMatrix(true);
  scene.meshes.find((m) => m.getClassName() === 'TreeHost')!.isInFrustum(scene.frustumPlanes);
  assert.deepEqual(asked, ['into the band', 'across it', 'out of the band']);
  scene.dispose();
});

test('The tiles a camera sees are those that Babylon finds in its view by their boxes', () => {
  const scene = new Scene(new NullEngine()), camera = new FreeCamera('eye', new Vector3(20, 30, -10), scene);
  const batches = createTreeBatches(scene), material = new StandardMaterial('leaves', scene), tiles: InstanceType<typeof Mesh>[] = [];
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 400; i++) {
    const mesh = CreateBox(`${i}`, { size: 1 }, scene), wide = 5 + 80 * random(), x = 900 * (random() - 0.5), z = 900 * (random() - 0.5);
    mesh.material = material;
    mesh.position.set(x, 0, z); // as the streamed ones, each placed from its middle
    instances(mesh, Array.from({ length: 6 }, () => Matrix.Translation(wide * (random() - 0.5), 60 * random(), wide * (random() - 0.5))));
    freezeStill(mesh);
    mesh.cullingStrategy = Mesh.CULLINGSTRATEGY_STANDARD; // by the box too, not only the ball round it
    batches.add(mesh, 'oak');
    tiles.push(mesh);
  }
  let found: string[] = [], some = 0;
  skipTiles(camera, ({ name }) => { found.push(name); return true; });
  const host = scene.meshes.find((m) => m.getClassName() === 'TreeHost')!;
  for (let turn = 0; turn < 60; turn++) {
    camera.position.set(400 * (random() - 0.5), 5 + 100 * random(), 400 * (random() - 0.5));
    camera.rotation.set(1.2 * (random() - 0.3), 6.3 * random(), random() - 0.5);
    camera.computeWorldMatrix();
    scene.updateTransformMatrix(true);
    found = [];
    host.isInFrustum(scene.frustumPlanes);
    assert.deepEqual(found, tiles.filter((tile) => tile.isInFrustum(scene.frustumPlanes)).map(({ name }) => name), `turn ${turn}`);
    some += found.length;
  }
  assert.ok(some > 60 * 20 && some < 60 * 380, `${some} in view in all`);
  scene.dispose();
});

test('The trees of a tile near the eye go to the GPU from near to far, and as they were built once their colours are set anew', () => {
  const engine = new NullEngine(), scene = new Scene(engine), eye = { x: 100, z: 0 };
  new FreeCamera('eye', Vector3.Zero(), scene);
  const mesh = CreateBox('oak', { size: 1 }, scene), order = createTreeOrder(scene);
  instances(mesh, [10, 90, 50].map((x) => Matrix.Translation(x, 0, 0)));
  mesh.thinInstanceSetBuffer('tint', new Float32Array([1, 2, 3].flatMap((c) => [c, c, c, c])), 4, true);
  const sent: number[][] = [];
  engine.updateDynamicVertexBuffer = (_, data) => { sent.push([...(data as Float32Array)]); };
  const places = (data: number[]) => data.filter((_, i) => i % 16 === 12), see = () => { sent.length = 0; order.sees(mesh, eye); scene.render(); };
  see();
  assert.deepEqual(places(sent[0]), [90, 50, 10]);
  assert.deepEqual(sent[1].filter((_, i) => i % 4 === 0), [2, 3, 1], 'each keeps its colour');
  see();
  assert.equal(sent.length, 0, 'not again for an eye that stays');
  asBuilt(mesh);
  assert.deepEqual(places(sent[0]), [10, 90, 50]);
  eye.x = 0;
  see();
  assert.deepEqual(places(sent[0]), [10, 50, 90]);
  order.dispose();
});

test('Tiles added after the batches were cleared are put in order too, and let go of', () => {
  const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', Vector3.Zero(), scene);
  camera.setTarget(new Vector3(0, 0, 1));
  const material = new StandardMaterial('leaves', scene), batches = createTreeBatches(scene);
  const add = () => {
    const mesh = CreateBox('oak', { size: 1 }, scene);
    mesh.material = material;
    instances(mesh, [90, 10, 50].map((z) => Matrix.Translation(0, 0, z)));
    mesh.thinInstanceSetBuffer('tint', new Float32Array(12), 4, true);
    freezeStill(mesh);
    batches.add(mesh, 'oak');
  };
  add();
  batches.clear(); // as the streamed trees do before their first tile, and with each other quality
  add();
  const sent: number[][] = [];
  engine.updateDynamicVertexBuffer = (_, data) => { sent.push([...(data as Float32Array)]); };
  scene.render(); // seen
  scene.render(); // put in order before the next picture
  assert.deepEqual(sent[0]?.filter((_, i) => i % 16 === 14), [10, 50, 90]);
  batches.dispose();
  scene.dispose();
});

test('What is gathered for a camera has every tree it can see, from near to far, in its tile\'s place and colour, however it flies and turns', () => {
  const scene = new Scene(new NullEngine()), camera = new FreeCamera('eye', Vector3.Zero(), scene), material = new StandardMaterial('leaves', scene), batches = createTreeBatches(scene);
  fadeWithDistance(material, 270, 300, 90, 110);
  let seed = 11, number = 0, sent = 0, all = 0;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, trees: { x: number; z: number; tile: InstanceType<typeof Mesh> }[] = [];
  const tiles = Array.from({ length: 64 }, (_, i) => {
    const mesh = CreateBox(`oak@${i}`, { size: 1 }, scene), x = 100 * (i % 8) - 350, z = 100 * Math.floor(i / 8) - 350;
    mesh.material = material;
    mesh.position.set(x, 0, z); // as the streamed ones, each placed from its middle
    const places = Array.from({ length: 40 }, () => [100 * (random() - 0.5), 100 * (random() - 0.5)]);
    for (const [dx, dz] of places) trees.push({ x: x + dx, z: z + dz, tile: mesh });
    instances(mesh, places.map(([dx, dz]) => Matrix.Scaling(8, 8, 8).multiply(Matrix.Translation(dx, 0, dz))));
    mesh.thinInstanceSetBuffer('tint', new Float32Array(places.flatMap(() => { number++; return [number, number, number, number]; })), 4, false);
    freezeStill(mesh);
    batches.add(mesh, 'oak');
    return mesh;
  });
  const host = scene.meshes.find((m) => m.getClassName() === 'TreeHost')!;
  const eye = new Vector3(-200, 20, -200), turn = new Vector3(0.2, 0.6, 0);
  for (let frame = 0; frame < 400; frame++) {
    eye.addInPlaceFromFloats(1.5 * Math.sin(frame / 60), 0.1 * Math.sin(frame / 20), 1.5 * Math.cos(frame / 70));
    turn.addInPlaceFromFloats(0.004 * Math.cos(frame / 15), 0.01 * Math.sin(frame / 40), 0.015 * Math.cos(frame / 25));
    scene._frameId = frame;
    camera.position.copyFrom(eye);
    camera.rotation.copyFrom(turn);
    camera.computeWorldMatrix();
    scene.updateTransformMatrix(true);
    if (frame % 90 === 45) { tiles[frame % 64].setEnabled(false); batches.look(); }
    const any = host.isInFrustum(scene.frustumPlanes), parts = scene.meshes.filter((m) => m.name.endsWith(' gathered')) as InstanceType<typeof Mesh>[], drawn = new Map<number, number[]>();
    let last = 0, count = 0;
    for (const part of any ? parts : []) {
      const at = part.getVertexBuffer('world0')!.getData()!, tint = part.getVertexBuffer('tint')!.getData()!;
      for (let i = 0; i < part.thinInstanceCount; i++, count++) {
        drawn.set(tint[4 * i], [at[16 * i + 12], at[16 * i + 14]]);
        if (i) last = Math.min(last, Math.hypot(at[16 * i + 12] - eye.x, at[16 * i + 13] - eye.y, at[16 * i + 14] - eye.z) - Math.hypot(at[16 * i - 4] - eye.x, at[16 * i - 3] - eye.y, at[16 * i - 2] - eye.z));
      }
    }
    assert.ok(last > -20, 'from near to far, but for what the eye moved since');
    trees.forEach(({ x, z, tile }, i) => {
      const away = Math.hypot(x - eye.x, eye.y, z - eye.z);
      if (!tile.isEnabled() || away < 92 || away > 298 || !scene.frustumPlanes.every(({ normal, d }) => normal.x * x + normal.y * 4 + normal.z * z + d > -8)) return;
      const own = drawn.get(i + 1);
      assert.ok(own && Math.hypot(own[0] - x, own[1] - z) < 0.001, `frame ${frame}: tree ${i} is missing`);
    });
    sent += count;
    all += trees.length;
  }
  assert.ok(sent < all / 3, `${sent} of ${all} sent`);
  scene.dispose();
});

/** Four tiles round the eye's view, of so many trees each, and what is sent of them: how many trees a part. */
function hovering(...counts: number[]) {
  const scene = new Scene(new NullEngine()), camera = new FreeCamera('eye', Vector3.Zero(), scene), material = new StandardMaterial('leaves', scene), batches = createTreeBatches(scene);
  camera.setTarget(new Vector3(0, 0, 1));
  const tiles = counts.map((trees, i) => {
    const mesh = CreateBox(`oak@${i}`, { size: 1 }, scene);
    mesh.material = material;
    instances(mesh, Array.from({ length: trees }, () => Matrix.Translation(i - 1.5, 0, 50)));
    mesh.thinInstanceSetBuffer('tint', new Float32Array(4 * trees), 4, false);
    freezeStill(mesh);
    batches.add(mesh, 'oak');
    return mesh;
  });
  scene.updateTransformMatrix(true);
  const gathered = () => scene.meshes.filter((m) => m.name.endsWith(' gathered')) as InstanceType<typeof Mesh>[];
  const sent = (eye = camera) => {
    scene.activeCamera = eye;
    scene.incrementRenderId();
    scene.meshes.find((m) => m.getClassName() === 'TreeHost')!.isInFrustum(scene.frustumPlanes);
    return gathered().map((m) => m.thinInstanceCount);
  };
  return { scene, camera, batches, tiles, gathered, sent };
}

test('With the eye still, one tile hidden and another shown in its place are both seen at once, though nobody said so', () => {
  const { scene, tiles, sent } = hovering(3, 5);
  tiles[1].setEnabled(false);
  assert.deepEqual(sent(), [3]);
  tiles[0].setEnabled(false);
  tiles[1].setEnabled(true);
  assert.deepEqual(sent(), [5]);
  scene.dispose();
});

test('What was gathered goes with the trees or with the camera, and a camera that stays keeps nothing of them', () => {
  const { scene, camera, batches, gathered, sent } = hovering(3, 5), other = new FreeCamera('other', Vector3.Zero(), scene);
  other.setTarget(new Vector3(0, 0, 1));
  other.getViewMatrix(true);
  sent();
  const geometries = scene.geometries.length, observers = camera.onDisposeObservable.observers.length;
  sent(other);
  assert.equal(gathered().length, 2, 'one a camera');
  other.dispose();
  assert.equal(gathered().length, 1);
  assert.equal(scene.geometries.length, geometries);
  batches.dispose();
  assert.equal(gathered().length, 0);
  assert.ok(scene.geometries.length < geometries);
  assert.equal(camera.onDisposeObservable.observers.filter((o) => !o._willBeUnregistered).length, observers - 1);
  scene.dispose();
});

test('Batches that were gathered in one frame are not again, and while the eye turns too fast for it the tiles are drawn', () => {
  const { scene, camera, tiles } = hovering(3, 5), boxes = tiles.map((mesh) => {
    const { minimumWorld: a, maximumWorld: b, centerWorld: { x, y, z } } = mesh.getBoundingInfo().boundingBox;
    return { mesh, reach: Infinity, x, y, z, x0: a.x, y0: a.y, z0: a.z, x1: b.x, y1: b.y, z1: b.z };
  });
  const gathers = ['one', 'another'].map((name) => createTreeGather(name, tiles[0], 0, 1000, 300)), engine = scene.getEngine();
  let sent = 0, frame = 0;
  engine.updateDynamicVertexBuffer = () => { sent++; };
  /** How many were gathered in each frame, two buffers each, and whether both had them; after so much more of a move and a turn in each. */
  const fly = (frames: number, metres: number, turn: number) => Array.from({ length: frames }, () => {
    camera.position.z += metres;
    camera.rotation.y += turn;
    camera.computeWorldMatrix();
    scene.updateTransformMatrix(true);
    sent = 0;
    frame++;
    const all = gathers.map((gather) => gather.of(boxes, camera.globalPosition, scene.frustumPlanes, frame));
    return all.every(Boolean) ? sent / 2 : 'tiles';
  });
  const ahead = fly(33, 1, 0);
  assert.equal(ahead[0], 2);
  assert.ok(ahead.slice(1).every((n) => n !== 'tiles' && Number(n) < 2), `${ahead}`);
  assert.ok(ahead.slice(1).filter((n) => n === 1).length >= 8);
  assert.deepEqual(fly(3, 0, 0.03).slice(1), ['tiles', 'tiles']);
  assert.deepEqual(fly(2, 0, 0), [2, 0], 'at once when it is over');
  for (const gather of gathers) gather.dispose();
  scene.dispose();
});
