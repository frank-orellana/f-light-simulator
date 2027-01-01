import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/(aircraftShade|awayWalls|pool)$/.test(id) ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { StandardMaterial } = await import('@babylonjs/core/Materials/standardMaterial');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { CreateBox } = await import('@babylonjs/core/Meshes/Builders/boxBuilder');
const { RenderingGroup } = await import('@babylonjs/core/Rendering/renderingGroup');
const { createBatch, drawnLate, isBatched } = await import('../src/render/batch.ts');
const { createAircraftShade } = await import('../src/render/aircraftShade.ts');

test('A batch draws once each those of its meshes that are shown and in sight, nearest first, and none that is gone', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', Vector3.Zero(), scene);
  camera.setTarget(new Vector3(0, 0, 1));
  const material = new StandardMaterial('walls', scene), batch = createBatch('walls', scene);
  const box = (name: string, z: number) => {
    const mesh = CreateBox(name, { size: 1 }, scene);
    mesh.position.z = z;
    mesh.material = material;
    mesh.freezeWorldMatrix();
    batch.add(mesh);
    return mesh;
  };
  const far = box('far', 50), near = box('near', 10), hidden = box('hidden', 20);
  box('behind', -20);
  hidden.setEnabled(false);
  scene.getActiveMeshCandidates = () => { const data = scene.meshes.filter((m) => !isBatched(m)); return { data, length: data.length }; };
  const drawn: number[] = [], draw = engine.drawElementsType.bind(engine);
  engine.drawElementsType = (...args: Parameters<typeof draw>) => { drawn.push(args[2]); draw(...args); };
  // Each told by how much of it there is to draw.
  far.subMeshes[0].indexCount = 3;
  near.subMeshes[0].indexCount = 6;
  hidden.subMeshes[0].indexCount = 9;
  const frame = async () => {
    for (let tries = 0; tries < 50; tries++) { // until its shaders are made
      drawn.length = 0;
      scene.render();
      if (drawn.length) return drawn;
      await new Promise((done) => { setTimeout(done, 10); });
    }
    return drawn;
  };
  assert.deepEqual(await frame(), [6, 3]);
  near.dispose();
  hidden.setEnabled(true);
  assert.deepEqual(await frame(), [9, 3]);
  scene.dispose();
});

test('Those that show the aircraft\'s shadow are drawn before the rest, which they may hide', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', Vector3.Zero(), scene);
  camera.setTarget(new Vector3(0, 0, 1));
  for (const last of [false, true]) {
    const material = new StandardMaterial('ground', scene), batch = createBatch('ground', scene, { last });
    const drawn: number[] = [], draw = engine.drawElementsType;
    [[10, 3], [100, 6], [200, 9]].forEach(([z, count]) => {
      const mesh = CreateBox(`at ${z}`, { size: 1 }, scene);
      mesh.position.z = z;
      mesh.material = material;
      mesh.freezeWorldMatrix();
      mesh.subMeshes[0].indexCount = count;
      batch.add(mesh);
    });
    scene.getActiveMeshCandidates = () => { const data = scene.meshes.filter((m) => !isBatched(m)); return { data, length: data.length }; };
    createAircraftShade(scene).update(new Vector3(0, 20, 100), Vector3.Down()); // over the middle one
    engine.drawElementsType = (...args: Parameters<typeof draw>) => { drawn.push(args[2]); draw.apply(engine, args); };
    for (let tries = 0; tries < 50 && drawn[0] !== 6; tries++) { // until its shaders are made all are one draw, nearest first
      drawn.length = 0;
      scene.render();
      await new Promise((done) => { setTimeout(done, 10); });
    }
    engine.drawElementsType = draw;
    assert.deepEqual(drawn, [6, 3, 9]);
    batch.dispose();
  }
  scene.dispose();
});

test('What is drawn very last comes after all else that is drawn late, whichever was made first', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', Vector3.Zero(), scene);
  scene.setRenderingOrder(0, null, RenderingGroup.frontToBackSortCompare, null); // as the game has it
  camera.setTarget(new Vector3(0, 0, 1));
  const material = new StandardMaterial('any', scene), drawn: number[] = [], draw = engine.drawElementsType;
  const box = (count: number) => {
    const mesh = CreateBox('box', { size: 1 }, scene);
    mesh.position.z = 10;
    mesh.material = material;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.subMeshes[0].indexCount = count;
    return mesh;
  };
  drawnLate(box(3), true); // the far mountains, there before the ground's next batch
  drawnLate(box(6));
  box(9);
  engine.drawElementsType = (...args: Parameters<typeof draw>) => { drawn.push(args[2]); draw.apply(engine, args); };
  for (let tries = 0; tries < 50 && drawn.length !== 3; tries++) {
    drawn.length = 0;
    scene.render();
    await new Promise((done) => { setTimeout(done, 10); });
  }
  assert.deepEqual(drawn, [9, 6, 3]);
  scene.dispose();
});
