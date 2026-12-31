// Scenery that fades out with distance instead of popping: past `from` metres from the
// camera a growing share of its pixels is dropped in a fixed screen pattern (dither), until
// none is left at `to`. Cut-out, not transparent, so nothing needs sorting. The meshes are
// still drawn as far as their tiles show (field.ts): set those past `to`.
// A level of detail can also fade in, between inFrom and inTo: with the same range as the
// fade-out of the level before it, the two dithers are each other's complement, so every
// pixel shows one or the other.
// To try (?tree_dissolve=8, m): a tree dissolves as a whole within those metres, at a distance of its own in the band.
// All over the whole band, every tree in it (45 m on Medium, 60 on High) is half dots, also with the camera still.
// With trees as thin instances, a tile holds trees near and far, so most are wholly out of one
// level's range. Those are dropped in the vertex shader: left to the pixels, the trees beside the
// camera were drawn as large as the screen in the far levels too, only to discard every pixel
// (a third of the frame in the woods on a slow GPU).
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import { defineSoft, softEdges } from './softEdges';

/**
 * An 8 x 8 Bayer dither (bayer, in a fragment shader): 64 thresholds spread evenly over 0..1, built from the 2 x 2 one,
 * so a fade steps in finer grains than 4 x 4's 16 (seen as dots on Low, no antialiasing).
 */
export const BAYER = `vec2 cell = mod(floor(gl_FragCoord.xy), 8.0);
vec2 b0 = mod(cell, 2.0), b1 = mod(floor(cell / 2.0), 2.0), b2 = floor(cell / 4.0);
float bayer = (16.0 * (2.0 * mod(b0.x + b0.y, 2.0) + b0.y) + 4.0 * (2.0 * mod(b1.x + b1.y, 2.0) + b1.y)
+ 2.0 * mod(b2.x + b2.y, 2.0) + b2.y) / 64.0 + 1.0 / 128.0;`;

class DistanceFade extends MaterialPluginBase {
  private readonly range: [number, number, number, number];
  private readonly soft: boolean;
  private readonly dissolve?: number;

  constructor(material: Material, range: [number, number, number, number], soft: boolean, dissolve?: number) {
    super(material, 'DistanceFade', 210, { DISTANCE_FADE: false, FADE_BY_TREE: false, FADE_SOFT: false });
    this.range = range;
    this.soft = soft;
    this.dissolve = dissolve;
    this._enable(true);
  }

  override getClassName() { return 'DistanceFade'; }
  override prepareDefines(defines: Record<string, unknown>, scene: Scene) {
    defines.DISTANCE_FADE = true;
    defines.FADE_BY_TREE = this.dissolve !== undefined;
    if (this.soft) defineSoft(defines, 'FADE_SOFT', softEdges(scene, true)); // the last level: far
  }
  override getUniforms() {
    return {
      ubo: [{ name: 'fadeRange', size: 4, type: 'vec4' }],
      vertex: `#ifdef DISTANCE_FADE
uniform vec4 fadeRange;
#endif`,
    };
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat4('fadeRange', ...this.range);
  }
  override getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType !== 'fragment') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
#ifdef DISTANCE_FADE
varying vec2 vFade; // how far in, how far out
#endif
#ifdef FADE_BY_TREE
float fadeOver(float seen, float from, float to, float own) {
  float over = min(${(this.dissolve ?? 1).toFixed(1)}, to - from);
  return (seen - from - own * (to - from - over)) / over;
}
#endif`,
        // A tree is 1 m tall in its own axes, and no part of its pictures is farther from its
        // foot than 1.6 times its height. Every corner at one point: nothing is drawn. Asked before
        // anything else is worked out: in the woods on Low a quarter to a half of the trees sent are out of their level's range.
        CUSTOM_VERTEX_MAIN_BEGIN: `
#if defined(DISTANCE_FADE) && defined(INSTANCES) && defined(THIN_INSTANCES)
  float fadeSeen = distance((world * vec4(world3.xyz, 1.0)).xyz, vEyePosition.xyz), fadeSize = 1.6 * length(world1.xyz);
  if (fadeSeen - fadeSize > fadeRange.w || fadeSeen + fadeSize < fadeRange.x) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
#endif`,
        // Each corner's: the distance is as good as straight between a tree's corners, and a root less for each pixel.
        CUSTOM_VERTEX_MAIN_END: `
#ifdef DISTANCE_FADE
  {
#ifdef FADE_BY_TREE
    float seen = distance(finalWorld[3].xyz, vEyePosition.xyz);
    // Its own number comes of its height and turn: the same in every level, wherever the floating origin is.
    float own = fract(17.31 * length(finalWorld[1].xyz) + 23.17 * finalWorld[0].x + 29.53 * finalWorld[0].z);
    vFade = vec2(fadeOver(seen, fadeRange.x, fadeRange.y, own), fadeOver(seen, fadeRange.z, fadeRange.w, own));
    if (vFade.x <= 0.0 || vFade.y >= 1.125) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); // soft, an eighth past its end (fadeSoft)
#else
    vFade = (distance(vPositionW, vEyePosition.xyz) - fadeRange.xz) / (fadeRange.yw - fadeRange.xz);
#endif
  }
#endif`,
      };
    }
    return {
      // Positions and the eye are both relative to the floating origin: their distance is true.
      CUSTOM_FRAGMENT_DEFINITIONS: `
#ifdef FADE_SOFT
float fadeSoft = 1.0;
#endif
#ifdef DISTANCE_FADE
varying vec2 vFade;
#endif`,
      CUSTOM_FRAGMENT_MAIN_BEGIN: `
#ifdef DISTANCE_FADE
  {
    float shown = vFade.x, gone = vFade.y;
    if (shown < 1.0 || gone > 0.0) {
      ${BAYER}
#ifdef FADE_SOFT
      fadeSoft = clamp(1.0 - gone + (bayer - 0.5) * 0.25, 0.0, 1.0); // a little of the dots, between the few steps of coverage
      if (shown < bayer || fadeSoft <= 0.0) discard;
#else
      if (shown < bayer || gone >= bayer) discard;
#endif
    }
  }
#endif`,
    };
  }
}

/** Between which distances from the camera a material that fades draws anything, m. */
export interface Drawn { near: number; far: number }
const drawn = new WeakMap<Material, Drawn>();
/** Nothing of a material that does not fade is out of range. */
const EVERYWHERE: Drawn = { near: -Infinity, far: Infinity };
/** For whoever draws many pieces with it (treeBatch.ts): those wholly out of it need not be. */
export const drawnBetween = (material: Material | null): Drawn => material && drawn.get(material) || EVERYWHERE;

/**
 * Fades the material out between from and to metres from the camera, and in between inFrom
 * and inTo (by default it is there from the start). For trees (vegetation.ts): instances of a
 * mesh 1 m tall standing at its origin. soft: where edges are (softEdges.ts), it fades out by
 * coverage: only for the last level, and a shader that writes fadeSoft in its alpha.
 * dissolve: each tree by itself, over this many m; without it, all over the whole range.
 */
export function fadeWithDistance(material: Material, from: number, to: number, inFrom = -2, inTo = -1, soft = false, dissolve?: number) {
  new DistanceFade(material, [inFrom, inTo, from, to], soft, dissolve);
  // Soft, the dots carry it an eighth of the fade past its end (fadeSoft).
  drawn.set(material, { near: inFrom, far: soft ? to + (to - from) / 8 : to });
}
