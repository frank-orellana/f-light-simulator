// Windows, brick and boards on the walls of buildings, worked out in the shader from where on its
// wall each pixel is: no pictures to load and nothing more to draw. Each wall holds whole
// windows and whole floors, whatever its size. Far away a pattern finer than the pixels is its
// average (`bands`), so it neither flickers nor changes the wall's shade.
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { HAZE_FROM_EYE } from './haze';
import { FACADES, type Facade } from '@f-light/core/cityModels'; // the shader's tables are in its order

export type { Facade };

interface Look {
  /** A floor's height and how far apart windows are, m: about, for a wall holds whole ones. */
  floor: number; bay: number;
  /** The wall left at each end, m. */
  margin: number;
  /** A window in its bay and floor: from, to, sill, top; shares of 1. */
  window: readonly [number, number, number, number];
  /** The frame round it, m, and how light: 1 is white, 0 the wall's own colour. */
  frame: number; light: number;
  /** How far apart courses of brick or boards are, m (0: none), and how much darker their joints. */
  course: number; joint: number;
  /** How much of the sky its glass mirrors, seen straight on. */
  mirror: number;
}
const LOOKS: Record<Facade, Look> = {
  plain: { floor: 3, bay: 3, margin: 0, window: [0, 0, 0, 0], frame: 0, light: 0, course: 0, joint: 0, mirror: 0 },
  // A wooden house: sash windows with white frames, on boards.
  boards: { floor: 2.8, bay: 2.9, margin: 0.5, window: [0.34, 0.66, 0.3, 0.8], frame: 0.12, light: 0.85, course: 0.13, joint: 0.12, mirror: 0.08 },
  // Row houses, flats and older offices: tall windows with stone round them.
  brick: { floor: 3.3, bay: 2.5, margin: 0.5, window: [0.27, 0.73, 0.24, 0.8], frame: 0.1, light: 0.45, course: 0.075, joint: 0.1, mirror: 0.1 },
  // Concrete or stone, the windows close together.
  office: { floor: 3.7, bay: 1.9, margin: 0.4, window: [0.12, 0.88, 0.26, 0.82], frame: 0, light: 0, course: 0, joint: 0, mirror: 0.28 },
  // Glass from floor to floor, with thin bars and a darker strip at each floor.
  glass: { floor: 3.9, bay: 1.5, margin: 0, window: [0.04, 0.96, 0.14, 0.985], frame: 0, light: 0, course: 0, joint: 0, mirror: 0.6 },
  // Warehouses, shops and hangars: a row of windows high up, on ribbed sheet.
  hall: { floor: 6, bay: 5, margin: 1, window: [0.1, 0.9, 0.7, 0.86], frame: 0, light: 0, course: 0, joint: 0, mirror: 0.12 },
  // A car park: dark open floors between parapets, a column now and then.
  decks: { floor: 3.2, bay: 9, margin: 0.4, window: [0.03, 0.97, 0.42, 0.93], frame: 0, light: 0, course: 0, joint: 0, mirror: 0 },
  // Rows of windows side by side, a solid strip between floors.
  strips: { floor: 3.9, bay: 1.6, margin: 0.2, window: [0.03, 0.97, 0.34, 0.86], frame: 0, light: 0, course: 0, joint: 0, mirror: 0.35 },
};

/** Units of the corners' numbers: where on the wall, and how tall it is, m. */
export const WALL_UNIT = 0.03, TALL_UNIT = 0.2;
/** Where a corner is on its wall: along it and up from the ground, the wall's length (WALL_UNIT); its height and kind. */
export const wallCorner = (along: number, up: number, length: number, tall: number, facade: Facade): [number, number, number, number] => [
  Math.min(32767, Math.round(along / WALL_UNIT)), Math.min(32767, Math.round(up / WALL_UNIT)), Math.min(32767, Math.round(length / WALL_UNIT)),
  Math.min(4095, Math.round(tall / TALL_UNIT)) * 8 + FACADES.indexOf(facade),
];

export type Colour = readonly [number, number, number];
/** Colours a wall of each kind has. */
const COLOURS: Record<Facade, readonly Colour[]> = {
  plain: [[0.76, 0.78, 0.8]],
  boards: [[0.92, 0.92, 0.9], [0.75, 0.76, 0.75], [0.85, 0.8, 0.68], [0.68, 0.76, 0.82], [0.9, 0.84, 0.6], [0.78, 0.72, 0.66]],
  brick: [[0.56, 0.31, 0.25], [0.62, 0.38, 0.3], [0.5, 0.33, 0.28], [0.68, 0.47, 0.37], [0.74, 0.64, 0.52], [0.7, 0.67, 0.61]],
  office: [[0.8, 0.77, 0.7], [0.72, 0.72, 0.71], [0.66, 0.63, 0.58], [0.84, 0.82, 0.78]],
  glass: [[0.55, 0.6, 0.65], [0.68, 0.71, 0.73], [0.42, 0.47, 0.52], [0.6, 0.66, 0.66]],
  hall: [[0.86, 0.84, 0.78], [0.76, 0.78, 0.8], [0.82, 0.8, 0.76], [0.7, 0.74, 0.78]],
  decks: [[0.74, 0.72, 0.68]],
  strips: [[0.7, 0.7, 0.68]],
};

/**
 * The number a building's walls are drawn by lot from. A tall one's is its height: public maps often have a
 * tower twice, or in parts that touch, and walls that differ would flicker through each other.
 */
export const wallLot = (n: number, tall: number) => (tall > 25 ? 7919 + Math.round(tall * 10) : n);

/** What a building's walls are by its size, where nothing better is known; chance: 0..1, its own. */
export function facadeOf(b: { kind: 'house' | 'building' | 'hangar'; tall: number; area: number; flat: boolean }, chance: number): Facade {
  if (b.kind === 'hangar') return 'hall';
  if (b.kind === 'house') return b.flat && b.tall > 7 ? 'brick' : 'boards';
  if (b.tall > 70) return chance < 0.55 ? 'glass' : 'office';
  if (b.tall > 25) return chance < 0.25 ? 'glass' : chance < 0.65 ? 'office' : 'brick';
  if (b.area > 2500) return b.tall < 11 ? 'hall' : chance < 0.45 ? 'glass' : 'office'; // terminals, malls, laboratories
  return chance < 0.7 ? 'brick' : 'office';
}
export const wallColour = (facade: Facade, chance: number): Colour => COLOURS[facade][Math.floor(chance * COLOURS[facade].length)];

/**
 * A kind's numbers, by comparing. Not from a `const` table: Windows browsers fill that again for
 * every pixel, which took an HP Pavilion (AMD) from 58 to 25 frames a second over Boston.
 */
const row = (values: readonly number[]) => `vec4(${values.map((v) => v.toFixed(4)).join(', ')})`;
const LOOK_BY_KIND = FACADES.slice(1).map((f, i, all) => {
  const l = LOOKS[f], set = `{ size = ${row([l.floor, l.bay, l.margin, l.mirror])}; win = ${row(l.window)}; finish = ${row([l.frame, l.light, l.course, l.joint])}; }`;
  return i < all.length - 1 ? `if (kind == ${i + 1}) ${set}` : set;
}).join('\n  else ');

// Numbers are mediump where that shows nothing: phones do those faster. More work at the corners
// instead of in each pixel is no gain: a phone with a slow GPU (BV4900 Pro) went from 21 to 14 frames a second.
class Walls extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'Walls', 215, { WALLS: false });
    this._enable(true);
  }
  override getClassName() { return 'Walls'; }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.WALLS = true;
    defines.SPECULARTERM = false; // the lights would have every pixel work out a shine that is black
  }
  override getAttributes(attributes: string[]) { attributes.push('wallAt'); }
  override getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'attribute vec4 wallAt;\nvarying highp vec4 vWallAt;',
        CUSTOM_VERTEX_MAIN_END: 'vWallAt = wallAt;',
      };
    }
    return {
      ...HAZE_FROM_EYE,
      CUSTOM_FRAGMENT_DEFINITIONS: `
varying highp vec4 vWallAt;
void wallLook(int kind, out mediump vec4 size, out mediump vec4 win, out mediump vec4 finish) {
  ${LOOK_BY_KIND}
}
/** How much of a pixel w wide lies between a and b of each whole 1 (e: where the pixel begins and ends); as pixels near that 1, the average. */
mediump vec2 bands(highp vec4 e, mediump vec4 r, mediump vec2 w, mediump vec2 far) {
  mediump vec2 d = r.yw - r.xz;
  mediump vec4 g = clamp(fract(e) - r.xzxz, vec4(0.0), d.xyxy);
  mediump vec2 n = floor(e.zw) - floor(e.xy);
  return mix((n * d + g.zw - g.xy) / w, d, far);
}
float wallChance(highp vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.y); }`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
mediump float wallMirror = 0.0;
{
  highp float code = floor(vWallAt.w + 0.5), floors = floor(code * 0.125);
  int kind = int(code - 8.0 * floors + 0.5);
  highp vec2 at = vWallAt.xy * ${WALL_UNIT.toFixed(3)};
  highp vec2 pixel = 1.3 * fwidth(at) + 1e-5;
  if (kind > 0 && vColor.a > 0.5) {
    mediump vec4 size, win, finish;
    wallLook(kind, size, win, finish);
    highp float tall = floors * ${TALL_UNIT.toFixed(2)};
    // Whole again: a hair off between corners, neighbouring pixels counted different windows on one wall.
    highp float length = floor(vWallAt.z + 0.5);
    highp float room = length * ${WALL_UNIT.toFixed(3)} - 2.0 * size.z;
    mediump vec2 count = max(vec2(1.0), floor(vec2(room / size.y, tall / size.x) + 0.3));
    highp vec2 many = count / vec2(max(room, 0.5), tall);
    highp vec2 p = vec2(at.x - size.z, at.y) * many;
    mediump vec2 w = max(pixel * many, 1e-4), far = smoothstep(0.35, 0.8, w);
    // Only whole windows: none in the margins, in the foundation or where a wall is too short.
    mediump vec2 within = clamp(p / w + 0.5, 0.0, 1.0) * clamp((count - p) / w + 0.5, 0.0, 1.0);
    mediump float whole = within.x * within.y * step(1.2, room);
    highp vec4 e = vec4(p - 0.5 * w, p + 0.5 * w);
    mediump vec2 g = bands(e, win, w, far);
    mediump float glass = g.x * g.y * whole;
    mediump vec3 wall = baseColor.rgb;
    if (finish.x > 0.0) {
      mediump vec2 f = finish.x * many;
      f = bands(e, win + f.xxyy * vec4(-1.0, 1.0, -1.0, 1.0), w, far);
      wall = mix(wall, vec3(0.9, 0.89, 0.86), clamp(f.x * f.y * whole - glass, 0.0, 1.0) * finish.y);
    }
    if (finish.z > 0.0) {
      highp float c = pixel.y / finish.z;
      mediump float joint = 0.18;
      if (c < 0.8) {
        highp vec2 k = at.y / finish.z + vec2(-0.5, 0.5) * c;
        mediump vec2 h = clamp(fract(k), 0.0, 0.18);
        joint = mix(((floor(k.y) - floor(k.x)) * 0.18 + h.y - h.x) / max(c, 1e-4), 0.18, smoothstep(0.35, 0.8, c));
      }
      wall *= 1.0 - finish.w * joint;
    }
    if (glass > 0.0) {
      // Near enough to tell one window from the next, each is a little different: blinds, a darker room.
      mediump float near = clamp(1.6 - 6.0 * max(w.x, w.y), 0.0, 1.0), own = 0.5;
      mediump vec3 pane = vec3(0.075, 0.09, 0.105);
      if (near > 0.0) {
        own = mix(0.5, wallChance(floor(p) + length * 0.37), near);
        pane *= 0.55 + 0.9 * own;
        if (kind < 4) pane = mix(pane, vec3(0.5, 0.49, 0.45), 0.55 * near * step(0.72, own) * clamp((fract(p.y) - 1.3 + own * 0.7) / w.y + 0.5, 0.0, 1.0));
      }
      mediump float edge = 1.0 - clamp(abs(dot(viewDirectionW, normalW)), 0.0, 1.0), edge2 = edge * edge;
      wallMirror = glass * (size.w + (1.0 - size.w) * edge2 * edge2 * edge) * (0.8 + 0.4 * own);
      wall = mix(wall, pane, glass);
    }
    baseColor.rgb = wall;
  }
}`,
      // The sky and the ground opposite, in the glass: not lit by the sun as the wall is.
      CUSTOM_FRAGMENT_BEFORE_FOG: `
if (wallMirror > 0.0) {
  mediump float up = reflect(-viewDirectionW, normalW).y;
  mediump vec3 seen = up > 0.0 ? mix(vec3(0.66, 0.75, 0.84), vec3(0.36, 0.55, 0.8), sqrt(up)) : mix(vec3(0.66, 0.75, 0.84), vec3(0.4, 0.43, 0.43), min(1.0, -up * 5.0));
  color.rgb = mix(color.rgb, seen, clamp(wallMirror, 0.0, 1.0));
}`,
    };
  }
}

/** Draws the walls of what this material is on; its meshes have the corners' `wallAt` (houses.ts). */
export function drawWalls(material: Material) { new Walls(material); }
