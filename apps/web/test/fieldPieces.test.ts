// A map's own ground and houses made in pieces, under the loading screen: the scene they end up as is the one made at once. The
// game's own renderer runs here (fakeView.ts), and what it sends to the graphics card is kept.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { before, test } from 'node:test';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { withTerrain, type FieldMap } from '@f-light/core/map';
import { decodeTerrain, encodeTerrain } from '@f-light/core/terrain';
import { terrainBlocks } from '@f-light/core/terrainMesh';
import { count, draw, MAPS, settle, view } from './fakeView.ts';

const SIDE = 17, CHUNKS = 6;
/** Hills in 9 blocks, and houses enough for several tiles of some steps each. */
const HILLS: FieldMap = withTerrain({
  ...MAPS[0], id: 'hills', objects: undefined,
  structures: [...MAPS[0].structures, ...Array.from({ length: 600 }, (_, i) => ({
    kind: 'house' as const, x: -700 + 47 * (i % 30), z: 300 + 31 * Math.floor(i / 30), width: 9 + i % 4, length: 12, heading: i, top: 5, ridge: 8, surface: 'grass' as const,
  }))],
}, decodeTerrain(encodeTerrain(CHUNKS, 500, Array.from({ length: CHUNKS ** 2 }, (_, chunk) => ({
  size: SIDE, heights: Float32Array.from({ length: SIDE ** 2 }, (_, i) => 5 * Math.sin(chunk + i % SIDE / 3) + 5 * Math.cos(i / SIDE / 2)),
}))).buffer as ArrayBuffer));
terrainBlocks(HILLS.terrain!); // the first time lays its heights on its own triangles (core rtin.ts, layOnMesh)

/** What the graphics card has in each buffer. */
const held = new Map<unknown, Uint8Array>();
function put(buffer: unknown, { buffer: bytes, byteOffset, byteLength }: ArrayBufferView, at: number) {
  let have = held.get(buffer);
  if (!have || have.length < at + byteLength) { const more = new Uint8Array(2 * (at + byteLength)); more.set(have ?? []); held.set(buffer, have = more); }
  have.set(new Uint8Array(bytes, byteOffset, byteLength), at);
}
before(() => {
  const engine = view.scene.getEngine() as unknown as { _gl: object; createIndexBuffer(...data: unknown[]): object; updateDynamicVertexBuffer: unknown };
  const make = engine.createIndexBuffer.bind(engine);
  let bound: unknown;
  engine.createIndexBuffer = (...data) => { const made = make(...data); return Object.defineProperty(made, 'underlyingResource', { value: made }); };
  engine.updateDynamicVertexBuffer = (buffer: unknown, data: ArrayBufferView, at = 0) => { put(buffer, data, at); };
  Object.assign(engine._gl, { bindBuffer: (_: number, buffer: unknown) => { bound = buffer; }, bufferSubData: (_: number, at: number, data: ArrayBufferView) => { put(bound, data, at); } });
});

const own = () => view.scene.meshes.filter((mesh) => /^(terrain\d|houses@|buildings$)/.test(mesh.name)) as Mesh[];
/** All there is to each of them, in the scene's order: also its place in the shared buffers, and what is there. */
const scene = () => own().map((mesh) => {
  const [{ verticesStart, verticesCount, indexStart, indexCount }] = mesh.subMeshes, { minimumWorld: low, maximumWorld: high } = mesh.getBoundingInfo().boundingBox;
  const index = mesh.geometry!.getIndexBuffer()!, size = index.is32Bits ? 4 : 2, sent = createHash('sha1').update(held.get(index)!.subarray(indexStart * size, (indexStart + indexCount) * size));
  for (const kind of mesh.getVerticesDataKinds()) {
    const buffer = mesh.getVertexBuffer(kind)!, bytes = held.get(buffer.getBuffer())!;
    sent.update(bytes.subarray(verticesStart * buffer.byteStride, (verticesStart + verticesCount) * buffer.byteStride));
  }
  return [mesh.name, mesh.material!.name, mesh.receiveShadows, mesh.isWorldMatrixFrozen, mesh.isEnabled(), mesh.position.asArray(), low.asArray(), high.asArray(), verticesStart, verticesCount, indexStart, indexCount, sent.digest('hex')];
});
const made = () => own().filter((mesh) => mesh.geometry).length;
/** The batches that draw them, in the order they came, which is the order they are drawn in. */
const drawn = () => view.scene.meshes.filter((mesh) => mesh.getClassName() === 'BatchHost' && /^(houses|terrain)/.test(mesh.name)).map(({ name }) => name);
const other = async () => { view.setMap(MAPS[0]); await settle(); };

test('made in pieces it is the scene made at once, mesh by mesh', async () => {
  await other();
  view.setCovered(false);
  view.setMap(HILLS);
  const all = own().length;
  assert.ok(all > 15 && own().every((mesh) => mesh.geometry), `${all} meshes, all there at once where nothing covers the view`);
  await settle();
  const once = scene(), order = drawn(), shadows = view.scene.meshes.length;
  await other();
  view.setMap(HILLS); // covered: settle
  assert.equal(own().length, all);
  assert.ok(made() < all / 2, `${made()} of ${all} made at once`);
  assert.ok(view.sceneryWaits(), 'the loading screen waits for the rest');
  await settle();
  assert.deepEqual(scene(), once);
  assert.deepEqual(drawn(), order);
  assert.equal(view.scene.meshes.length, shadows);
});

test('a map left halfway takes its pieces with it', async () => {
  await other();
  view.setMap(HILLS);
  await settle();
  await other();
  const usual = count();
  view.setMap(HILLS);
  draw();
  assert.ok(made() < own().length, 'halfway');
  await other();
  assert.deepEqual(own().filter((mesh) => mesh.name.startsWith('terrain')), []);
  assert.deepEqual(count(), usual);
});
