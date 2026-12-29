// The RC pilot's radio drawn from its model file (core model/radio.ts): the body as one mesh, a mesh per
// stick turning on its pivot, and the screen with a picture of the caller's. Its front faces +z with the
// pilot's left at +x, as the model file has it. Its light is painted into the vertex colours: the same
// however the pilot turns, by day, at night and in haze, and cheap to draw.
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { modelMeshes, type PartMesh } from '@f-light/core/model/mesh';
import { radioModel } from '@f-light/core/model/radio';

/** How far a stick leans at its end, rad. */
export const STICK_THROW = 0.42;
const STICKS = ['stickLeft', 'stickRight'] as const;
/** Where the light comes from, before the pilot and above; the share every side gets; and its shine on a smooth paint. */
const LIGHT = new Vector3(0.3, 0.8, 0.52).normalize(), HALF = LIGHT.add(new Vector3(0, 0.34, 0.94)).normalize();
const AMBIENT = 0.45, DIRECT = 0.6, SHINE = 0.22;

/** A stick's turn for its place (x to the pilot's right, y up, -1..1), written into turn. */
export function turnStick(turn: { x: number; y: number }, x: number, y: number) {
  turn.x = -y * STICK_THROW;
  turn.y = -x * STICK_THROW;
}

/** Where the model's screen is: the middle of its front, the way it faces, and its size, m. */
export function radioScreenPlace() {
  const { at, pitch = 0, size } = radioModel().parts.find((p) => p.id === 'screen') as { at: number[]; pitch?: number; size: number[] };
  const facing = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
  return { middle: Vector3.FromArray(at).addInPlace(facing.scale(size[2] / 2)), facing, up: new Vector3(0, facing.z, -facing.y), width: size[0], height: size[1] };
}

/** picture: what its screen shows, drawn as it is; the caller's to dispose of. antennas: false leaves them out. */
export function createRadioModel(scene: Scene, parent: TransformNode, picture: BaseTexture, antennas = true) {
  const model = radioModel();
  const parts = modelMeshes(model, 'high').filter((p) => p.seen !== 'never' && (antennas || !p.part.startsWith('antenna')));

  function unlit(name: string): StandardMaterial {
    const look = new StandardMaterial(name, scene);
    look.disableLighting = true;
    look.diffuseColor = look.specularColor = Color3.Black();
    return look;
  }
  const paint = unlit('radio');
  paint.emissiveColor = Color3.White(); // times the vertex colours
  paint.freeze(); // never changed, as the screen's
  const shown = unlit('radio:screen');
  shown.emissiveTexture = picture;
  shown.freeze();

  function build(name: string, from: readonly PartMesh[], at: readonly number[] = [0, 0, 0]): Mesh {
    const data = { positions: [] as number[], colors: [] as number[], indices: [] as number[] };
    const normal = new Vector3();
    for (const part of from) {
      const first = data.positions.length / 3, { colour, rough, glow } = model.materials[part.material], { r, g, b } = Color3.FromHexString(colour);
      part.positions.forEach((v, i) => data.positions.push(v - at[i % 3]));
      for (let i = 0; i < part.normals.length; i += 3) {
        Vector3.FromArrayToRef(part.normals, i, normal);
        const light = glow ?? AMBIENT + DIRECT * Math.max(0, Vector3.Dot(normal, LIGHT));
        const shine = glow ? 0 : SHINE * (1 - (rough ?? 1)) * Math.max(0, Vector3.Dot(normal, HALF)) ** 12;
        data.colors.push(Math.min(1, r * light + shine), Math.min(1, g * light + shine), Math.min(1, b * light + shine), 1);
      }
      for (const i of part.indices) data.indices.push(i + first);
    }
    return finish(name, data, paint);
  }
  function finish(name: string, data: Partial<VertexData>, look: Material): Mesh {
    const mesh = new Mesh(name, scene);
    Object.assign(new VertexData(), data).applyToMesh(mesh);
    mesh.material = look;
    mesh.sideOrientation = Material.ClockWiseSideOrientation;
    mesh.isPickable = mesh.applyFog = false;
    mesh.parent = parent;
    return mesh;
  }

  const stickOf = (part: PartMesh) => STICKS.findIndex((name) => part.part.startsWith(`${name}/`));
  const body = build('radio', parts.filter((p) => stickOf(p) < 0 && p.part !== 'screen'));
  const sticks = STICKS.map((name, side) => {
    const at = model.parts.find((p) => p.id === name)!.at!;
    const stick = build(`radio:${name}`, parts.filter((p) => stickOf(p) === side), at);
    stick.position.set(...at);
    return stick;
  });

  const place = radioScreenPlace(), { positions, indices } = parts.find((p) => p.part === 'screen')!, uvs: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const from = Vector3.FromArray(positions, i).subtractInPlace(place.middle);
    uvs.push(0.5 - from.x / place.width, 0.5 + Vector3.Dot(from, place.up) / place.height); // from the pilot's left, the model's +x
  }
  const face = finish('radio:screen', { positions, indices, uvs }, shown);

  const meshes: readonly Mesh[] = [body, ...sticks, face];
  return {
    meshes,
    /** Each stick's place: x to the pilot's right, y up, -1..1. */
    pose(gimbals: readonly { x: number; y: number }[]) {
      for (let i = 0; i < sticks.length; i++) turnStick(sticks[i].rotation, gimbals[i].x, gimbals[i].y);
    },
    dispose() {
      for (const mesh of meshes) mesh.dispose();
      shown.dispose();
      paint.dispose();
    },
  };
}
