// Tree lab (developers: ?debug=1&treelab=1): groves of the same broad tree made by several
// techniques, side by side across the runway from the RC pilot, each under a sign with its
// name and cost, to judge how each looks against what it costs (docs/TREES.md, "Tree lab").
// &treelab=<id> instead plants a wood of 400 of that one, to compare frame rates.
// Models: tools/models/treeLab.py (pnpm trees lab) and the oak (trees.py). Every tree is
// drawn whole at every distance (no levels of detail) and is not solid. Signs in English:
// a developer's tool, like the tree readout.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap } from '@f-light/core/map';
import type { Season } from '@f-light/core/settings';
import { levelMeshes, loadSpecies, type Species } from './vegetation';
import { debugLog } from '../platform/debug';

/** The oak's leaves (field.ts), summer and autumn. */
const LEAVES: Record<Season, [number, number, number]> = { summer: [0.24, 0.36, 0.13], autumn: [0.46, 0.27, 0.1] };
const BARK = new Color3(0.33, 0.25, 0.18);

// ---- the lab's look: occlusion (vertex colours, by Babylon) and light through the leaves ----

const fragmentDefinitions = /* glsl */ `
#ifdef LAB_LOOK
varying vec4 vLabTint;
#ifdef LAB_MASK
uniform sampler2D labMask;
#endif
#endif
`;

// The leaves (left of barkU in the atlas, or where the mask's blue says) take the tree's tint.
const fragmentColour = /* glsl */ `
#ifdef LAB_LOOK
  #ifdef LAB_MASK
    float labLeaf = step(0.5, texture2D(labMask, vDiffuseUV).b);
  #else
    float labLeaf = vDiffuseUV.x < labLook.x ? 1.0 : 0.0;
  #endif
  baseColor.rgb *= mix(vec3(1.0), vLabTint.rgb, labLeaf);
#endif
`;

// Sunlight through the leaves (after Habel et al. 2007, much simplified): bright looking
// towards the sun, on the leaves facing away from it; occlusion (vertex colours) dims it
// deep in the crown, where light would have come through many leaves.
const fragmentLight = /* glsl */ `
#ifdef LAB_LOOK
  {
    vec3 toSun = -labSun.xyz;
    float against = 0.3 + 0.7 * pow(max(dot(-viewDirectionW, toSun), 0.0), 4.0);
    float behind = 0.35 + 0.65 * (1.0 - max(dot(normalW, toSun), 0.0));
    color.rgb += baseColor.rgb * labSunColour * (labLook.y * against * behind * labLeaf);
  }
#endif
`;

class LabLook extends MaterialPluginBase {
  constructor(material: Material, private readonly sun: DirectionalLight, private readonly barkU: number,
    private readonly through: number, private readonly mask?: Texture) {
    super(material, 'LabLook', 230, { LAB_LOOK: false, LAB_MASK: false });
    this._enable(true);
  }

  override getClassName() { return 'LabLook'; }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.LAB_LOOK = true;
    defines.LAB_MASK = !!this.mask;
  }
  override getAttributes(attributes: string[]) { attributes.push('tint'); }
  override getSamplers(samplers: string[]) { if (this.mask) samplers.push('labMask'); }
  override getUniforms() {
    const declarations = `#ifdef LAB_LOOK
uniform vec4 labLook;
uniform vec4 labSun;
uniform vec3 labSunColour;
#endif`;
    return {
      ubo: [{ name: 'labLook', size: 4, type: 'vec4' }, { name: 'labSun', size: 4, type: 'vec4' }, { name: 'labSunColour', size: 3, type: 'vec3' }],
      vertex: declarations,
      fragment: declarations,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    const d = this.sun.direction, c = this.sun.diffuse, i = this.sun.intensity;
    ubo.updateFloat4('labLook', this.barkU, this.through, 0, 0);
    ubo.updateFloat4('labSun', d.x, d.y, d.z, 0);
    ubo.updateFloat3('labSunColour', c.r * i, c.g * i, c.b * i);
    if (this.mask) ubo.setTexture('labMask', this.mask);
  }
  override getActiveTextures(textures: BaseTexture[]) { if (this.mask) textures.push(this.mask); }
  override hasTexture(texture: BaseTexture) { return texture === this.mask; }
  override getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: '#ifdef LAB_LOOK\nattribute vec4 tint;\nvarying vec4 vLabTint;\n#endif',
        CUSTOM_VERTEX_MAIN_END: '#ifdef LAB_LOOK\n  vLabTint = tint;\n#endif',
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: fragmentDefinitions,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: fragmentColour,
      CUSTOM_FRAGMENT_BEFORE_FOG: fragmentLight,
    };
  }
}

// ---- the techniques ---------------------------------------------------------------------------

interface Technique {
  id: string;
  title: string;
  note: string;
  /** A tree 1 m tall at the origin: its meshes, untinted (instances carry 'tint'). */
  meshes: Mesh[];
}

/** One mesh of a lab model (public/trees/lab), in the game's axes. */
async function labGeometry(scene: Scene, id: string) {
  const container = await LoadAssetContainerAsync(`trees/lab/${id}.glb`, scene);
  const mesh = container.meshes.find((m) => m.name === `lab_${id}`);
  if (!(mesh instanceof Mesh)) throw new Error(`lab/${id}.glb: no lab_${id}`);
  const data = VertexData.ExtractFromMesh(mesh, true, true);
  data.transform(mesh.computeWorldMatrix(true));
  container.dispose();
  return data;
}

/**
 * Crossed billboards, the classic: three quads through the trunk, 60 deg apart, each showing
 * the impostor's view from its side. Normals out from the crown's centre, so it is lit round.
 */
function crossedBillboards(scene: Scene, oak: Species) {
  const { grid, radius, centre } = oak.info;
  const c = new Vector3(...centre), up = Vector3.Up();
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  for (let q = 0; q < 3; q++) {
    const a = (q * Math.PI) / 3, view = new Vector3(Math.sin(a), 0, Math.cos(a));
    const right = Vector3.Cross(view, up);
    // The view's cell, as vegetation.ts's impostor picks it (level: local y 0).
    const s = Math.abs(view.x) + Math.abs(view.z), px = view.x / s, py = view.z / s;
    const cell = [Math.floor(((px + py) * 0.5 + 0.5) * (grid - 1) + 0.5), Math.floor(((px - py) * 0.5 + 0.5) * (grid - 1) + 0.5)];
    const base = positions.length / 3;
    for (const [cx, cy] of corners) {
      const p = c.add(right.scale(cx * 2 * radius)).add(up.scale(cy * 2 * radius));
      const n = p.subtract(c).normalize().add(view.scale(0.3)).normalize();
      positions.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      uvs.push((cell[0] + cx + 0.5) / grid, (cell[1] + cy + 0.5) / grid);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const data = new VertexData();
  Object.assign(data, { positions, normals, uvs, indices });
  const mesh = new Mesh('labBillboards', scene);
  data.applyToMesh(mesh);
  return mesh;
}

/** The game's old broadleaf (field.ts): a four-sided trunk and a flat-shaded crown. */
function oldShapes(scene: Scene) {
  const trunk = MeshBuilder.CreateCylinder('labOldTrunk', { height: 1, diameter: 1, tessellation: 4, cap: Mesh.NO_CAP }, scene);
  const crown = MeshBuilder.CreateIcoSphere('labOldCrown', { radius: 0.5, subdivisions: 1, flat: true }, scene);
  // A tree 1 m tall (field.ts's proportions, mid range): crown 0.6 deep and 0.68 wide.
  trunk.bakeTransformIntoVertices(Matrix.Compose(new Vector3(0.035, 0.4, 0.035), Quaternion.Identity(), new Vector3(0, 0.2, 0)));
  crown.bakeTransformIntoVertices(Matrix.Compose(new Vector3(0.68, 0.6, 0.6), Quaternion.Identity(), new Vector3(0, 0.7, 0)));
  const bark = new StandardMaterial('labOldBark', scene), leaves = new StandardMaterial('labOldLeaves', scene);
  bark.diffuseColor = BARK;
  leaves.diffuseColor = Color3.White();
  for (const m of [bark, leaves]) m.specularColor = Color3.Black();
  trunk.material = bark;
  crown.material = leaves;
  return [trunk, crown];
}

async function techniques(scene: Scene, sun: DirectionalLight): Promise<Technique[]> {
  const oak = await loadSpecies(scene, 'oak');
  const listing = (await fetch('trees/lab/lab.json').then((r) => r.json())) as { models: { id: string; cutOut: boolean }[] };
  const barkU = oak.info.barkU;
  const material = (name: string, cutOut: boolean, through: number, texture: Texture, mask?: Texture) => {
    const m = new StandardMaterial(name, scene);
    m.diffuseTexture = texture;
    m.specularColor = Color3.Black();
    if (cutOut) {
      texture.hasAlpha = true;
      m.useAlphaFromDiffuseTexture = true;
      m.transparencyMode = Material.MATERIAL_ALPHATEST;
      m.alphaCutOff = 0.5;
      m.backFaceCulling = false;
    } else {
      m.transparencyMode = Material.MATERIAL_OPAQUE; // the atlas is shared, its hasAlpha set
    }
    new LabLook(m, sun, barkU, through, mask);
    return m;
  };
  const model = async (id: string) => {
    const mesh = new Mesh(`lab_${id}`, scene);
    (await labGeometry(scene, id)).applyToMesh(mesh);
    const cutOut = listing.models.find((m) => m.id === id)?.cutOut ?? true;
    mesh.material = material(`lab_${id}`, cutOut, cutOut ? 0.9 : 0.35, oak.atlas);
    return [mesh];
  };
  const [lod0, lod1, impostor] = levelMeshes(scene, oak);
  lod1.dispose(); // not its material: the atlas is shared
  const billboards = crossedBillboards(scene, oak);
  billboards.material = material('labBillboards', true, 0.9, oak.impostor, oak.impostorNormal);
  return [
    { id: 'old', title: 'Old shapes (the game today)', note: 'trunk + flat crown', meshes: oldShapes(scene) },
    { id: 'cards', title: 'Leaf cards (the oak today, LOD0)', note: 'folded cards round a skeleton', meshes: [lod0] },
    { id: 'cards_ao', title: 'Leaf cards + AO + light through', note: 'same, crown occlusion, backlight', meshes: await model('cards_ao') },
    { id: 'space_colonization', title: 'Space colonization', note: 'grown into the crown (Runions 2007)', meshes: await model('space_colonization') },
    { id: 'weber_penn', title: 'Weber-Penn parametric', note: 'branch levels by parameters (1995)', meshes: await model('weber_penn') },
    { id: 'l_system', title: 'L-system', note: 'rewriting rules (ABOP fig. 1.25)', meshes: await model('l_system') },
    { id: 'clumps', title: 'Solid clumps (stylized)', note: 'opaque blobs, no cut-out', meshes: await model('clumps') },
    { id: 'billboards', title: 'Crossed billboards', note: '3 quads, impostor views', meshes: [billboards] },
    { id: 'impostor', title: 'Impostor only', note: '1 quad, 8x8 views (far level today)', meshes: [impostor] },
  ];
}

// ---- the groves -------------------------------------------------------------------------------

/** A grove's trees, in the grove's frame (along the runway, away from it), and heights, m. */
const GROVE: [number, number, number][] = [[0, 0, 12], [-7, 6, 9], [6, 7, 10]];
const NEAR_TREES = 1000;

function sign(scene: Scene, at: Vector3, lines: string[]) {
  const width = 1024, height = 300;
  const texture = new DynamicTexture('labSign', { width, height }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = 'rgba(15, 20, 30, 0.82)';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 64px sans-serif';
  ctx.fillText(lines[0], 28, 78);
  ctx.font = '44px sans-serif';
  lines.slice(1).forEach((line, i) => {
    ctx.fillStyle = i === 0 ? '#bcd' : '#fd8';
    ctx.fillText(line, 28, 150 + i * 60);
  });
  texture.update();
  const plane = MeshBuilder.CreatePlane('labSign', { width: 8, height: 8 * height / width }, scene);
  const m = new StandardMaterial('labSign', scene);
  m.diffuseTexture = texture;
  m.emissiveColor = Color3.White();
  m.disableLighting = true;
  plane.material = m;
  plane.position.copyFrom(at);
  plane.billboardMode = Mesh.BILLBOARDMODE_Y;
  return plane;
}

/**
 * A free view of the lab by mouse, to judge the trees close up: drag to orbit, right-drag or
 * Shift-drag to pan, wheel to zoom; double-click goes back to the game's camera. It takes
 * over the main camera just before it draws, and only once the mouse has been used.
 * Returns the function that stops it.
 */
function orbitView(scene: Scene, centre: Vector3, from: Vector3) {
  const canvas = scene.getEngine().getRenderingCanvas();
  if (!canvas) return () => {};
  const target = centre.clone();
  let yaw = Math.atan2(from.x, from.z), pitch = 0.2, radius = 50, on = false;
  let drag: { x: number; y: number; pan: boolean } | undefined;
  const down = (e: PointerEvent) => {
    drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey };
    on = true;
    canvas.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.pan) { // the scene follows the mouse
      const k = radius * 0.0015;
      target.x += Math.cos(yaw) * dx * k;
      target.z -= Math.sin(yaw) * dx * k;
      target.y += dy * k;
    } else {
      yaw -= dx * 0.005;
      pitch = Math.max(-1.4, Math.min(1.5, pitch + dy * 0.005));
    }
  };
  const up = (e: PointerEvent) => {
    drag = undefined;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  };
  const wheel = (e: WheelEvent) => {
    on = true;
    radius = Math.max(1.5, Math.min(300, radius * Math.exp(e.deltaY * 0.0012)));
    e.preventDefault();
  };
  const reset = () => { on = false; };
  const menu = (e: Event) => e.preventDefault();
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('dblclick', reset);
  canvas.addEventListener('contextmenu', menu);
  const eye = new Vector3();
  const observer = scene.onBeforeCameraRenderObservable.add((camera) => {
    if (!on || camera.name !== 'camera') return;
    const flat = Math.cos(pitch);
    eye.set(Math.sin(yaw) * flat, Math.sin(pitch), Math.cos(yaw) * flat).scaleInPlace(radius).addInPlace(target);
    (camera as unknown as { position: Vector3; setTarget(t: Vector3): void }).position.copyFrom(eye);
    (camera as unknown as { setTarget(t: Vector3): void }).setTarget(target);
  });
  return () => {
    scene.onBeforeCameraRenderObservable.remove(observer);
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    canvas.removeEventListener('wheel', wheel);
    canvas.removeEventListener('dblclick', reset);
    canvas.removeEventListener('contextmenu', menu);
  };
}

export interface TreeLab {
  /** The trees, to cast shadows. */
  casters: Mesh[];
  dispose(): void;
}

/**
 * The lab on this map: groves of every technique, or (only) a wood of 400 of one. On the far
 * side of the runway from the RC pilot, near the start.
 */
export async function createTreeLab(scene: Scene, map: FieldMap, sun: DirectionalLight, season: Season, only?: string): Promise<TreeLab> {
  const all = await techniques(scene, sun);
  const shown = only ? all.filter((t) => t.id === only) : all;
  for (const t of all) if (!shown.includes(t)) for (const m of t.meshes) m.dispose(); // the textures are shared
  // Rows along the runway, b metres beyond the start, centred where the pilot looks across
  // them over the start: in view from the ground at once, or nearly.
  const along = new Vector3(Math.sin(map.startHeading), 0, Math.cos(map.startHeading));
  let away = new Vector3(along.z, 0, -along.x);
  const start = new Vector3(map.start[0], 0, map.start[2]);
  const look = start.subtract(new Vector3(map.pilot[0], 0, map.pilot[2])).normalize();
  if (Vector3.Dot(away, look) < 0) away = away.negate();
  const across = Math.max(0.3, Vector3.Dot(away, look));
  const at = (a: number, b: number) => start.add(look.scale(b / across)).add(along.scale(a));

  const signs: Mesh[] = [];
  const tint = LEAVES[season];
  for (const [k, t] of shown.entries()) {
    const trees: [Vector3, number][] = [];
    if (only) { // a wood: 20 by 20, 12 m apart, beyond the runway
      for (let i = 0; i < 400; i++) {
        const p = at((i % 20 - 9.5) * 12 + Math.sin(i * 7.1) * 3, 40 + Math.floor(i / 20) * 12 + Math.cos(i * 3.3) * 3);
        trees.push([p, 9 + (i * 37 % 7)]);
      }
    } else { // groves: two rows, the back one between the front one's groves
      const row = k < 5 ? 0 : 1, place = row ? k - 5 - 1.5 : k - 2;
      for (const [a, b, h] of GROVE) trees.push([at(place * 28 + a, 30 + row * 28 + b), h]);
    }
    const matrices = new Float32Array(16 * trees.length), tints = new Float32Array(4 * trees.length);
    const m = new Matrix(), turn = new Quaternion();
    trees.forEach(([p, h], i) => {
      p.y = heightAt(map, p.x, p.z);
      Quaternion.RotationYawPitchRollToRef(i * 2.4, 0, 0, turn);
      const wide = 0.9 + 0.2 * Math.sin(i * 5.7);
      Matrix.ComposeToRef(new Vector3(h * wide, h, h * wide), turn, p, m);
      m.copyToArray(matrices, 16 * i);
      const shade = 0.88 + 0.24 * ((i * 0.618) % 1);
      tints.set([tint[0] * shade, tint[1] * shade, tint[2] * shade, 1], 4 * i);
    });
    for (const mesh of t.meshes) {
      mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
      if (mesh.name === 'labOldCrown') mesh.thinInstanceSetBuffer('color', tints, 4, true);
      else mesh.thinInstanceSetBuffer('tint', tints, 4, true);
      mesh.alwaysSelectAsActiveMesh = true; // thin instances far from the source's box
      mesh.receiveShadows = false; // as the oak's models (vegetation.ts)
    }
    const triangles = t.meshes.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3, 0);
    if (!only) { // low, in front of the grove
      signs.push(sign(scene, trees[0][0].subtract(away.scale(8)).add(new Vector3(0, 1.4, 0)), [
        t.title,
        t.note,
        `${triangles.toLocaleString('en')} triangles a tree, ${t.meshes.length} draw${t.meshes.length > 1 ? 's' : ''}`,
        `${NEAR_TREES} trees: ${(triangles * NEAR_TREES / 1e6).toFixed(2)} M triangles`,
      ]));
    }
  }
  const casters = shown.flatMap((t) => t.meshes);
  const stopView = orbitView(scene, at(0, 44).add(new Vector3(0, 5, 0)), look.negate());
  debugLog('tree lab:', shown.map((t) => t.id).join(' '));
  return {
    casters,
    dispose() {
      stopView();
      for (const mesh of [...casters, ...signs]) mesh.dispose(false, true);
    },
  };
}
