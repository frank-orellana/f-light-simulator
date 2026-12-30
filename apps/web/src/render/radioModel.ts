// The RC pilot's radio drawn from its model file (core model/radio.ts): the body with its sticks as one
// mesh, so one draw (the sticks' few points are written again when they move), and the screen with a
// picture of the caller's. Its front faces +z with the
// pilot's left at +x, as the model file has it. Its light is painted into the vertex colours: the same
// however the pilot turns, by day, at night and in haze, and cheap to draw.
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { modelMeshes } from '@f-light/core/model/mesh';
import { radioModel } from '@f-light/core/model/radio';

/** How far a stick leans at its end, rad. */
export const STICK_THROW = 0.42;
/** The frame round its screen, hidden until a lesson lights it (training.ts). */
export const RADIO_FRAME = 'radio:frame';
/** How wide that frame is, and how far before the screen, m. */
const FRAME_WIDE = 0.009, FRAME_BEFORE = 0.003;
const STICKS = ['stickLeft', 'stickRight'] as const;
/** Where the light comes from, before the pilot and above; the share every side gets; and its shine on a smooth paint. */
const LIGHT = new Vector3(0.3, 0.8, 0.52).normalize(), HALF = LIGHT.add(new Vector3(0, 0.34, 0.94)).normalize();
const AMBIENT = 0.45, DIRECT = 0.6, SHINE = 0.22;

/** A stick's points for its place (x to the pilot's right, y up, -1..1): rest, from its pivot at, turned and written into to from first on. */
export function turnStick(rest: Float32Array, at: readonly number[], x: number, y: number, to: Float32Array, first = 0) {
  const pitch = -y * STICK_THROW, yaw = -x * STICK_THROW;
  const sp = Math.sin(pitch), cp = Math.cos(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw);
  for (let i = 0; i < rest.length; i += 3) {
    const px = rest[i], py = rest[i + 1], pz = rest[i + 2], z = py * sp + pz * cp;
    to[first + i] = at[0] + px * cy + z * sy;
    to[first + i + 1] = at[1] + py * cp - pz * sp;
    to[first + i + 2] = at[2] + z * cy - px * sy;
  }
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

  // The sticks' points first, so that they alone are sent again.
  const stickOf = (name: string) => parts.filter((p) => p.part.startsWith(`${name}/`));
  const ofSticks = STICKS.map(stickOf);
  const painted = [...ofSticks.flat(), ...parts.filter((p) => p.part !== 'screen' && !ofSticks.flat().includes(p))];
  const colours: number[] = [], normal = new Vector3();
  for (const part of painted) {
    const { colour, rough, glow } = model.materials[part.material], { r, g, b } = Color3.FromHexString(colour);
    for (let i = 0; i < part.normals.length; i += 3) {
      Vector3.FromArrayToRef(part.normals, i, normal);
      const light = glow ?? AMBIENT + DIRECT * Math.max(0, Vector3.Dot(normal, LIGHT));
      const shine = glow ? 0 : SHINE * (1 - (rough ?? 1)) * Math.max(0, Vector3.Dot(normal, HALF)) ** 12;
      colours.push(Math.min(1, r * light + shine), Math.min(1, g * light + shine), Math.min(1, b * light + shine), 1);
    }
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

  const indices: number[] = [];
  let points = 0;
  for (const part of painted) {
    for (const i of part.indices) indices.push(i + points);
    points += part.positions.length / 3;
  }
  const body = finish('radio', { indices, colors: colours }, paint);
  const positions = Float32Array.from(painted.flatMap((p) => [...p.positions]));
  body.setVerticesData(VertexBuffer.PositionKind, positions, true); // keeps the array: a lost GPU gets it back as it is then
  let end = 0;
  const sticks = STICKS.map((name, i) => {
    const at = model.parts.find((p) => p.id === name)!.at!, first = end;
    const rest = Float32Array.from(ofSticks[i].flatMap((p) => [...p.positions]), (v, k) => v - at[k % 3]);
    end += rest.length;
    return { at, rest, first, x: 0, y: 0 };
  });
  const moving = positions.subarray(0, end);

  const place = radioScreenPlace(), screen = parts.find((p) => p.part === 'screen')!, uvs: number[] = [];
  for (let i = 0; i < screen.positions.length; i += 3) {
    const from = Vector3.FromArray(screen.positions, i).subtractInPlace(place.middle);
    uvs.push(0.5 - from.x / place.width, 0.5 + Vector3.Dot(from, place.up) / place.height); // from the pilot's left, the model's +x
  }
  const face = finish('radio:screen', { positions: screen.positions, indices: screen.indices, uvs }, shown);

  const corners: number[] = [], out: number[] = [], round: number[] = [];
  for (const grow of [0, FRAME_WIDE]) {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const corner = place.up.scale(y * (place.height / 2 + grow)).addInPlace(place.middle).addInPlace(place.facing.scale(FRAME_BEFORE));
      corners.push(corner.x + x * (place.width / 2 + grow), corner.y, corner.z);
      out.push(...place.facing.asArray());
    }
  }
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    round.push(i, i + 4, next + 4, i, next + 4, next);
  }
  const frame = finish(RADIO_FRAME, { positions: corners, normals: out, indices: round }, paint);
  frame.setEnabled(false);

  const meshes: readonly Mesh[] = [body, face, frame];
  return {
    meshes,
    /** How many of the first mesh's points are the sticks', the left one's first. */
    stickPoints: end / 3,
    /** Each stick's place: x to the pilot's right, y up, -1..1. */
    pose(gimbals: readonly { x: number; y: number }[]) {
      let moved = false;
      for (let i = 0; i < sticks.length; i++) {
        const stick = sticks[i], { x, y } = gimbals[i];
        if (x === stick.x && y === stick.y) continue;
        turnStick(stick.rest, stick.at, stick.x = x, stick.y = y, positions, stick.first);
        moved = true;
      }
      if (moved) scene.getEngine().updateDynamicVertexBuffer(body.getVertexBuffer(VertexBuffer.PositionKind)!.getBuffer()!, moving);
    },
    dispose() {
      for (const mesh of meshes) mesh.dispose();
      shown.dispose();
      paint.dispose();
    },
  };
}
