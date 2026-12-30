// The few trees nearest the camera and the aircraft, drawn as models in place of their pictures.
// Any models: it knows a tree only as a kind's meshes, 1 m tall, and where each tree stands.
// By count, not by distance: in a wood, models drawn to 35 m were hundreds, many leaves deep over
// one another, and halved a slow phone's frame rate; the nearest dozen cost the same in a wood as
// in a field. A picture beside the camera also fills the screen with several layers of it, so each
// one a model replaces is saved.
// In view first: a tree out of the camera's view counts as farther away the farther out of it (Sight: the picture's own shape, so not the ground under it), so most
// of the models are ahead and reach farther there, and the closest ones all round stay models. The shader
// measures the same way as the search, so a tree gives way as gradually when the camera turns as when it moves.
// In flight the models fill a shape on the ground instead, about where the eyes are (treeFocus.ts): a tree then counts as far as
// the smallest copy of that shape that holds it reaches. Trees the cockpit hides are left out (cockpitCover.ts).
// The hand-over: over a few metres a tree's model gives way to its picture, dot by dot (the dither of
// distanceFade.ts). Those metres lie in the widest gap between one tree's distance and the next one's, among
// the last third of the nearest, so with the camera still no tree is half and half: from the air, where all
// are about as far away, most of them were. As the gap moves to other trees the metres follow in a moment, so
// no tree pops; they are never past the first tree that is not among the nearest, which has no model.
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { Material } from '@babylonjs/core/Materials/material';
import { Vector3, type Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { BAYER } from './distanceFade';
import type { Hidden } from './cockpitCover';
import { curveFar, type Curve } from './treeFocus';

/** The share of the nearest that are models wherever the widest gap is. */
const SURE = 0.85;
/** The hand-over is at most this wide, m, and follows its gap at this pace, s. */
const BAND = 4, FOLLOW = 0.25;
/** The aircraft's share of the models: seen from the ground, it may fly by trees far from the camera. */
const AIRCRAFT = 0.25;
/** The aircraft has its whole share from this far from the camera, m: beside it, the camera's trees are its trees too. */
const APART = 80;
/** A tree counts as this many metres farther for each metre it is out of view. */
const OUTSIDE = 6;
/** A tree is taken as a ball this wide from its middle, standing on the ground, m: in view while any of it is. */
const BALL = 8;
/** The view is taken this much wider on each side, for turning, and never wider than WIDEST; in VR, as wide as a headset's. All from its middle, rad. */
const WIDER = 0.17, WIDEST = 1.4, HEADSET = 1.05;
const CELL = 16;
/** With a shape, the models give way to their pictures over the last of their reach, m: there the shape does not end by itself. */
const EDGE = 20;

/** What a camera sees: which way is ahead of it and up (3 numbers each, length 1), then the cosine and sine of the angle from its middle to its sides, and to its top and bottom. */
export type Sight = Float32Array;
export const newSight = (): Sight => Float32Array.of(0, 0, 1, 0, 1, 0, 0, 1, 0, 1);

const AHEAD = Vector3.Forward(), UP = Vector3.Up(), way = new Vector3();
/** What a camera sees, the shape of its picture, and wider by as much on every side, rad. */
export function sightOf(camera: Camera, sight: Sight, wider = WIDER) {
  camera.getDirectionToRef(AHEAD, way);
  way.normalize().toArray(sight, 0);
  camera.getDirectionToRef(UP, way);
  way.normalize().toArray(sight, 3);
  const aspect = camera.getEngine().getAspectRatio(camera), side = Math.tan(camera.fov / 2), vr = camera.rigCameras.length > 0;
  const up = camera.fovMode === Camera.FOVMODE_HORIZONTAL_FIXED ? side / aspect : side;
  const across = Math.min((vr ? HEADSET : Math.atan(up * aspect)) + wider, WIDEST), high = Math.min((vr ? HEADSET : Math.atan(up)) + wider, WIDEST);
  sight[6] = Math.cos(across);
  sight[7] = Math.sin(across);
  sight[8] = Math.cos(high);
  sight[9] = Math.sin(high);
  return sight;
}

const NONE = newSight();

/** Finds the few places nearest a point, with no memory of its own made at each search. */
export class NearestPlaces {
  /** The last search's: their numbers, near to far, and how far the first one left out is (at most the reach). */
  readonly found: Int32Array;
  radius = 0;
  /** Where the last gap() starts and ends, m. */
  start = 0;
  end = 0;
  private readonly places: Float32Array;
  private readonly far: Float64Array;
  private readonly starts: Int32Array;
  private readonly order: Int32Array;
  private readonly x0: number;
  private readonly z0: number;
  private readonly cell: number;
  private readonly across: number;
  private readonly down: number;

  /** places: x, y, z of each; most: that any search asks for. */
  constructor(places: Float32Array, most: number) {
    this.places = places;
    this.found = new Int32Array(most + 1);
    this.far = new Float64Array(most + 1);
    const count = places.length / 3;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < count; i++) {
      x0 = Math.min(x0, places[3 * i]); x1 = Math.max(x1, places[3 * i]);
      z0 = Math.min(z0, places[3 * i + 2]); z1 = Math.max(z1, places[3 * i + 2]);
    }
    const size = count ? Math.max(x1 - x0, z1 - z0) : 0;
    this.cell = Math.max(CELL, size / 512);
    this.x0 = count ? x0 : 0;
    this.z0 = count ? z0 : 0;
    this.across = count ? Math.floor((x1 - x0) / this.cell) + 1 : 0;
    this.down = count ? Math.floor((z1 - z0) / this.cell) + 1 : 0;
    // Each cell's places one after another in `order`, from its start.
    this.starts = new Int32Array(this.across * this.down + 1);
    this.order = new Int32Array(count);
    const cellOf = (i: number) => Math.floor((places[3 * i + 2] - this.z0) / this.cell) * this.across + Math.floor((places[3 * i] - this.x0) / this.cell);
    for (let i = 0; i < count; i++) this.starts[cellOf(i) + 1]++;
    for (let c = 0; c < this.across * this.down; c++) this.starts[c + 1] += this.starts[c];
    const next = this.starts.slice();
    for (let i = 0; i < count; i++) this.order[next[cellOf(i)]++] = i;
  }

  /**
   * The nearest `most` to a point within reach, in `found`: how many. sight: those out of it count as farther; curve: how far each
   * counts as, in place of its distance (both as nearestFar in the shader). hidden: whether one, so far from the point, is left out.
   */
  search(x: number, y: number, z: number, most: number, reach: number, sight?: Sight, curve?: Curve, hidden?: (id: number, dx: number, dy: number, dz: number) => boolean) {
    const { found, far, cell } = this;
    // Its numbers by name, the way to its side among them: asked for each tree near.
    const [ax, ay, az, ux, uy, uz, cosAcross, sinAcross, cosHigh, sinHigh] = sight ?? NONE, sx = uy * az - uz * ay, sy = uz * ax - ux * az, sz = ux * ay - uy * ax;
    // With a shape, from where it fills from: the first trees found are then the last ones left, and most cells need no look.
    const from = curve ? Math.min(curve[2], reach) : 0, half = cell / 2, steep = curve ? cell * Math.SQRT1_2 * (1 + Math.sqrt(curve[3]) / 2) : 0;
    const column = Math.floor((x + (curve ? curve[0] * from : 0) - this.x0) / cell), row = Math.floor((z + (curve ? curve[1] * from : 0) - this.z0) / cell);
    let count = 0;
    for (let ring = 0; (ring - 1) * cell < reach + from; ring++) {
      // Rings of cells round the point's own: nothing in this one is nearer than the rings inside it are wide.
      if (!curve && count > most && far[0] <= (Math.max(ring - 1, 0) * cell) ** 2) break;
      for (let r = row - ring; r <= row + ring; r++) {
        if (r < 0 || r >= this.down) continue;
        const step = r === row - ring || r === row + ring ? 1 : 2 * ring;
        for (let c = column - ring; c <= column + ring; c += step) {
          if (c < 0 || c >= this.across) continue;
          const at = r * this.across + c;
          if (curve) {
            if (this.starts[at] === this.starts[at + 1]) continue;
            const mx = this.x0 + c * cell + half - x, mz = this.z0 + r * cell + half - z;
            if (Math.max(Math.abs(mx) - half, 0) ** 2 + Math.max(Math.abs(mz) - half, 0) ** 2 >= reach * reach) continue;
            // From its middle to its corners a cell counts as this much less at most.
            if (count > most && Math.max(curveFar(curve, mx, mz) - steep, 0) ** 2 >= far[0]) continue;
          }
          for (let i = this.starts[at]; i < this.starts[at + 1]; i++) {
            const id = this.order[i], dx = this.places[3 * id] - x, dy = this.places[3 * id + 1] - y, dz = this.places[3 * id + 2] - z;
            let d = dx * dx + dy * dy + dz * dz;
            if (d >= reach * reach) continue;
            if (curve) d = curveFar(curve, dx, dz) ** 2;
            if (count > most && d >= far[0]) continue;
            if (sight) {
              const middle = dy + BALL, along = dx * ax + middle * ay + dz * az;
              const across = Math.abs(dx * sx + middle * sy + dz * sz) * cosAcross - along * sinAcross;
              const high = Math.abs(dx * ux + middle * uy + dz * uz) * cosHigh - along * sinHigh;
              const out = Math.max(across, high) - BALL;
              if (out > 0) d = (Math.sqrt(d) + OUTSIDE * out) ** 2;
            }
            if (!curve && d >= reach * reach || count > most && d >= far[0] || hidden?.(id, dx, dy, dz)) continue;
            if (count > most) this.sink(d, id, count);
            else {
              // Up from the end, past those less far.
              let k = count++;
              for (; k > 0 && far[(k - 1) >> 1] < d; k = (k - 1) >> 1) { far[k] = far[(k - 1) >> 1]; found[k] = found[(k - 1) >> 1]; }
              far[k] = d;
              found[k] = id;
            }
          }
        }
      }
    }
    // Near to far: the farthest of those left goes to the end, again and again.
    for (let end = count - 1; end > 0; end--) {
      const d = far[end], id = found[end];
      far[end] = far[0];
      found[end] = found[0];
      this.sink(d, id, end);
    }
    this.radius = count > most ? Math.sqrt(far[most]) : !curve ? reach : count ? Math.sqrt(far[count - 1]) + BAND : 0;
    return Math.min(count, most);
  }

  /** Puts one in place of the farthest of the first n, which are a heap while a search goes on: each farther than the two below it. */
  private sink(d: number, id: number, n: number) {
    const { far, found } = this;
    let k = 0;
    for (let below = 1; below < n; below = 2 * k + 1) {
      if (below + 1 < n && far[below + 1] > far[below]) below++;
      if (far[below] <= d) break;
      far[k] = far[below];
      found[k] = found[below];
      k = below;
    }
    far[k] = d;
    found[k] = id;
  }

  /** Of the last search's n places: the widest gap from one's distance to the next one's, past the first `sure` of them. */
  gap(n: number, sure: number) {
    this.start = this.end = 0;
    for (let i = Math.max(sure, 1) - 1; i < n; i++) {
      const a = Math.sqrt(this.far[i]), b = i + 1 < n ? Math.sqrt(this.far[i + 1]) : this.radius;
      if (b - a >= this.end - this.start) { this.start = a; this.end = b; }
    }
  }
}

/** Shows a material's trees by how near they are: the models, or the pictures in their place. */
class NearestFade extends MaterialPluginBase {
  private readonly spheres: Float32Array;
  private readonly models: boolean;

  /**
   * spheres: where the models are, about the camera and about the aircraft: x, y, z and how far out (0: none), m; then
   * how far out each one's hand-over to the pictures starts; then the camera's Sight; then the Curve (its last below 0: none) and
   * with it the models' reach.
   */
  constructor(material: Material, spheres: Float32Array, models: boolean) {
    super(material, 'NearestFade', 211, { NEAREST_FADE: false, NEAREST_MODELS: false }); // before the leaves' short program, which ends the shader
    this.spheres = spheres;
    this.models = models;
    this._enable(true);
  }

  override getClassName() { return 'NearestFade'; }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.NEAREST_FADE = true;
    defines.NEAREST_MODELS = this.models;
  }
  override getUniforms() {
    const declarations = `#ifdef NEAREST_FADE
uniform vec4 nearestEye;
uniform vec4 nearestAircraft;
uniform vec4 nearestStarts;
uniform vec4 nearestView;
uniform vec4 nearestCurve;
uniform vec3 nearestAhead;
uniform vec3 nearestUp;
#endif`;
    return {
      ubo: [{ name: 'nearestEye', size: 4, type: 'vec4' }, { name: 'nearestAircraft', size: 4, type: 'vec4' }, { name: 'nearestStarts', size: 4, type: 'vec4' }, { name: 'nearestView', size: 4, type: 'vec4' }, { name: 'nearestCurve', size: 4, type: 'vec4' }, { name: 'nearestAhead', size: 3, type: 'vec3' }, { name: 'nearestUp', size: 3, type: 'vec3' }],
      vertex: declarations,
      fragment: declarations,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    const s = this.spheres, o = this._material.getScene().floatingOriginOffset; // as the shader's positions
    ubo.updateFloat4('nearestEye', s[0] - o.x, s[1] - o.y, s[2] - o.z, s[3]);
    ubo.updateFloat4('nearestAircraft', s[4] - o.x, s[5] - o.y, s[6] - o.z, s[7]);
    ubo.updateFloat4('nearestStarts', s[8], s[9], s[24], 0);
    ubo.updateFloat3('nearestAhead', s[10], s[11], s[12]);
    ubo.updateFloat3('nearestUp', s[13], s[14], s[15]);
    ubo.updateFloat4('nearestView', s[16], s[17], s[18], s[19]);
    ubo.updateFloat4('nearestCurve', s[20], s[21], s[22], s[23]);
  }
  override getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType !== 'fragment') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
#ifdef NEAREST_FADE
varying float vNearest;
float nearestIn(vec4 sphere, float start, float far) {
  return sphere.w > 0.0 ? clamp((sphere.w - far) / (sphere.w - start), 0.0, 1.0) : 0.0;
}
// How far a tree counts as from the camera: by the shape, if any, and farther out of its view (NearestPlaces.search).
float nearestFar(vec3 to) {
  vec3 middle = to + vec3(0.0, ${BALL.toFixed(1)}, 0.0);
  float along = dot(middle, nearestAhead);
  float across = abs(dot(middle, cross(nearestUp, nearestAhead))) * nearestView.x - along * nearestView.y;
  float high = abs(dot(middle, nearestUp)) * nearestView.z - along * nearestView.w;
  float far = length(to);
  if (nearestCurve.w >= 0.0) { // curveFar, treeFocus.ts
    float beyond = dot(to.xz, nearestCurve.xy) - nearestCurve.z, side = dot(to.xz, vec2(nearestCurve.y, -nearestCurve.x));
    far = 0.5 * (beyond + sqrt(beyond * beyond + nearestCurve.w * side * side));
  }
  return far + ${OUTSIDE.toFixed(1)} * max(max(across, high) - ${BALL.toFixed(1)}, 0.0);
}
#endif`,
        // The same all over a tree. All of its corners at one point: nothing is drawn.
        CUSTOM_VERTEX_MAIN_END: `
#ifdef NEAREST_FADE
  vec3 fromEye = finalWorld[3].xyz - nearestEye.xyz;
  float within = nearestCurve.w >= 0.0 ? clamp((nearestStarts.z - length(fromEye)) / ${EDGE.toFixed(1)}, 0.0, 1.0) : 1.0;
  vNearest = max(within * nearestIn(nearestEye, nearestStarts.x, nearestFar(fromEye)),
    nearestIn(nearestAircraft, nearestStarts.y, distance(finalWorld[3].xyz, nearestAircraft.xyz)));
#ifdef NEAREST_MODELS
  if (vNearest <= 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
#else
  if (vNearest >= 1.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
#endif
#endif`,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
#ifdef NEAREST_FADE
varying float vNearest;
#endif`,
      CUSTOM_FRAGMENT_MAIN_BEGIN: `
#ifdef NEAREST_FADE
  if (vNearest > 0.0 && vNearest < 1.0) {
    ${BAYER}
#ifdef NEAREST_MODELS
    if (vNearest < bayer) discard;
#else
    if (vNearest >= bayer) discard;
#endif
  }
#endif`,
    };
  }
}

/** A tree as it is drawn: of kind k, its matrix (from a tree 1 m tall at the origin to its place), its tints per look (r, g, b, k). */
export interface DrawnTree { kind: number; matrix: Matrix; looks: number[][] }

export interface NearestTrees {
  /** The models' materials, which dispose leaves. */
  materials: Material[];
  /** Where the next tree stands and of which kind it is, before build. */
  add(matrix: Matrix, kind: number): void;
  build(): void;
  /** Every frame: the models to where the camera and the aircraft are now. curve: the shape they fill, or the nearest in view; hidden: trees to leave out. */
  update(eye: Vector3, aircraft: Vector3, camera: Camera, curve?: Curve, hidden?: Hidden): void;
  /** Shows look i of the tints. */
  show(look: number): void;
  showAll(shown: boolean): void;
  dispose(): void;
}

/**
 * models: per kind, the meshes that make a tree 1 m tall at the origin; count: how many trees are drawn
 * with them; pictures: the material that draws those trees farther away; all: how many trees there are, and
 * treeAt: one of them, by its place in the order they are added. Only where each stands is kept, and the rest
 * asked for again as it comes near: kept, it was 23 MB in a map of 195,000 trees.
 */
export function nearestTrees(models: Mesh[][], count: number, pictures: Material, all: number, treeAt: (i: number) => DrawnTree, reach: number, wider = WIDER): NearestTrees {
  const spheres = new Float32Array(25), sight: Sight = spheres.subarray(10, 20);
  const materials = [...new Set(models.flat().map((m) => m.material!))];
  for (const m of materials) new NearestFade(m, spheres, true);
  // Wood is solid, and what is solid is drawn first; among what is cut out it can come after the leaves that hide most of it (upload).
  const wood = new Set(materials.filter((m) => m.transparencyMode === Material.MATERIAL_OPAQUE));
  for (const m of wood) m.needAlphaTestingForMesh = () => true;
  new NearestFade(pictures, spheres, false);
  const feet = new Float32Array(3 * all);
  /** The room each whole tree takes: half its height, and how wide it is from the trunk, m; sizes: of each kind's model. */
  const rooms = new Float32Array(2 * all), sizes = models.map((meshes) => {
    let high = 0, wide = 0;
    for (const mesh of meshes) {
      const at = mesh.getVerticesData('position') ?? [];
      for (let i = 0; i < at.length; i += 3) { high = Math.max(high, at[i + 1]); wide = Math.max(wide, Math.hypot(at[i], at[i + 2])); }
    }
    return { half: high / 2, wide };
  });
  let places: NearestPlaces | undefined, added = 0, look = 0, shown = true, drawn = 0, changed = false, shaped = false;
  /** The trees sent last and their numbers, how many, and room for the next: a Map emptied and filled again at each of them was the most of the garbage here. */
  let trees = new Array<DrawnTree>(count), old = new Array<DrawnTree>(count), ids = new Int32Array(count), oldIds = new Int32Array(count), had = 0;
  const now = new Int32Array(count), before = new Int32Array(count), away = new Float32Array(count);
  // Per kind, the copies' matrices and tints: every mesh of it draws the same ones.
  const copies = models.map((meshes) => {
    const matrix = new Float32Array(16 * count), tint = new Float32Array(4 * count);
    for (const mesh of meshes) {
      mesh.thinInstanceSetBuffer('matrix', matrix, 16, false);
      mesh.thinInstanceSetBuffer('tint', tint, 4, false);
      mesh.alwaysSelectAsActiveMesh = true; // round the camera: all but always in view
      mesh.doNotSyncBoundingInfo = true;
      mesh.isPickable = false;
      mesh.isVisible = false;
    }
    return { meshes, matrix, tint, count: 0 };
  });
  /** The nearest to a point join `now`, and its sphere holds them. follow: how much of the way its hand-over goes to where it should be. */
  function gather(p: Vector3, most: number, sphere: number, follow: number, sight?: Sight, curve?: Curve, hidden?: Hidden) {
    const n = most ? places!.search(p.x, p.y, p.z, most, reach, sight, curve, hidden && ((id, dx, dy, dz) => hidden(dx, dy + rooms[2 * id], dz, rooms[2 * id], rooms[2 * id + 1]))) : 0, old = drawn;
    spheres[sphere] = p.x;
    spheres[sphere + 1] = p.y;
    spheres[sphere + 2] = p.z;
    const end = sphere + 3, start = 8 + sphere / 4;
    if (n) {
      places!.gap(n, Math.ceil(SURE * n));
      const middle = (places!.start + places!.end) / 2, half = Math.min(places!.end - places!.start, BAND) / 2, part = spheres[end] ? follow : 1;
      spheres[end] = Math.min(spheres[end] + (middle + half - spheres[end]) * part, places!.radius);
      spheres[start] = Math.min(spheres[start] + (middle - half - spheres[start]) * part, spheres[end] - 0.1);
    } else spheres[end] = 0;
    for (let i = 0; i < n; i++) {
      const id = places!.found[i];
      let k = 0;
      while (k < old && now[k] !== id) k++;
      if (k === old) now[drawn++] = id;
    }
  }
  /** Puts `now` in order from the eye, near to far, whatever shape or place each was chosen by: the near ones hide what is behind them. */
  function sortFrom(eye: Vector3) {
    for (let i = 0; i < drawn; i++) {
      const id = now[i], d = (feet[3 * id] - eye.x) ** 2 + (feet[3 * id + 1] - eye.y) ** 2 + (feet[3 * id + 2] - eye.z) ** 2;
      let k = i;
      for (; k > 0 && away[k - 1] > d; k--) { away[k] = away[k - 1]; now[k] = now[k - 1]; }
      away[k] = d;
      now[k] = id;
    }
  }
  function upload() {
    for (const kind of copies) kind.count = 0;
    [old, trees] = [trees, old];
    [oldIds, ids] = [ids, oldIds];
    // Copies stand about the nearest tree: their places in the whole map would shake in a float.
    const first = drawn ? 3 * now[0] : 0, x = feet[first], y = feet[first + 1], z = feet[first + 2];
    for (let i = 0; i < drawn; i++) {
      const id = now[i];
      let k = 0;
      while (k < had && oldIds[k] !== id) k++;
      const tree = k < had ? old[k] : treeAt(id), kind = copies[tree.kind], at = 16 * kind.count;
      trees[i] = tree;
      ids[i] = id;
      tree.matrix.copyToArray(kind.matrix, at);
      kind.matrix[at + 12] = feet[3 * id] - x;
      kind.matrix[at + 13] = feet[3 * id + 1] - y;
      kind.matrix[at + 14] = feet[3 * id + 2] - z;
      kind.tint.set(tree.looks[look], 4 * kind.count++);
    }
    had = drawn;
    const last = drawn ? 3 * now[drawn - 1] : 0;
    for (const kind of copies) {
      for (const mesh of kind.meshes) {
        mesh.isVisible = kind.count > 0;
        if (!kind.count) continue;
        mesh.position.set(x, y, z);
        // What is cut out is drawn in the order of these (scene.ts): by its nearest tree. Babylon's own come of the copies as they were made, all zeros: no number.
        // Wood goes by the farthest tree, so after every kind's leaves.
        const { centerWorld } = mesh.getBoundingInfo().boundingSphere;
        if (wood.has(mesh.material!)) centerWorld.set(feet[last], feet[last + 1], feet[last + 2]);
        else centerWorld.set(x + kind.matrix[12], y + kind.matrix[13], z + kind.matrix[14]);
        mesh.thinInstanceCount = kind.count;
        mesh.thinInstanceBufferUpdated('matrix');
        mesh.thinInstanceBufferUpdated('tint');
      }
    }
  }
  return {
    materials,
    add({ m }, kind) {
      const { half, wide } = sizes[kind], tree = 2 * added / 3;
      rooms[tree] = half * m[5] + wide * Math.hypot(m[1], m[9]); // more where it leans
      rooms[tree + 1] = wide * Math.max(Math.hypot(m[0], m[2]), Math.hypot(m[8], m[10])) + 2 * half * Math.hypot(m[4], m[6]);
      for (let k = 12; k < 15; k++) feet[added++] = m[k];
    },
    build() { places = new NearestPlaces(feet, count); },
    update(eye, aircraft, camera, curve, hidden) {
      if (!places) return;
      const were = drawn;
      drawn = 0;
      if (shown) {
        const follow = 1 - Math.exp(-pictures.getScene().getEngine().getDeltaTime() / 1000 / FOLLOW);
        const forAircraft = Math.round(count * AIRCRAFT * Math.min(Vector3.Distance(eye, aircraft) / APART, 1));
        sightOf(camera, sight, wider);
        if (curve) spheres.set(curve, 20); else spheres[23] = -1;
        spheres[24] = reach;
        gather(eye, count - forAircraft, 0, shaped === !!curve ? follow : 1, sight, curve, hidden);
        shaped = !!curve;
        gather(aircraft, forAircraft, 4, follow);
      } else spheres[3] = spheres[7] = 0;
      changed ||= drawn !== were;
      for (let i = 0; i < drawn && !changed; i++) changed = now[i] !== before[i];
      if (!changed) return;
      changed = false;
      before.set(now);
      sortFrom(eye); // only when sent: another order alone is not worth sending
      upload();
    },
    show(next) { look = next; changed = true; },
    showAll(show) { shown = show; },
    dispose() { for (const mesh of models.flat()) mesh.dispose(false, false); },
  };
}
