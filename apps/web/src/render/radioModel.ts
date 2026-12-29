// The RC pilot's radio drawn from its model file (core model/radio.ts): the body as one mesh in vertex
// colours, a mesh per stick turning on its pivot, and what glows (the screen, the lights) as one more with
// a canvas for the telemetry. Its front faces +z with the pilot's left at +x, as the model file has it.
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { modelMeshes, type PartMesh } from '@f-light/core/model/mesh';
import { radioModel } from '@f-light/core/model/radio';

/** How far a stick leans at its end, rad. */
export const STICK_THROW = 0.42;
const STICKS = ['stickLeft', 'stickRight'] as const;
/** The screen's canvas, px wide; under the picture, a strip with a patch of each glowing colour. */
const SCREEN_PX = 640, STRIP = 32;
/** Against the light of the game's sun, as the parked airliners' paints. */
const DIM = 0.72;

/** A stick's turn for its place (x to the pilot's right, y up, -1..1), written into turn. */
export function turnStick(turn: { x: number; y: number }, x: number, y: number) {
  turn.x = -y * STICK_THROW;
  turn.y = -x * STICK_THROW;
}

export function createRadioModel(scene: Scene, parent: TransformNode) {
  const model = radioModel(), paints = Object.entries(model.materials);
  const glowing = paints.filter(([, m]) => m.glow).map(([name]) => name);
  const parts = modelMeshes(model, 'high').filter((p) => p.seen !== 'never');

  const material = new StandardMaterial('radio', scene);
  material.specularColor = new Color3(0.12, 0.12, 0.12);
  material.specularPower = 40;
  material.freeze(); // never changed

  function build(name: string, from: readonly PartMesh[], at: readonly number[] = [0, 0, 0]): Mesh {
    const data = { positions: [] as number[], normals: [] as number[], colors: [] as number[], indices: [] as number[] };
    for (const part of from) {
      const first = data.positions.length / 3, { r, g, b } = Color3.FromHexString(model.materials[part.material].colour).scale(DIM);
      part.positions.forEach((v, i) => data.positions.push(v - at[i % 3]));
      for (const v of part.normals) data.normals.push(v);
      for (let i = 0; i < part.positions.length; i += 3) data.colors.push(r, g, b, 1);
      for (const i of part.indices) data.indices.push(i + first);
    }
    return finish(name, data, material);
  }
  function finish(name: string, data: Partial<VertexData>, look: Material): Mesh {
    const mesh = new Mesh(name, scene);
    Object.assign(new VertexData(), data).applyToMesh(mesh);
    mesh.material = look;
    mesh.sideOrientation = Material.ClockWiseSideOrientation;
    mesh.isPickable = false;
    mesh.parent = parent;
    return mesh;
  }

  const stickOf = (part: PartMesh) => STICKS.findIndex((name) => part.part.startsWith(`${name}/`));
  const lit = (part: PartMesh) => part.part === 'screen' || glowing.includes(part.material);
  const body = build('radio', parts.filter((p) => stickOf(p) < 0 && !lit(p)));
  const sticks = STICKS.map((name, side) => {
    const at = model.parts.find((p) => p.id === name)!.at!;
    const stick = build(`radio:${name}`, parts.filter((p) => stickOf(p) === side), at);
    stick.position.set(...at);
    return stick;
  });

  // The screen shows the canvas; each glowing part, its colour's patch in the strip.
  const screen = parts.find((p) => p.part === 'screen')!;
  const span = (k: number) => { const all = screen.positions.filter((_, i) => i % 3 === k); return { min: Math.min(...all), max: Math.max(...all) }; };
  const wide = span(0), tall = span(1);
  const w = SCREEN_PX, h = Math.round(w * 0.06 / 0.108);
  const texture = new DynamicTexture('radio:screen', { width: w, height: h + STRIP }, scene, true);
  texture.anisotropicFilteringLevel = 8; // seen tilted
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  const patch = w / glowing.length;
  glowing.forEach((name, i) => {
    const { colour, glow = 0 } = model.materials[name];
    ctx.fillStyle = Color3.FromHexString(colour).scale(glow).toHexString();
    ctx.fillRect(i * patch, h + STRIP / 4, patch, STRIP);
  });
  const glow = { positions: [] as number[], normals: [] as number[], uvs: [] as number[], indices: [] as number[] };
  for (const part of parts.filter(lit)) {
    const first = glow.positions.length / 3, colour = glowing.indexOf(part.material);
    for (const i of part.indices) glow.indices.push(i + first);
    for (const v of part.normals) glow.normals.push(v);
    for (let i = 0; i < part.positions.length; i += 3) {
      const [x, y, z] = part.positions.slice(i, i + 3);
      glow.positions.push(x, y, z);
      if (part === screen) glow.uvs.push((wide.max - x) / (wide.max - wide.min), (STRIP + (y - tall.min) / (tall.max - tall.min) * h) / (h + STRIP));
      else glow.uvs.push((colour + 0.5) / glowing.length, STRIP / 3 / (h + STRIP));
    }
  }
  const shine = new StandardMaterial('radio:screen', scene);
  shine.disableLighting = true;
  shine.emissiveColor = Color3.White();
  shine.diffuseTexture = texture;
  const face = finish('radio:screen', glow, shine);

  return {
    meshes: [body, ...sticks, face] as readonly Mesh[],
    /** The telemetry's canvas, w by h px; call texture.update() once drawn. */
    screen: { ctx, texture, w, h },
    /** Each stick's place: x to the pilot's right, y up, -1..1. */
    pose(gimbals: readonly { x: number; y: number }[]) {
      for (let i = 0; i < sticks.length; i++) turnStick(sticks[i].rotation, gimbals[i].x, gimbals[i].y);
    },
    dispose() {
      for (const mesh of [body, ...sticks, face]) mesh.dispose();
      texture.dispose();
      shine.dispose();
      material.dispose();
    },
  };
}
