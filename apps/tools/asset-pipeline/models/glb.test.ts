import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withoutCovered } from '../../../../packages/core/src/model/covered.ts';
import { modelMeshes } from '../../../../packages/core/src/model/mesh.ts';
import { newModel } from '../../../../packages/core/src/model/edits.ts';
import { MODELS } from '../../../../packages/core/src/model/models.ts';
import type { Model } from '../../../../packages/core/src/model/model.ts';
import { linearColour, modelGlb } from './glb.ts';
import { GLB_DIR, glbFiles } from './modelFiles.ts';

interface Gltf {
  materials: { name: string; alphaMode?: string; emissiveFactor?: number[]; pbrMetallicRoughness: { baseColorFactor: number[]; metallicFactor: number; baseColorTexture?: { index: number } } }[];
  nodes: object[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  accessors: { bufferView: number; componentType: number; count: number; type: string; normalized?: boolean; min?: number[]; max?: number[] }[];
  bufferViews: { byteOffset: number; byteLength: number }[];
  buffers: { byteLength: number }[];
  images?: { mimeType: string; bufferView: number }[];
}
/** A .glb read back: its JSON, and an accessor's numbers. */
function read(glb: Uint8Array) {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const u32 = (at: number) => view.getUint32(at, true);
  assert.deepEqual([u32(0), u32(4), u32(8)], [0x46546c67, 2, glb.length]);
  const jsonLength = u32(12), bin = 20 + jsonLength + 8;
  assert.deepEqual([jsonLength % 4, u32(16), u32(20 + jsonLength), u32(24 + jsonLength)], [0, 0x4e4f534a, glb.length - bin, 0x004e4942]);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength))) as Gltf;
  const numbers = (i: number) => {
    const a = json.accessors[i], from = bin + json.bufferViews[a.bufferView].byteOffset;
    const n = a.count * { VEC4: 4, VEC3: 3, VEC2: 2, SCALAR: 1 }[a.type]!;
    return Array.from({ length: n }, (_, k) => (a.componentType === 5126 ? view.getFloat32(from + k * 4, true)
      : a.componentType === 5121 ? (a.normalized ? view.getUint8(from + k) / 255 : view.getUint8(from + k))
        : view.getUint16(from + k * 2, true)));
  };
  return { json, numbers, bytes: (i: number) => glb.subarray(bin + json.bufferViews[i].byteOffset, bin + json.bufferViews[i].byteOffset + json.bufferViews[i].byteLength) };
}
const anyPicture = () => new Uint8Array(4);
const noTextures = () => { throw new Error('no pictures here'); };

test('glb: the triangles are the mesh builder\'s, facing out in glTF\'s right-handed axes', () => {
  for (const model of MODELS) for (const detail of ['high', 'low'] as const) {
    const { json, numbers } = read(modelGlb(model, detail, anyPicture));
    const wanted = withoutCovered(modelMeshes(model, detail).filter((m) => m.seen !== 'never'), model.materials).reduce((sum, m) => sum + m.indices.length, 0);
    const primitives = json.meshes.flatMap((m) => m.primitives);
    assert.equal(primitives.reduce((sum, p) => sum + json.accessors[p.indices].count, 0), wanted);
    for (const p of primitives) {
      const at = numbers(p.attributes.POSITION), normal = numbers(p.attributes.NORMAL), index = numbers(p.indices);
      const { min, max } = json.accessors[p.attributes.POSITION];
      for (let i = 0; i < at.length; i++) assert.ok(min![i % 3] <= at[i] && at[i] <= max![i % 3]);
      if (json.materials[p.material].alphaMode === 'MASK') continue; // leaf cards: lit out of the crown, not as each faces
      for (let t = 0; t < index.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => at.slice(index[t + k] * 3, index[t + k] * 3 + 3));
        const [u, v] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])];
        const out = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const n = normal.slice(index[t] * 3, index[t] * 3 + 3);
        assert.ok(out[0] * n[0] + out[1] * n[1] + out[2] * n[2] > 0, `${model.id}: faces in`);
      }
    }
  }
});

test('glb: looks, and a picture inside once however many materials use it', () => {
  const picture = Uint8Array.from([1, 2, 3, 4, 5]);
  const texture = { file: 'wood.png', size: 0.5 };
  const base = newModel('m');
  const model: Model = {
    ...base, materials: { a: { colour: '#ffffff', texture }, b: { colour: '#ff0000', texture, opacity: 0.5, glow: 0.5, metal: 1 }, unused: { colour: '#00ff00' } },
    parts: [{ id: 'box', shape: 'box', size: [1, 1, 1], material: 'a', faces: { top: 'b' } }],
  };
  let reads = 0;
  const { json, numbers, bytes } = read(modelGlb(model, 'high', (file) => { assert.equal(file, 'wood.png'); reads++; return picture; }));
  assert.equal(reads, 1);
  assert.deepEqual(json.materials.map((m) => m.name), ['a', 'b']);
  assert.deepEqual(json.materials[1], {
    name: 'b', pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 0.5], metallicFactor: 1, roughnessFactor: 0.6, baseColorTexture: { index: 0 } },
    emissiveFactor: [0.5, 0, 0], alphaMode: 'BLEND',
  });
  assert.equal(json.images?.[0].mimeType, 'image/png');
  assert.deepEqual([...bytes(json.images![0].bufferView)], [...picture]);
  // 1 m of box on a picture half a metre wide: two repeats.
  assert.equal(Math.max(...numbers(json.meshes[0].primitives[0].attributes.TEXCOORD_0)), 2);
  assert.deepEqual(linearColour('#000000'), [0, 0, 0]);
  assert.ok(Math.abs(linearColour('#808080')[0] - 0.21586) < 1e-5);
});

test('glb: an aircraft stands on its centre of gravity, its moving parts apart and turned to their hinges', () => {
  const cadet = MODELS.find((m) => m.id === 'cadet')!, { json } = read(modelGlb(cadet, 'high', noTextures));
  const nodes = json.nodes as { name: string; mesh: number; translation: number[]; rotation?: number[] }[];
  assert.deepEqual(nodes.map((n) => n.name).sort(), [
    'aileron_L', 'aileron_R', 'cadet', 'cockpit_cadet', 'elevator', 'outside_cadet', 'prop', 'rudder', 'wing_L_inner', 'wing_L_outer', 'wing_R_inner', 'wing_R_outer',
  ]);
  /** Where a node's own direction goes, in glTF's axes. */
  const turned = (name: string, v: number[]) => {
    const [x, y, z, w] = nodes.find((n) => n.name === name)!.rotation!;
    const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
    return [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]];
  };
  const near = (a: number[], b: number[], what: string) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-3, `${what}: ${a}`));
  // glTF's x is our left.
  near(turned('aileron_R', [1, 0, 0]), [-Math.cos(0.12), Math.sin(0.12), 0], 'right aileron');
  near(turned('aileron_L', [1, 0, 0]), [Math.cos(0.12), Math.sin(0.12), 0], 'left aileron');
  near(turned('elevator', [1, 0, 0]), [-1, 0, 0], 'elevator');
  near(turned('rudder', [1, 0, 0]), [0, 1, 0], 'rudder');
  near(turned('prop', [0, 1, 0]), [0, 0, -1], 'propeller');
  near(nodes.find((n) => n.name === 'prop')!.translation, [0, -0.0332, 0.5], 'the propeller, from the centre of gravity');
});

test("glb: a cockpit's plain colours are one draw, each in its corners; what shines keeps its own", () => {
  const tourer = MODELS.find((m) => m.id === 'tourer')!, { json, numbers } = read(modelGlb(tourer, 'high', noTextures));
  const cockpit = (json.meshes as (typeof json.meshes[0] & { name: string })[]).find((m) => m.name === 'cockpit_tourer')!;
  const names = cockpit.primitives.map((p) => json.materials[p.material].name);
  assert.ok(names.includes('cockpit_tourer') && names.includes('lit') && !names.includes('leather') && names.length <= 6, names.join());
  const { COLOR_0, POSITION } = cockpit.primitives[names.indexOf('cockpit_tourer')].attributes, colours = [...numbers(COLOR_0)];
  assert.equal(colours.length, numbers(POSITION).length);
  const leather = linearColour(tourer.materials.leather.colour);
  assert.ok(colours.some((_, i) => i % 3 === 0 && leather.every((v, k) => Math.abs(v - colours[i + k]) < 1e-5)), 'the seats are leather');
});

test('glb: foliage models write volumetric crown AO into normalized RGBA8 COLOR_0, plain boxes do not', () => {
  const oak = MODELS.find((m) => m.id === 'spreadingOak')!, { json, numbers } = read(modelGlb(oak, 'high', anyPicture));
  const leafPrim = json.meshes[0].primitives.find((p) => json.materials[p.material].alphaMode === 'MASK')!;
  assert.ok(leafPrim.attributes.COLOR_0 !== undefined, 'expected COLOR_0 on foliage primitive');
  const accessor = json.accessors[leafPrim.attributes.COLOR_0];
  assert.equal(accessor.componentType, 5121);
  assert.equal(accessor.type, 'VEC4');
  assert.equal(accessor.normalized, true);
  const colours = numbers(leafPrim.attributes.COLOR_0);
  assert.equal(colours.length, (numbers(leafPrim.attributes.POSITION).length / 3) * 4);
  for (let i = 0; i < colours.length; i += 4) {
    for (let k = 0; k < 3; k++) assert.ok(colours[i + k] >= 0.58 && colours[i + k] <= 1.0, `COLOR_0 out of range: ${colours[i + k]}`);
    assert.equal(colours[i + 3], 1);
  }

  const plainBox: Model = { ...newModel('box'), materials: { white: { colour: '#ffffff' } }, parts: [{ id: 'b', shape: 'box', size: [1, 1, 1], material: 'white' }] };
  const boxGlb = read(modelGlb(plainBox, 'high', noTextures));
  assert.equal(boxGlb.json.meshes[0].primitives[0].attributes.COLOR_0, undefined);
});

test('the game\'s files are up to date with the model files (else: pnpm models --files)', () => {
  const wanted = MODELS.flatMap((m) => glbFiles(m));
  for (const { name, bytes } of wanted) {
    const file = join(GLB_DIR, name);
    assert.ok(existsSync(file), `${name} is missing`);
    assert.ok(readFileSync(file).equals(bytes), `${name} is not what its model file gives`);
  }
  const there = ['props', 'aircraft'].filter((dir) => existsSync(join(GLB_DIR, dir))).flatMap((dir) => readdirSync(join(GLB_DIR, dir)).filter((f) => f.endsWith('.glb')).map((f) => `${dir}/${f}`));
  assert.deepEqual(there.sort(), wanted.map((f) => f.name).sort(), 'no files of models that are gone');
});
