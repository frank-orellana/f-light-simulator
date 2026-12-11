// Tree lab (developers: ?debug=1&treelab=1): the same five kinds of tree (broad, tall,
// spreading, spruce, bush) made by each technique, one bordered square per technique,
// across the runway from the RC pilot and under a big sign with its name and cost, to judge
// how each looks against what it costs (docs/TREES.md, "Tree lab"). &treelab=<technique>
// plants instead a wood of 400 of one, to compare frame rates.
// Models: tools/models/treeLab.py (pnpm trees lab) and the oak (trees.py). Every tree is
// drawn whole at every distance (no levels of detail) and is not solid. Signs in English:
// a developer's tool, like the tree readout.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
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
import { levelMeshes, loadSpecies } from './vegetation';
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

/** One kind of tree in a technique: its meshes (a tree 1 m tall at the origin) and its trees' heights, m. */
interface Entry {
  id: string;
  meshes: Mesh[];
  heights: number[];
  /** Leaf colour against the oak's. */
  tint: [number, number, number];
}

interface Technique {
  id: string;
  title: string;
  note: string;
  entries: Entry[];
}

interface LabList {
  variants: { id: string; label: string; tint: [number, number, number] }[];
  models: { id: string; technique: string; variant: string; cutOut: boolean }[];
  /** Billboard views per kind, every 180 / views deg. */
  views: number;
}

/** How tall each kind of tree stands, m. */
const HEIGHT: Record<string, number> = { round: 10, tall: 12, spread: 8, spruce: 12, bush: 4.5 };
const pair = (id: string) => [HEIGHT[id] * 0.95, HEIGHT[id] * 1.08];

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
 * Crossed billboards, the classic: quads through the trunk, evenly apart, each showing a view
 * of the tree rendered from its side (tools/models/treeLab.py), branches and all. Normals out
 * from the crown's centre, so it is lit round.
 */
function crossedBillboards(scene: Scene, id: string, quads: number, views: number) {
  const up = Vector3.Up(), c = new Vector3(0, 0.5, 0), half = 0.6;
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let q = 0; q < quads; q++) {
    const a = (q * Math.PI) / quads, view = new Vector3(Math.sin(a), 0, Math.cos(a));
    const cell = (q * views) / quads; // the view from that side
    const right = Vector3.Cross(view, up);
    const base = positions.length / 3;
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = c.add(right.scale(cx * half)).add(up.scale(cy * half));
      const n = p.subtract(c).normalize().add(view.scale(0.3)).normalize();
      positions.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      uvs.push((cell + (cx + 1) / 2) / views, (cy + 1) / 2);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const data = new VertexData();
  Object.assign(data, { positions, normals, uvs, indices });
  const mesh = new Mesh(`labBillboards${quads}_${id}`, scene);
  data.applyToMesh(mesh);
  return mesh;
}

/** The game's old shapes (field.ts), five ways: a four-sided trunk, a flat-shaded crown or cone. */
function oldShapes(scene: Scene, id: string, bark: StandardMaterial, leaves: StandardMaterial) {
  // trunk: height, width; crown: width, height, depth and centre height (a tree 1 m tall)
  const shape: Record<string, { trunk: [number, number]; crown: [number, number, number, number]; cone?: boolean }> = {
    round: { trunk: [0.4, 0.035], crown: [0.68, 0.6, 0.6, 0.7] },
    tall: { trunk: [0.3, 0.03], crown: [0.4, 0.7, 0.4, 0.65] },
    spread: { trunk: [0.35, 0.04], crown: [0.95, 0.4, 0.9, 0.66] },
    spruce: { trunk: [0.25, 0.025], crown: [0.5, 0.86, 0.5, 0.57], cone: true },
    bush: { trunk: [0.1, 0.03], crown: [0.8, 0.5, 0.8, 0.28] },
  };
  const s = shape[id], [th, tw] = s.trunk, [w, h, d, y] = s.crown;
  const trunk = MeshBuilder.CreateCylinder(`labOldTrunk_${id}`, { height: 1, diameter: 1, tessellation: 4, cap: Mesh.NO_CAP }, scene);
  const crown = s.cone
    ? MeshBuilder.CreateCylinder(`labOldCone_${id}`, { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 6, cap: Mesh.NO_CAP }, scene)
    : MeshBuilder.CreateIcoSphere(`labOldCrown_${id}`, { radius: 0.5, subdivisions: 1, flat: true }, scene);
  trunk.bakeTransformIntoVertices(Matrix.Compose(new Vector3(tw, th, tw), Quaternion.Identity(), new Vector3(0, th / 2, 0)));
  crown.bakeTransformIntoVertices(Matrix.Compose(new Vector3(w, h, d), Quaternion.Identity(), new Vector3(0, y, 0)));
  trunk.material = bark;
  crown.material = leaves;
  return [trunk, crown];
}

async function techniques(scene: Scene, sun: DirectionalLight): Promise<Technique[]> {
  const oak = await loadSpecies(scene, 'oak');
  const lab = (await fetch('trees/lab/lab.json').then((r) => r.json())) as LabList;
  const barkU = oak.info.barkU;
  const material = (name: string, cutOut: boolean, through: number, texture: Texture, leafU = barkU) => {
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
    new LabLook(m, sun, leafU, through);
    return m;
  };
  const model = async (id: string, cutOut: boolean) => {
    const mesh = new Mesh(`lab_${id}`, scene);
    (await labGeometry(scene, id)).applyToMesh(mesh);
    mesh.material = material(`lab_${id}`, cutOut, cutOut ? 0.9 : 0.35, oak.atlas);
    return [mesh];
  };
  const kinds = (technique: string) => Promise.all(lab.variants.map(async (v): Promise<Entry> => {
    const m = lab.models.find((x) => x.technique === technique && x.variant === v.id)!;
    return { id: v.id, meshes: await model(m.id, m.cutOut), heights: pair(v.id), tint: v.tint };
  }));
  const bark = new StandardMaterial('labOldBark', scene), leaves = new StandardMaterial('labOldLeaves', scene);
  bark.diffuseColor = BARK;
  leaves.diffuseColor = Color3.White();
  for (const m of [bark, leaves]) m.specularColor = Color3.Black();
  const [lod0, lod1, impostor] = levelMeshes(scene, oak);
  lod0.dispose();
  lod1.dispose(); // not their materials: the atlas is shared
  // The views of each kind, for billboards of any number of quads.
  const views = new Map(lab.variants.map((v) => {
    const t = new Texture(`trees/lab/bb_${v.id}.png`, scene);
    t.hasAlpha = true;
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
    return [v.id, t];
  }));
  const billboards = (quads: number, note: string): Technique => ({
    id: `billboards${quads}`, title: `Crossed billboards, ${quads} quads`, note,
    entries: lab.variants.map((v) => {
      const mesh = crossedBillboards(scene, v.id, quads, lab.views);
      mesh.material = material(`labBillboards${quads}_${v.id}`, true, 0, views.get(v.id)!, 0); // colours baked: no tint
      return { id: v.id, meshes: [mesh], heights: pair(v.id), tint: [1, 1, 1] as [number, number, number] };
    }),
  });
  return [
    {
      id: 'old', title: 'Old shapes (the game today)', note: 'a trunk and a flat crown or cone',
      entries: lab.variants.map((v) => ({ id: v.id, meshes: oldShapes(scene, v.id, bark, leaves), heights: pair(v.id), tint: v.tint })),
    },
    billboards(3, 'baked views, branches too, 60 deg apart'),
    billboards(4, 'baked views, 45 deg apart'),
    billboards(6, 'baked views, 30 deg apart'),
    {
      id: 'impostor', title: 'Impostor (the oak only)', note: '1 quad, 8x8 views: the far level today',
      entries: [{ id: 'oak', meshes: [impostor], heights: [6, 7, 8, 9, 10, 10.5, 11, 12, 13, 14], tint: [1, 1, 1] }],
    },
    { id: 'space_colonization', title: 'Space colonization', note: 'grown into the crown (Runions 2007)', entries: await kinds('space_colonization') },
    { id: 'weber_penn', title: 'Weber-Penn parametric', note: 'branch levels by parameters (1995)', entries: await kinds('weber_penn') },
    { id: 'l_system', title: 'L-system', note: 'rewriting rules (ABOP fig. 1.25)', entries: await kinds('l_system') },
    { id: 'clumps', title: 'Solid clumps (stylized)', note: 'opaque blobs, no cut-out', entries: await kinds('clumps') },
  ];
}

// ---- the squares ------------------------------------------------------------------------------

const NEAR_TREES = 1000;
const PLOT = { width: 54, depth: 42, halfX: 25, halfZ: 19 };
/** Metres across a sign at 1 m scale; signs grow with distance to stay readable. */
const SIGN_WIDTH = 14, SIGN_AT = 100;

function sign(scene: Scene, at: Vector3, lines: string[]) {
  const width = 1024, height = 320;
  const texture = new DynamicTexture('labSign', { width, height }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = 'rgba(15, 20, 30, 0.9)';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 66px sans-serif';
  ctx.fillText(lines[0], 24, 76, width - 48);
  ctx.font = '48px sans-serif';
  lines.slice(1).forEach((line, i) => {
    ctx.fillStyle = ['#bcd', '#9c9', '#fd8'][i] ?? '#fff';
    ctx.fillText(line, 24, 150 + i * 70, width - 48);
  });
  texture.update();
  const plane = MeshBuilder.CreatePlane('labSign', { width: SIGN_WIDTH, height: SIGN_WIDTH * height / width }, scene);
  const m = new StandardMaterial('labSign', scene);
  m.diffuseTexture = texture;
  m.emissiveColor = Color3.White();
  m.disableLighting = true;
  m.alpha = 0.99; // drawn with the transparent ones, after the trees...
  m.depthFunction = Constants.ALWAYS; // ...and never behind one
  plane.material = m;
  plane.position.copyFrom(at);
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  return plane;
}

/**
 * A free view of the lab by mouse, to judge the trees close up: drag to orbit, right-drag or
 * Shift-drag to pan, wheel to zoom; double-click goes back to the game's camera. It takes
 * over the main camera just before it draws, and only once the mouse has been used.
 * Returns the function that stops it.
 */
function orbitView(scene: Scene, centre: Vector3, from: Vector3, distance: number) {
  const canvas = scene.getEngine().getRenderingCanvas();
  if (!canvas) return () => {};
  const target = centre.clone();
  let yaw = Math.atan2(from.x, from.z), pitch = 0.35, radius = distance, on = false;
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
 * The lab on this map: a square per technique, or (only) a wood of 400 of the technique
 * `only` names. Beyond the start as the RC pilot sees it.
 */
export async function createTreeLab(scene: Scene, map: FieldMap, sun: DirectionalLight, season: Season, only?: string): Promise<TreeLab> {
  const all = await techniques(scene, sun);
  const wood = only ? all.find((t) => t.id === only) : undefined;
  const shown = wood ? [wood] : all;
  for (const t of all) if (!shown.includes(t)) for (const e of t.entries) for (const m of e.meshes) m.dispose(); // the textures are shared
  // From the pilot over the start and beyond: depth along that line, a square's width across it.
  const start = new Vector3(map.start[0], 0, map.start[2]);
  const look = start.subtract(new Vector3(map.pilot[0], 0, map.pilot[2]));
  look.y = 0;
  look.normalize();
  const across = new Vector3(look.z, 0, -look.x);
  const at = (x: number, z: number) => start.add(across.scale(x)).add(look.scale(z));
  const ground = (p: Vector3) => { p.y = heightAt(map, p.x, p.z); return p; };
  const tint = LEAVES[season];

  // Where each tree stands: [entry, height, position].
  const planted = new Map<Entry, { p: Vector3; h: number }[]>();
  const put = (e: Entry, p: Vector3, h: number) => planted.set(e, [...planted.get(e) ?? [], { p: ground(p), h }]);
  const lines: Mesh[] = [], signs: Mesh[] = [];
  const COLUMNS = 3, FIRST = 40;
  if (wood) { // 20 by 20, 12 m apart, evenly among its kinds
    for (let i = 0; i < 400; i++) {
      const e = wood.entries[i % wood.entries.length];
      put(e, at((i % 20 - 9.5) * 12 + Math.sin(i * 7.1) * 3, FIRST + Math.floor(i / 20) * 12 + Math.cos(i * 3.3) * 3), e.heights[i % e.heights.length] * (0.9 + 0.2 * ((i * 0.618) % 1)));
    }
  } else {
    shown.forEach((t, k) => {
      const row = Math.floor(k / COLUMNS), inRow = Math.min(COLUMNS, shown.length - row * COLUMNS);
      const cx = (k % COLUMNS - (inRow - 1) / 2) * PLOT.width, cz = FIRST + PLOT.depth / 2 + row * (PLOT.depth + 8);
      // Its trees: one of each kind, then the second of each, five to a row.
      const trees = [0, 1].flatMap((n) => t.entries.map((e) => ({ e, h: e.heights[n % e.heights.length] })))
        .concat(t.entries.length === 1 ? t.entries[0].heights.slice(2).map((h) => ({ e: t.entries[0], h })) : []);
      const rows = Math.ceil(trees.length / 5);
      trees.forEach(({ e, h }, i) => {
        const col = i % 5, r = Math.floor(i / 5);
        put(e, at(cx + (col - 2) * 9 + Math.sin(i * 3.7) * 1.2, cz + (r - (rows - 1) / 2) * 15 + Math.cos(i * 2.9) * 1.5), h);
      });
      // Its square, on the ground, and its sign above the near edge.
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b]) => [cx + a * PLOT.halfX, cz + b * PLOT.halfZ]);
      const edge: Vector3[] = [];
      for (let c = 0; c < 4; c++) {
        for (let s = 0; s < 10; s++) {
          const f = s / 10;
          const p = at(corners[c][0] + (corners[c + 1][0] - corners[c][0]) * f, corners[c][1] + (corners[c + 1][1] - corners[c][1]) * f);
          edge.push(ground(p).add(new Vector3(0, 0.25, 0)));
        }
      }
      edge.push(edge[0]);
      const line = MeshBuilder.CreateLines(`labSquare_${t.id}`, { points: edge }, scene);
      line.color = new Color3(1, 0.95, 0.5);
      lines.push(line);
      const tris = t.entries.map((e) => e.meshes.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3, 0));
      const range = Math.min(...tris) === Math.max(...tris) ? `${tris[0].toLocaleString('en')}` : `${Math.min(...tris).toLocaleString('en')}-${Math.max(...tris).toLocaleString('en')}`;
      const average = tris.reduce((a, b) => a + b, 0) / tris.length;
      const draws = t.entries.reduce((sum, e) => sum + e.meshes.length, 0);
      signs.push(sign(scene, ground(at(cx, cz - PLOT.halfZ - 2)).add(new Vector3(0, 15, 0)), [
        t.title,
        t.note,
        `${t.entries.map((e) => e.id).join(' / ')}`,
        `${range} triangles a tree, ${draws} draws | ${NEAR_TREES} trees: ${(average * NEAR_TREES / 1e6).toFixed(2)} M`,
      ]));
    });
  }

  const matrices = new Matrix(), turn = new Quaternion();
  let n = 0;
  for (const t of shown) {
    for (const e of t.entries) {
      const trees = planted.get(e) ?? [];
      const m = new Float32Array(16 * trees.length), tints = new Float32Array(4 * trees.length);
      trees.forEach(({ p, h }, i) => {
        Quaternion.RotationYawPitchRollToRef(++n * 2.4, 0, 0, turn);
        const wide = 0.9 + 0.2 * Math.sin(n * 5.7);
        Matrix.ComposeToRef(new Vector3(h * wide, h, h * wide), turn, p, matrices);
        matrices.copyToArray(m, 16 * i);
        const shade = 0.88 + 0.24 * ((n * 0.618) % 1);
        tints.set([tint[0] * e.tint[0] * shade, tint[1] * e.tint[1] * shade, tint[2] * e.tint[2] * shade, 1], 4 * i);
      });
      for (const mesh of e.meshes) {
        mesh.thinInstanceSetBuffer('matrix', m, 16, true);
        mesh.thinInstanceSetBuffer(/^labOld(Crown|Cone)/.test(mesh.name) ? 'color' : 'tint', tints, 4, true);
        mesh.alwaysSelectAsActiveMesh = true; // thin instances far from the source's box
        mesh.receiveShadows = false; // as the oak's models (vegetation.ts)
      }
    }
  }
  const meshes = shown.flatMap((t) => t.entries.flatMap((e) => e.meshes));
  // The impostor's quad would cast a square shadow (its cut-out is not in the shadow pass).
  const casters = meshes.filter((m) => m.name !== 'oakImpostor');

  const middle = at(0, FIRST + PLOT.depth / 2 + (Math.ceil(shown.length / COLUMNS) - 1) * (PLOT.depth + 8) / 2);
  const stopView = wood ? () => {} : orbitView(scene, ground(middle).add(new Vector3(0, 4, 0)), look.negate(), 130);
  // Signs grow with their distance from the main camera (not the radio's), after the orbit moved it.
  const sizeSigns = scene.onBeforeCameraRenderObservable.add((camera) => {
    if (camera.name !== 'camera') return;
    const eye = (camera as unknown as { position: Vector3 }).position;
    for (const s of signs) s.scaling.setAll(Math.max(0.2, Vector3.Distance(eye, s.position) / SIGN_AT));
  });
  debugLog('tree lab:', shown.map((t) => t.id).join(' '));
  return {
    casters,
    dispose() {
      scene.onBeforeCameraRenderObservable.remove(sizeSigns);
      stopView();
      for (const mesh of [...meshes, ...signs, ...lines]) mesh.dispose(false, true);
    },
  };
}
