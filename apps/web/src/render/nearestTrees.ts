// The few trees nearest the camera and the aircraft, drawn as models in place of their pictures.
// Any models: it knows a tree only as a kind's meshes, 1 m tall, and where each tree stands.
// By count, not by distance: in a wood, models drawn to 35 m were hundreds, many leaves deep over
// one another, and halved a slow phone's frame rate; the nearest dozen cost the same in a wood as
// in a field. A picture beside the camera also fills the screen with several layers of it, so each
// one a model replaces is saved.
// The hand-over: over a few metres a tree's model gives way to its picture, dot by dot (the dither of
// distanceFade.ts). Those metres lie in the widest gap between one tree's distance and the next one's, among
// the last third of the nearest, so with the camera still no tree is half and half: from the air, where all
// are about as far away, most of them were. As the gap moves to other trees the metres follow in a moment, so
// no tree pops; they are never past the first tree that is not among the nearest, which has no model.
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { BAYER } from './distanceFade';

/** Past this from the camera or the aircraft no tree is a model, however few there are, m. */
const REACH = 80;
/** The share of the nearest that are models wherever the widest gap is. */
const SURE = 2 / 3;
/** The hand-over is at most this wide, m, and follows its gap at this pace, s. */
const BAND = 4, FOLLOW = 0.25;
/** The aircraft's share of the models: seen from the ground, it may fly by trees far from the camera. */
const AIRCRAFT = 0.25;
const CELL = 16;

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

  /** The nearest `most` to a point within reach, in `found`: how many. */
  search(x: number, y: number, z: number, most: number, reach: number) {
    const { found, far, cell } = this, column = Math.floor((x - this.x0) / cell), row = Math.floor((z - this.z0) / cell);
    let count = 0;
    for (let ring = 0; (ring - 1) * cell < reach; ring++) {
      // Rings of cells round the point's own: nothing in this one is nearer than the rings inside it are wide.
      if (count > most && far[most] <= (Math.max(ring - 1, 0) * cell) ** 2) break;
      for (let r = row - ring; r <= row + ring; r++) {
        if (r < 0 || r >= this.down) continue;
        const step = r === row - ring || r === row + ring ? 1 : 2 * ring;
        for (let c = column - ring; c <= column + ring; c += step) {
          if (c < 0 || c >= this.across) continue;
          const at = r * this.across + c;
          for (let i = this.starts[at]; i < this.starts[at + 1]; i++) {
            const id = this.order[i], dx = this.places[3 * id] - x, dy = this.places[3 * id + 1] - y, dz = this.places[3 * id + 2] - z;
            const d = dx * dx + dy * dy + dz * dz;
            if (d >= reach * reach || count > most && d >= far[most]) continue;
            let k = count > most ? most : count++;
            for (; k > 0 && far[k - 1] > d; k--) { far[k] = far[k - 1]; found[k] = found[k - 1]; }
            far[k] = d;
            found[k] = id;
          }
        }
      }
    }
    this.radius = count > most ? Math.sqrt(far[most]) : reach;
    return Math.min(count, most);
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
   * how far out each one's hand-over to the pictures starts.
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
uniform vec2 nearestStarts;
#endif`;
    return {
      ubo: [{ name: 'nearestEye', size: 4, type: 'vec4' }, { name: 'nearestAircraft', size: 4, type: 'vec4' }, { name: 'nearestStarts', size: 2, type: 'vec2' }],
      vertex: declarations,
      fragment: declarations,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    const s = this.spheres, o = this._material.getScene().floatingOriginOffset; // as the shader's positions
    ubo.updateFloat4('nearestEye', s[0] - o.x, s[1] - o.y, s[2] - o.z, s[3]);
    ubo.updateFloat4('nearestAircraft', s[4] - o.x, s[5] - o.y, s[6] - o.z, s[7]);
    ubo.updateFloat2('nearestStarts', s[8], s[9]);
  }
  override getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType !== 'fragment') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
#ifdef NEAREST_FADE
varying float vNearest;
float nearestIn(vec4 sphere, float start, vec3 foot) {
  return sphere.w > 0.0 ? clamp((sphere.w - distance(foot, sphere.xyz)) / (sphere.w - start), 0.0, 1.0) : 0.0;
}
#endif`,
        // The same all over a tree. All of its corners at one point: nothing is drawn.
        CUSTOM_VERTEX_MAIN_END: `
#ifdef NEAREST_FADE
  vNearest = max(nearestIn(nearestEye, nearestStarts.x, finalWorld[3].xyz), nearestIn(nearestAircraft, nearestStarts.y, finalWorld[3].xyz));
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
  /** Where the next tree stands, before build. */
  add(matrix: Matrix): void;
  build(): void;
  /** Every frame: the models to where the camera and the aircraft are now. */
  update(eye: Vector3, aircraft: Vector3): void;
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
export function nearestTrees(models: Mesh[][], count: number, pictures: Material, all: number, treeAt: (i: number) => DrawnTree): NearestTrees {
  const spheres = new Float32Array(10), forAircraft = Math.round(count * AIRCRAFT), forEye = count - forAircraft;
  const materials = [...new Set(models.flat().map((m) => m.material!))];
  for (const m of materials) new NearestFade(m, spheres, true);
  new NearestFade(pictures, spheres, false);
  const feet = new Float32Array(3 * all);
  let places: NearestPlaces | undefined, added = 0, look = 0, shown = true, drawn = 0, changed = false;
  /** The trees drawn now, by number. */
  let trees = new Map<number, DrawnTree>(), old = new Map<number, DrawnTree>();
  const now = new Int32Array(count), before = new Int32Array(count);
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
  function gather(p: Vector3, most: number, sphere: number, follow: number) {
    const n = most ? places!.search(p.x, p.y, p.z, most, REACH) : 0, old = drawn;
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
  function upload() {
    for (const kind of copies) kind.count = 0;
    [old, trees] = [trees, old];
    trees.clear();
    // Copies stand about the nearest tree: their places in the whole map would shake in a float.
    const first = drawn ? 3 * now[0] : 0, x = feet[first], y = feet[first + 1], z = feet[first + 2];
    for (let i = 0; i < drawn; i++) { // near to far, so the near ones hide what is behind them
      const id = now[i], tree = old.get(id) ?? treeAt(id), kind = copies[tree.kind], at = 16 * kind.count;
      trees.set(id, tree);
      tree.matrix.copyToArray(kind.matrix, at);
      kind.matrix[at + 12] = feet[3 * id] - x;
      kind.matrix[at + 13] = feet[3 * id + 1] - y;
      kind.matrix[at + 14] = feet[3 * id + 2] - z;
      kind.tint.set(tree.looks[look], 4 * kind.count++);
    }
    for (const kind of copies) {
      for (const mesh of kind.meshes) {
        mesh.isVisible = kind.count > 0;
        if (!kind.count) continue;
        mesh.position.set(x, y, z);
        mesh.thinInstanceCount = kind.count;
        mesh.thinInstanceBufferUpdated('matrix');
        mesh.thinInstanceBufferUpdated('tint');
      }
    }
  }
  return {
    materials,
    add({ m }) {
      for (let k = 12; k < 15; k++) feet[added++] = m[k];
    },
    build() { places = new NearestPlaces(feet, count); },
    update(eye, aircraft) {
      if (!places) return;
      const were = drawn;
      drawn = 0;
      if (shown) {
        const follow = 1 - Math.exp(-pictures.getScene().getEngine().getDeltaTime() / 1000 / FOLLOW);
        gather(eye, forEye, 0, follow);
        gather(aircraft, forAircraft, 4, follow);
      } else spheres[3] = spheres[7] = 0;
      changed ||= drawn !== were;
      for (let i = 0; i < drawn && !changed; i++) changed = now[i] !== before[i];
      if (!changed) return;
      changed = false;
      before.set(now);
      upload();
    },
    show(next) { look = next; changed = true; },
    showAll(show) { shown = show; },
    dispose() { for (const mesh of models.flat()) mesh.dispose(false, false); },
  };
}
