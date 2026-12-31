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
// The material is bound once for all the kinds that share it (ModelHost), as treeBatch.ts has it for the pictures: a kind then
// costs its buffers and its draw, not all of Babylon's work for a mesh, so a set may have many kinds.
// Only where it can be told from its picture, if asked (detail): a tree whose picture has a pixel or more for each of the screen's stays one,
// however near the others are (sharp). Its size, how far it is, the screen's height, the zoom and the picture's own pixels say so, the same for
// every set; with none near enough nothing is chosen, sent or drawn.
// Of the models chosen, only those in the camera's view are sent to be drawn (IN_VIEW): behind it a tree is neither model nor picture.
// A camera whose picture is small sees every tree as a picture (picturesOnly).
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
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import type { Effect } from '@babylonjs/core/Materials/effect';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { setBatched } from './batch';
import { BAYER } from './distanceFade';
import type { Hidden } from './cockpitCover';
import { drawCopies, standFor } from './treeBatch';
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
/** A model is drawn when a ball round it, this much wider than the tree, m, is in the view: wind, and between the eyes. The view is taken this much wider, rad. */
const IN_VIEW = 1, SPARE = 0.02;
/** One sent stays until it is this far out of view, per metre of its distance: a camera that turns to and fro does not have them sent each frame. */
const STAY = 0.03;
const CELL = 16;
/** With a shape, the models give way to their pictures over the last of their reach, m: there the shape does not end by itself. */
const EDGE = 20;
/** Near where a tree's picture is as good, its model gives way over this share of that distance, and BAND at most; one drawn stays chosen until it is this much past it. */
const GIVES_WAY = 0.1, KEPT = 1.05;
/** Of the models there may be, so many are left out of the hand-over: a tree that joins from anywhere pushes out none that shows. */
const LEFT_OVER = 2;

/** What a camera sees: which way is ahead of it and up (3 numbers each, length 1), then the cosine and sine of the angle from its middle to its sides, and to its top and bottom. */
export type Sight = Float32Array;
export const newSight = (): Sight => Float32Array.of(0, 0, 1, 0, 1, 0, 0, 1, 0, 1);

const AHEAD = Vector3.Forward(), way = new Vector3();
/** Half the height of a camera's picture, 1 m away, m. */
function halfHigh(camera: Camera) {
  const half = Math.tan(camera.fov / 2);
  return camera.fovMode === Camera.FOVMODE_HORIZONTAL_FIXED ? half / camera.getEngine().getAspectRatio(camera) : half;
}
/** How many pixels a camera draws 1 m with, 1 m away in the middle of its picture: half as many at 2 m. In VR, an eye. */
export function pixelsOf(camera: Camera) {
  const eye = camera.rigCameras[0], engine = camera.getEngine();
  if (!eye) return engine.getRenderHeight() * camera.viewport.height / 2 / halfHigh(camera);
  return (eye.outputRenderTarget ?? engine).getRenderHeight() * eye.viewport.height / 2 * Math.abs(eye.getProjectionMatrix().m[5]);
}

/**
 * What a camera sees, the shape of its picture, and wider by as much on every side, rad. In VR, what either eye does.
 * also: filled with the same, wider by as much as by. The camera is asked only once where it stands: it looks through all it is made of each time.
 */
export function sightOf(camera: Camera, sight: Sight, wider = WIDER, also?: Sight, by = 0) {
  const { m: world } = camera.getWorldMatrix();
  way.fromArray(world, 8).normalize().toArray(sight, 0);
  way.fromArray(world, 4).normalize().toArray(sight, 3);
  const up = halfHigh(camera);
  let across = Math.atan(up * camera.getEngine().getAspectRatio(camera)), high = Math.atan(up);
  if (camera.rigCameras.length) across = high = HEADSET;
  for (const eye of camera.rigCameras) {
    // Each eye sees farther to its own side, and in some headsets looks that way too.
    const { m } = eye.getProjectionMatrix();
    eye.getDirectionToRef(AHEAD, way);
    const apart = Math.acos(Math.min((way.x * sight[0] + way.y * sight[1] + way.z * sight[2]) / way.length(), 1));
    across = Math.max(across, apart + Math.atan((1 + Math.abs(m[8])) / Math.abs(m[0])));
    high = Math.max(high, apart + Math.atan((1 + Math.abs(m[9])) / Math.abs(m[5])));
  }
  if (also) {
    also.set(sight);
    widen(also, across + by, high + by);
  }
  return widen(sight, across + wider, high + wider);
}
function widen(sight: Sight, across: number, high: number) {
  across = Math.min(across, WIDEST);
  high = Math.min(high, WIDEST);
  sight[6] = Math.cos(across);
  sight[7] = Math.sin(across);
  sight[8] = Math.cos(high);
  sight[9] = Math.sin(high);
  return sight;
}

const NONE = newSight();

/** Cameras to which every tree is a picture: the radio's (radioScreen.ts). */
const withoutModels = new WeakSet<Camera>();
/** This camera draws no models, whose meshes it must leave out itself (NearestTrees.meshes), but the pictures in their place. */
export const picturesOnly = (camera: Camera) => { withoutModels.add(camera); };

/** Places by the square cell of ground they are in: each cell's one after another in order, from its start. */
interface Squares { x0: number; z0: number; cell: number; across: number; down: number; starts: Int32Array; order: Int32Array }
/** So many places, or a few times as many cells, are gone through at a time: a map has 200,000 trees. */
const STEP = 4096;

/** Sorts places (x, y, z of each) into squares, a little at each step. */
export function* squaresOf(places: Float32Array): Generator<undefined, Squares> {
  const count = places.length / 3;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < count; i++) {
    x0 = Math.min(x0, places[3 * i]); x1 = Math.max(x1, places[3 * i]);
    z0 = Math.min(z0, places[3 * i + 2]); z1 = Math.max(z1, places[3 * i + 2]);
    if (i % STEP === STEP - 1) yield;
  }
  if (!count) x0 = z0 = 0;
  const cell = Math.max(CELL, count ? Math.max(x1 - x0, z1 - z0) / 512 : 0);
  const across = count ? Math.floor((x1 - x0) / cell) + 1 : 0, down = count ? Math.floor((z1 - z0) / cell) + 1 : 0;
  const starts = new Int32Array(across * down + 1), order = new Int32Array(count);
  const cellOf = (i: number) => Math.floor((places[3 * i + 2] - z0) / cell) * across + Math.floor((places[3 * i] - x0) / cell);
  for (let i = 0; i < count; i++) {
    starts[cellOf(i) + 1]++;
    if (i % STEP === STEP - 1) yield;
  }
  for (let c = 0; c < across * down; c++) {
    starts[c + 1] += starts[c];
    if (c % (8 * STEP) === 8 * STEP - 1) yield;
  }
  const next = starts.slice();
  for (let i = 0; i < count; i++) {
    order[next[cellOf(i)]++] = i;
    if (i % STEP === STEP - 1) yield;
  }
  return { x0, z0, cell, across, down, starts, order };
}

/** All the steps of such work, without a pause. */
function atOnce<T>(steps: Generator<undefined, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** The one asked about (NearestPlaces.search, hidden; cockpitCover.ts, Hidden): one list for all, written anew for each. */
const asked = new Float64Array(5);

/** Finds the few places nearest a point, with no memory of its own made at each search. */
export class NearestPlaces {
  /** The last search's: their numbers, near to far, and how far the first one left out is (at most the reach). */
  readonly found: Int32Array;
  radius = 0;
  /** Where the last gap() starts and ends, m. */
  start = 0;
  end = 0;
  private most = 0;
  private readonly places: Float32Array;
  private readonly far: Float64Array;
  private readonly starts: Int32Array;
  private readonly order: Int32Array;
  private readonly x0: number;
  private readonly z0: number;
  private readonly cell: number;
  private readonly across: number;
  private readonly down: number;

  /** places: x, y, z of each; most: that any search asks for; squares: the places' own, from squaresOf. */
  constructor(places: Float32Array, most: number, squares = atOnce(squaresOf(places))) {
    this.places = places;
    this.found = new Int32Array(most + 1);
    this.far = new Float64Array(most + 1);
    ({ x0: this.x0, z0: this.z0, cell: this.cell, across: this.across, down: this.down, starts: this.starts, order: this.order } = squares);
  }

  /**
   * The nearest `most` to a point within reach, in `found`: how many. sight: those out of it count as farther; curve: how far each
   * counts as, in place of its distance (both as nearestFar in the shader). hidden: whether one is left out, by its
   * number and how far it is from the point (off: x, y, z).
   * guess: how far the nearest are thought to reach, m, such as a little past the last search's radius. It only saves time: only the
   * ground within it is looked at, and more if too few are there, so the answer is the same whatever it is. Infinity: all within reach at once.
   */
  search(x: number, y: number, z: number, most: number, reach: number, sight?: Sight, curve?: Curve, hidden?: (id: number, off: Float64Array) => boolean, guess = 2 * this.cell) {
    let count = this.within(guess, x, y, z, most, reach, sight, curve, hidden);
    while (count <= most && guess < (curve ? Infinity : reach)) {
      guess = guess < reach ? 2 * guess : Infinity;
      count = this.within(guess, x, y, z, most, reach, sight, curve, hidden);
    }
    // Near to far: the farthest of those left goes to the end, again and again.
    const { found, far } = this;
    for (let end = count - 1; end > 0; end--) {
      const d = far[end], id = found[end];
      far[end] = far[0];
      found[end] = found[0];
      this.sink(d, id, end);
    }
    this.most = most;
    this.radius = count > most ? Math.sqrt(this.far[most]) : !curve ? reach : count ? Math.sqrt(this.far[count - 1]) + BAND : 0;
    return Math.min(count, most);
  }

  /** The nearest `most` + 1 of those that count as nearer than `bound`: how many. */
  private within(bound: number, x: number, y: number, z: number, most: number, reach: number, sight?: Sight, curve?: Curve, hidden?: (id: number, off: Float64Array) => boolean) {
    const { found, far, cell, across, starts, order, places } = this;
    // Its numbers by name, the way to its side among them: asked for each tree near. By their places, here and below: taken apart as a list, they are new objects in memory each time.
    const v = sight ?? NONE, ax = v[0], ay = v[1], az = v[2], ux = v[3], uy = v[4], uz = v[5], cosAcross = v[6], sinAcross = v[7], cosHigh = v[8], sinHigh = v[9];
    const sx = uy * az - uz * ay, sy = uz * ax - ux * az, sz = ux * ay - uy * ax;
    const span = curve ? reach : Math.min(reach, bound), half = cell / 2;
    // In a row of cells a place counts as at most this much nearer than the row's middle does beside it (curveFar's slope).
    const b = curve ? bound + 0.01 + half * (1 + Math.sqrt(curve[3]) / 2) : Infinity;
    const top = Math.max(Math.floor((z - span - this.z0) / cell), 0), foot = Math.min(Math.floor((z + span - this.z0) / cell), this.down - 1);
    let count = 0, limit = bound * bound;
    for (let r = top; r <= foot; r++) {
      const mz = this.z0 + r * cell + half - z, beside = Math.max(Math.abs(mz) - half, 0);
      if (beside > span) continue;
      // The stretch of the row within the span, and within the shape's copy that ends at the bound: where a quadratic of x is below 0.
      let hi = Math.sqrt(span * span - beside * beside), lo = -hi;
      if (curve && b < Infinity) {
        const cx = curve[0], cz = curve[1], from = curve[2], bend = curve[3];
        const A = bend * cz * cz, B = cx * (4 * b - 2 * bend * cz * mz), C = bend * cx * cx * mz * mz + 4 * b * (mz * cz - from - b), root = B * B - 4 * A * C;
        if (root < 0) continue;
        const q = -(B + (B < 0 ? -1 : 1) * Math.sqrt(root)) / 2;
        if (q) {
          lo = Math.max(lo, Math.min(q / A, C / q));
          hi = Math.min(hi, Math.max(q / A, C / q));
        }
      }
      const first = Math.max(Math.floor((x + lo - this.x0) / cell), 0), last = Math.min(Math.floor((x + hi - this.x0) / cell), across - 1);
      if (first > last) continue;
      for (let i = starts[r * across + first], end = starts[r * across + last + 1]; i < end; i++) {
        const id = order[i], dx = places[3 * id] - x, dy = places[3 * id + 1] - y, dz = places[3 * id + 2] - z;
        let d = dx * dx + dy * dy + dz * dz;
        if (d >= reach * reach) continue;
        if (curve) d = curveFar(curve, dx, dz) ** 2;
        if (d >= limit) continue;
        if (sight) {
          const middle = dy + BALL, along = dx * ax + middle * ay + dz * az;
          const side = Math.abs(dx * sx + middle * sy + dz * sz) * cosAcross - along * sinAcross;
          const high = Math.abs(dx * ux + middle * uy + dz * uz) * cosHigh - along * sinHigh;
          const out = Math.max(side, high) - BALL;
          if (out > 0) d = (Math.sqrt(d) + OUTSIDE * out) ** 2;
        }
        if (d >= limit || !curve && d >= reach * reach) continue;
        if (hidden) {
          asked[0] = dx; asked[1] = dy; asked[2] = dz;
          if (hidden(id, asked)) continue;
        }
        if (count > most) this.sink(d, id, count);
        else {
          // Up from the end, past those less far.
          let k = count++;
          for (; k > 0 && far[(k - 1) >> 1] < d; k = (k - 1) >> 1) { far[k] = far[(k - 1) >> 1]; found[k] = found[(k - 1) >> 1]; }
          far[k] = d;
          found[k] = id;
        }
        if (count > most) limit = far[0];
      }
    }
    return count;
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

  /** Of the last search's n places: the widest gap from one's distance to the next one's, past the first `sure` of them; past all, with room for more. */
  gap(n: number, sure: number) {
    const most = this.most - LEFT_OVER, last = n <= most ? n : Math.max(sure, most);
    this.start = this.end = 0;
    for (let i = Math.max(n <= most ? n : sure, 1) - 1; i < last; i++) {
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
   * with it the models' reach; at SHARP, how far off a tree 1 m tall has a picture as good, m (below 0: that does not count).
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
    const s = this.spheres, { floatingOriginOffset: o, activeCamera } = this._material.getScene(); // o: as the shader's positions
    ubo.updateFloat4('nearestStarts', s[8], s[9], s[24], s[SHARP]);
    if (!s[3] && !s[7] || activeCamera && withoutModels.has(activeCamera)) {
      // No models: the shader reads no more, and what does not change is not sent to the graphics card.
      ubo.updateFloat4('nearestEye', 0, 0, 0, 0);
      ubo.updateFloat4('nearestAircraft', 0, 0, 0, 0);
      return;
    }
    ubo.updateFloat4('nearestEye', s[0] - o.x, s[1] - o.y, s[2] - o.z, s[3]);
    ubo.updateFloat4('nearestAircraft', s[4] - o.x, s[5] - o.y, s[6] - o.z, s[7]);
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
        // The same all over a tree. All of its corners at one point: nothing is drawn. sharp: as `sharp` in nearestTrees.
        CUSTOM_VERTEX_MAIN_END: `
#ifdef NEAREST_FADE
  vNearest = 0.0;
  if (max(nearestEye.w, nearestAircraft.w) > 0.0) {
    vec3 fromEye = finalWorld[3].xyz - nearestEye.xyz;
    float sharp = 1.0;
    if (nearestStarts.w >= 0.0) {
      float size = sqrt(max(max(dot(finalWorld[0].xyz, finalWorld[0].xyz), dot(finalWorld[1].xyz, finalWorld[1].xyz)), dot(finalWorld[2].xyz, finalWorld[2].xyz)));
      float far = nearestStarts.w * size;
      sharp = clamp((far - length(fromEye + vec3(0.0, 0.5 * size, 0.0))) / min(${BAND.toFixed(1)}, ${GIVES_WAY} * far), 0.0, 1.0);
    }
    if (sharp > 0.0) {
      float within = nearestCurve.w >= 0.0 ? clamp((nearestStarts.z - length(fromEye)) / ${EDGE.toFixed(1)}, 0.0, 1.0) : 1.0;
      vNearest = sharp * max(within * nearestIn(nearestEye, nearestStarts.x, nearestFar(fromEye)),
        nearestIn(nearestAircraft, nearestStarts.y, distance(finalWorld[3].xyz, nearestAircraft.xyz)));
    }
  }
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

/** One among the nearest. round: the last choice it was in; sent: whether it is among those drawn; far: what is measured of it each
 * frame (AWAY, OUT, PAST), in an array because a fraction written to an object is a new one in memory each time. */
interface NearTree extends DrawnTree { id: number; round: number; sent: boolean; far: Float64Array }
/** How far a near tree is from the camera, squared, m2; how far out of the view, m (below 0: in it); the same, less by its STAY. */
const AWAY = 0, OUT = 1, PAST = 2;
/** Where, past the rest of what the shader is given, how far off the picture of a tree 1 m tall is as good stands; below 0: no matter. */
const SHARP = 38;

/** Draws the models that share a material and what their corners have: one mesh to Babylon, whatever kinds there are. */
class ModelHost extends Mesh {
  /** Those with trees to draw, the kind with the nearest tree first. */
  readonly parts: Mesh[] = [];

  constructor(like: Mesh) {
    super(`${like.material!.name} models`, like.getScene());
    standFor(this, like);
    this.doNotSyncBoundingInfo = true;
    this.alwaysSelectAsActiveMesh = true; // round the camera: all but always in view
    this.isVisible = false;
  }

  override getClassName() { return 'ModelHost'; }

  /** @internal Babylon's: with the material bound. */
  override _renderWithThinInstances(_: SubMesh, fillMode: number, effect: Effect, engine: ThinEngine) {
    let corners = 0;
    for (const part of this.parts) {
      effect.setMatrix('world', part.getWorldMatrix());
      corners += drawCopies(part, effect, engine, fillMode);
    }
    this.getScene()._activeIndices.addCount(corners, false);
    engine.unbindInstanceAttributes();
  }
}

export interface NearestTrees {
  /** What the models are drawn by. */
  meshes: ReadonlySet<AbstractMesh>;
  /** Their materials, which dispose leaves. */
  materials: Material[];
  /** Where the next tree stands and of which kind it is, before build. */
  add(matrix: Matrix, kind: number): void;
  /** Once all are added, in small steps: until it is done, none is a model. */
  build(): Generator<undefined, void>;
  /** Every frame: the models to where the camera and the aircraft are now. curve: the shape they fill, or the nearest in view; hidden: trees to leave out. */
  update(eye: Vector3, aircraft: Vector3, camera: Camera, curve?: Curve, hidden?: Hidden): void;
  /** Shows look i of the tints. */
  show(look: number): void;
  showAll(shown: boolean): void;
  dispose(): void;
}

/**
 * models: per kind, the meshes that make a tree 1 m tall at the origin; count: how many trees are drawn
 * with them; pictures: the material that draws those trees farther away; detail: how many pixels its picture has
 * for each metre of a tree 1 m tall, 0 until it is there (then no tree is a model), or left out: any tree may be one; all: how many trees there are, and
 * treeAt: one of them, by its place in the order they are added. Only where each stands is kept, and the rest
 * asked for again as it comes near: kept, it was 23 MB in a map of 195,000 trees.
 */
export function nearestTrees(models: Mesh[][], count: number, pictures: Material, detail: (() => number) | undefined, all: number, treeAt: (i: number) => DrawnTree, reach: number, wider = WIDER): NearestTrees {
  // Past what the shader is given: the Sight that culls the models, and where it is from.
  const spheres = new Float32Array(SHARP + 1), sight: Sight = spheres.subarray(10, 20), view: Sight = spheres.subarray(25, 35);
  spheres[24] = reach;
  spheres[SHARP] = detail ? 0 : -1;
  const materials = [...new Set(models.flat().map((m) => m.material!))];
  for (const m of materials) new NearestFade(m, spheres, true);
  // Wood is solid, and what is solid is drawn first; among what is cut out it can come after the leaves that hide most of it (send).
  const wood = new Set(materials.filter((m) => m.transparencyMode === Material.MATERIAL_OPAQUE));
  for (const m of wood) m.needAlphaTestingForMesh = () => true;
  new NearestFade(pictures, spheres, false);
  const feet = new Float32Array(3 * all);
  /** The room each whole tree takes: half its height, and how wide it is from the trunk, m; and how many times the model's size it is. sizes: of each kind's model. */
  const rooms = new Float32Array(3 * all), sizes = models.map((meshes) => {
    let high = 0, wide = 0;
    for (const mesh of meshes) {
      const at = mesh.getVerticesData('position') ?? [];
      for (let i = 0; i < at.length; i += 3) { high = Math.max(high, at[i + 1]); wide = Math.max(wide, Math.hypot(at[i], at[i + 2])); }
    }
    return { half: high / 2, wide };
  });
  let places: NearestPlaces | undefined, added = 0, biggest = 0, look = 0, shown = true, shaped = false, round = 0;
  /** The trees drawn, by number, each kept while it is among the nearest. */
  const drawn = new Map<number, NearTree>();
  /** What the last choice was made from (the spheres' own numbers), and whether another is due whatever they are. */
  const asked = new Float32Array(spheres.length);
  let stale = true;
  /** About the camera and about the aircraft: where the widest gap starts and ends and how far out the models reach (0: none), m; how far to look at the next choice (0: not known). */
  const gaps = [new Float32Array(4), new Float32Array(4)];
  const hosts = new Map<string, ModelHost>(), hostOf = new Map<Mesh, ModelHost>();
  for (const mesh of models.flat()) {
    const key = `${mesh.material!.uniqueId}/${mesh.getVerticesDataKinds().sort().join()}`;
    let host = hosts.get(key);
    if (!host) hosts.set(key, host = new ModelHost(mesh));
    hostOf.set(mesh, host);
  }
  // Per kind, its trees, near to far when last sent, and their matrices and tints: once on the graphics card, for all of its meshes.
  const copies = models.map((meshes) => {
    const matrix = new Float32Array(16 * count), tint = new Float32Array(4 * count), [first, ...others] = meshes;
    for (const mesh of meshes) {
      mesh.doNotSyncBoundingInfo = true;
      mesh.thinInstanceSetBuffer('matrix', matrix, 16, false);
      mesh.isPickable = false;
      mesh.isVisible = false;
      setBatched(mesh);
    }
    first?.thinInstanceSetBuffer('tint', tint, 4, false);
    for (const mesh of others) for (const name of ['world0', 'world1', 'world2', 'world3', 'tint']) mesh.setVerticesBuffer(first.getVertexBuffer(name)!);
    return { meshes, matrix, tint, trees: [] as NearTree[], sent: [] as NearTree[], changed: false };
  });
  /** The kinds with trees to draw, the one with the nearest first. */
  const order: typeof copies = [];
  /** From the camera to the point searched about, and what the aircraft hides. */
  let fromX = 0, fromY = 0, fromZ = 0, cover: Hidden | undefined;
  /** Whether a tree has no use for a model: its picture is as good so far from the camera, or it can't be seen. */
  function leftOut(id: number, off: Float64Array) {
    const at = 3 * id, dx = off[0], dy = off[1], dz = off[2];
    if (detail) {
      const size = rooms[at + 2], far = spheres[SHARP] * size, x = dx + fromX, y = dy + fromY + size / 2, z = dz + fromZ, away = x * x + y * y + z * z;
      if (away > far * far && (away > (KEPT * far) ** 2 || !drawn.has(id))) return true;
    }
    if (!cover) return false;
    off[1] = dy + rooms[at];
    off[3] = rooms[at];
    off[4] = rooms[at + 1];
    return cover(off);
  }
  /** The nearest to a point join the drawn; those already there stay as they are. How many. */
  function gather(p: Vector3, eye: Vector3, most: number, within: number, which: number, sight?: Sight, curve?: Curve, hidden?: Hidden) {
    const gap = gaps[which];
    fromX = p.x - eye.x; fromY = p.y - eye.y; fromZ = p.z - eye.z;
    cover = hidden;
    const n = most && within ? places!.search(p.x, p.y, p.z, most, within, sight, curve, detail || hidden ? leftOut : undefined, gap[3] || undefined) : 0;
    gap[2] = 0;
    gap[3] = detail ? Infinity : 0; // few near enough: all of them, at one look
    if (!n) return 0;
    places!.gap(n, Math.ceil(SURE * n));
    gap[0] = places!.start;
    gap[1] = places!.end;
    gap[2] = places!.radius;
    if (n === most || !detail) gap[3] = 1.05 * gap[2] + 2; // a frame's flight farther
    for (let i = 0; i < n; i++) {
      const id = places!.found[i], known = drawn.get(id);
      if (known) { known.round = round; continue; }
      const tree = { ...treeAt(id), id, round, sent: false, far: new Float64Array(3) }, kind = copies[tree.kind];
      drawn.set(id, tree);
      kind.trees.push(tree);
    }
    return n;
  }
  /** The hand-over about a point goes to its gap. follow: how much of the way. */
  function ease(which: number, follow: number) {
    const [from, to, radius] = gaps[which], end = 4 * which + 3, start = 8 + which;
    if (!radius) { spheres[end] = 0; return; }
    const middle = (from + to) / 2, half = Math.min(to - from, BAND) / 2, part = spheres[end] ? follow : 1;
    spheres[end] = Math.min(spheres[end] + (middle + half - spheres[end]) * part, radius);
    spheres[start] = Math.min(spheres[start] + (middle - half - spheres[start]) * part, spheres[end] - 0.1);
  }
  /** How far each tree is out of the view. */
  function measure() {
    const ax = view[0], ay = view[1], az = view[2], ux = view[3], uy = view[4], uz = view[5], cosAcross = view[6], sinAcross = view[7], cosHigh = view[8], sinHigh = view[9];
    const x = spheres[35], y = spheres[36], z = spheres[37];
    const sx = uy * az - uz * ay, sy = uz * ax - ux * az, sz = ux * ay - uy * ax;
    for (const { trees } of copies) for (const { id, far } of trees) {
      const half = rooms[3 * id], wide = rooms[3 * id + 1], room = Math.sqrt(half * half + wide * wide) + IN_VIEW;
      const dx = feet[3 * id] - x, dy = feet[3 * id + 1] + half - y, dz = feet[3 * id + 2] - z, along = dx * ax + dy * ay + dz * az;
      const side = Math.abs(dx * sx + dy * sy + dz * sz) * cosAcross - along * sinAcross, high = Math.abs(dx * ux + dy * uy + dz * uz) * cosHigh - along * sinHigh;
      far[OUT] = Math.max(side, high) - room;
      far[PAST] = far[OUT] - STAY * Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
  }
  /** The trees no longer chosen go, and each kind with others to draw, or other tints, is sent again. */
  function send(eye: Vector3) {
    if (!drawn.size) return; // nor were there any
    let farthest: NearTree | undefined, sent = false;
    measure();
    for (const kind of copies) {
      const { trees, sent: near, matrix, tint } = kind;
      let left = 0;
      for (const tree of trees) {
        if (tree.round !== round) { drawn.delete(tree.id); kind.changed ||= tree.sent; continue; }
        kind.changed ||= tree.far[OUT] < 0 && !tree.sent;
        const at = 3 * tree.id;
        tree.far[AWAY] = (feet[at] - eye.x) ** 2 + (feet[at + 1] - eye.y) ** 2 + (feet[at + 2] - eye.z) ** 2;
        if (!farthest || tree.far[AWAY] > farthest.far[AWAY]) farthest = tree;
        trees[left++] = tree;
      }
      trees.length = left;
      if (!kind.changed) continue;
      near.length = 0;
      for (const tree of trees) if (tree.sent = tree.far[PAST] < 0) near.push(tree);
      left = near.length;
      // Near to far, whatever shape or place each was chosen by: the near ones hide what is behind them. Another order alone is not worth sending.
      for (let i = 1; i < left; i++) {
        const tree = near[i];
        let k = i;
        for (; k > 0 && near[k - 1].far[AWAY] > tree.far[AWAY]; k--) near[k] = near[k - 1];
        near[k] = tree;
      }
      // Copies stand about the nearest of them: their places in the whole map would shake in a float.
      const first = left ? 3 * near[0].id : 0, x = feet[first], y = feet[first + 1], z = feet[first + 2];
      for (let i = 0; i < left; i++) {
        const { id, matrix: from, looks } = near[i], at = 16 * i;
        from.copyToArray(matrix, at);
        matrix[at + 12] = feet[3 * id] - x;
        matrix[at + 13] = feet[3 * id + 1] - y;
        matrix[at + 14] = feet[3 * id + 2] - z;
        tint.set(looks[look], 4 * i);
      }
      for (const mesh of kind.meshes) {
        mesh.isVisible = left > 0;
        mesh.thinInstanceCount = left;
        mesh.position.set(x, y, z);
        mesh.computeWorldMatrix(true);
      }
      if (left) {
        kind.meshes[0]?.thinInstanceBufferUpdated('matrix');
        kind.meshes[0]?.thinInstancePartialBufferUpdate('tint', tint.subarray(0, 4 * left), 0);
      }
      kind.changed = false;
      sent = true;
    }
    if (!sent) return;
    order.length = 0;
    for (const kind of copies) if (kind.sent.length) order.push(kind);
    order.sort((a, b) => a.sent[0].far[AWAY] - b.sent[0].far[AWAY]);
    for (const host of hosts.values()) host.parts.length = 0;
    // What is cut out is drawn in the order of the hosts' middles (scene.ts): each by its nearest tree.
    // Wood goes by the farthest tree, so after every kind's leaves.
    for (const { meshes, sent: trees } of order) for (const mesh of meshes) {
      const host = hostOf.get(mesh)!;
      if (!host.parts.length) host.getBoundingInfo().boundingSphere.centerWorld.fromArray(feet, 3 * (wood.has(mesh.material!) ? farthest! : trees[0]).id);
      host.parts.push(mesh);
    }
    for (const host of hosts.values()) host.isVisible = host.parts.length > 0;
  }
  return {
    meshes: new Set(hosts.values()),
    materials,
    add({ m }, kind) {
      const { half, wide } = sizes[kind], tree = added;
      rooms[tree] = half * m[5] + wide * Math.hypot(m[1], m[9]); // more where it leans
      rooms[tree + 1] = wide * Math.max(Math.hypot(m[0], m[2]), Math.hypot(m[8], m[10])) + 2 * half * Math.hypot(m[4], m[6]);
      rooms[tree + 2] = Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]));
      biggest = Math.max(biggest, rooms[tree + 2]);
      for (let k = 12; k < 15; k++) feet[added++] = m[k];
    },
    *build() { places = new NearestPlaces(feet, count, yield* squaresOf(feet)); },
    update(eye, aircraft, camera, curve, hidden) {
      if (!places || !shown) return;
      const follow = 1 - Math.exp(-pictures.getScene().getEngine().getDeltaTime() / 1000 / FOLLOW);
      eye.toArray(spheres, 0);
      aircraft.toArray(spheres, 4);
      sightOf(camera, sight, wider, view, SPARE);
      if (curve) spheres.set(curve, 20); else spheres[23] = -1;
      camera.globalPosition.toArray(spheres, 35);
      // Little by little: the picture's resolution may change in steps.
      if (detail) {
        const pixels = detail(), sharp = pixels && pixelsOf(camera) / pixels, was = spheres[SHARP];
        spheres[SHARP] = was && Math.abs(sharp - was) > 0.002 * sharp ? was + (sharp - was) * follow : sharp;
      }
      // Chosen again only when something moved: the rest of the time, only the hand-over goes on.
      let same = !stale && !hidden;
      for (let i = 0; i < asked.length && same; i++) same = asked[i] === spheres[i] || i === 3 || i > 6 && i < 10;
      if (!same) {
        stale = !!hidden; // the cover may be another by the next frame
        asked.set(spheres);
        round++;
        // No tree farther than this can be a model, so an aircraft twice as far has none about it.
        const within = detail ? Math.min(reach, (KEPT * spheres[SHARP] + 0.5) * biggest) : reach, apart = Vector3.Distance(eye, aircraft);
        const forAircraft = within ? Math.round(count * AIRCRAFT * Math.min(apart / APART, 1) * (detail ? Math.max(Math.min(2 - apart / within, 1), 0) : 1)) : 0;
        const some = gather(eye, eye, count - forAircraft, within, 0, sight, curve, hidden);
        gather(aircraft, eye, some || !detail ? forAircraft : 0, within, 1);
        send(eye);
      }
      ease(0, shaped === !!curve ? follow : 1);
      ease(1, follow);
      shaped = !!curve;
    },
    show(next) {
      look = next;
      stale = true;
      for (const kind of copies) kind.changed = true;
    },
    showAll(show) {
      if (show === shown) return;
      shown = show;
      stale = true;
      round++; // none is among the nearest until chosen again
      if (show) return;
      spheres[3] = spheres[7] = 0;
      send(Vector3.ZeroReadOnly);
    },
    dispose() { for (const mesh of [...hosts.values(), ...models.flat()]) mesh.dispose(false, false); },
  };
}
