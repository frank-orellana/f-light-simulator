// Windows, brick and boards on the walls of buildings, from where on its wall each pixel is: no
// files to load and nothing more to draw. Each wall holds whole windows and whole floors, whatever
// its size. A kind's window with the wall round it is a small picture, made here, that repeats: the
// graphics card averages it far away, so it neither flickers nor changes the wall's shade.
// Worked out in each pixel instead, it was a fifth of a frame over Boston on a kPad; and what is the
// same all over a wall (how many windows) is worked out as its mesh is built, for both the pixels
// and the corners are what phones wait for.
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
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
const PLAIN: Look = { floor: 3, bay: 3, margin: 0, window: [0, 0, 0, 0], frame: 0, light: 0, course: 0, joint: 0, mirror: 0 };
const LOOKS: Record<Facade, Look> = {
  plain: PLAIN,
  concrete: PLAIN, // its grain: concrete.ts
  lanes: PLAIN, // its lines: laneCorner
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

/** The kinds with a picture of their own: concrete and a road's sides are drawn as plain. */
const DRAWN: readonly Facade[] = FACADES.filter((f) => f !== 'concrete' && f !== 'lanes');

/** How many windows a wall of none has, one of concrete and a road with lanes, which the shaders tell them by. */
const NO_WINDOWS = -1000;
export const CONCRETE_WALL = -2000;
const LANES_ROAD = -3000;
/** How far along itself a corner of such a wall is, in its numbers: 6 cm each. */
export const CONCRETE_UNITS = 16;

/** A window and a floor in the corners' numbers: a few centimetres each. */
export const WALL_UNITS = 64;
const short = (n: number) => Math.min(32767, Math.max(-32768, Math.round(n)));
/**
 * Where a corner is on its wall, along it (m) and up from the ground, as the shader has it: in windows and
 * floors (WALL_UNITS), then how many windows the wall has (fewer than none: too short), its floors and kind.
 * One of concrete has metres in place of windows (CONCRETE_UNITS). Written into out, from at: asked for every corner of a city.
 */
export function wallCorner(along: number, up: number, length: number, tall: number, facade: Facade, out = new Int16Array(4), at = 0) {
  const { floor, bay, margin } = LOOKS[facade], room = length - 2 * margin;
  const windows = Math.max(1, Math.floor(room / bay + 0.3)), floors = Math.min(4095, Math.max(1, Math.floor(tall / floor + 0.3)));
  out[at] = facade === 'concrete' ? short(along * CONCRETE_UNITS) : short((along - margin) * windows / Math.max(room, 0.5) * WALL_UNITS);
  out[at + 1] = short(up * floors / Math.max(tall, 0.1) * WALL_UNITS);
  out[at + 2] = facade === 'concrete' ? CONCRETE_WALL : facade === 'plain' || room < 1.2 ? NO_WINDOWS : windows;
  out[at + 3] = floors * 8 + Math.max(0, DRAWN.indexOf(facade));
  return out;
}

/**
 * A road's lanes are about so wide and its lines' dashes so far apart, m; a dash's length and half its width as shares of those; and its paint.
 * middle: how far each of the two yellow lines is from the road's middle, half its width, and its paint.
 */
const LANE = { wide: 3.2, apart: 15, dash: 0.2, half: 0.028, paint: [0.9, 0.89, 0.855], middle: { off: 0.063, half: 0.022, paint: [0.85, 0.65, 0.13] } };
/**
 * The same for a corner of a road's top, along it and across (m), whose stretch is so long and wide: in dashes and lanes, whole ones, so
 * one stretch goes on from another. Its lines are then drawn in the pixels of the road itself: nothing more to draw.
 */
export function laneCorner(along: number, across: number, length: number, width: number, out: Int16Array, at: number) {
  const dashes = Math.max(1, Math.round(length / LANE.apart)), lanes = Math.max(1, Math.round(width / LANE.wide));
  out[at] = short(along / length * dashes * WALL_UNITS);
  out[at + 1] = short(across / width * lanes * WALL_UNITS);
  out[at + 2] = LANES_ROAD;
  out[at + 3] = lanes * 8;
}

export type Colour = readonly [number, number, number];
/** Colours a wall of each kind has. */
const COLOURS: Record<Facade, readonly Colour[]> = {
  plain: [[0.76, 0.78, 0.8]],
  concrete: [[0.74, 0.72, 0.68]],
  lanes: [[0.5, 0.49, 0.49]],
  boards: [[0.92, 0.92, 0.9], [0.75, 0.76, 0.75], [0.85, 0.8, 0.68], [0.68, 0.76, 0.82], [0.9, 0.84, 0.6], [0.78, 0.72, 0.66]],
  brick: [[0.56, 0.31, 0.25], [0.62, 0.38, 0.3], [0.5, 0.33, 0.28], [0.68, 0.47, 0.37], [0.74, 0.64, 0.52], [0.7, 0.67, 0.61]],
  office: [[0.8, 0.77, 0.7], [0.72, 0.72, 0.71], [0.66, 0.63, 0.58], [0.84, 0.82, 0.78]],
  glass: [[0.55, 0.6, 0.65], [0.68, 0.71, 0.73], [0.42, 0.47, 0.52], [0.6, 0.66, 0.66]],
  hall: [[0.86, 0.84, 0.78], [0.76, 0.78, 0.8], [0.82, 0.8, 0.76], [0.7, 0.74, 0.78]],
  decks: [[0.74, 0.72, 0.68]],
  strips: [[0.7, 0.7, 0.68]],
};

/**
 * The number a map's own building has its colours by: where the middle of its first part is, to the metre. Its place in
 * the map's list would not do: one building more, or a runway, and all after it had other colours.
 */
export const lotAt = (x: number, z: number) => {
  const mixed = Math.imul(Math.imul(Math.round(x), 73856093) ^ Math.imul(Math.round(z), 19349663), 0x9e3779b1);
  return (mixed ^ (mixed >>> 15)) & 0xffff;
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

/** Samples along a side of a kind's picture: 2 cm or so each. */
const SIZE = 128;
/** The share of a course its joint takes. */
const JOINT = 0.18;
/** How much of each sample from low to high covers, of SIZE across 1. */
const cover = (low: number, high: number) => Array.from({ length: SIZE }, (_, i) => Math.max(0, Math.min(1, high * SIZE - i) - Math.max(0, low * SIZE - i)));

/** A picture for each kind, one bay and one floor of it: glass; the frame, by how light it is; what the glass mirrors; the shade of its joints from afar. */
export function wallPictures() {
  const data = new Uint8Array(DRAWN.length * SIZE * SIZE * 4);
  let at = 0;
  for (const kind of DRAWN) {
    const { floor, bay, window: [from, to, sill, top], frame, light, course, joint, mirror } = LOOKS[kind];
    const across = cover(from, to), up = cover(sill, top);
    const wide = cover(from - frame / bay, to + frame / bay), high = cover(sill - frame / floor, top + frame / floor);
    for (let v = 0; v < SIZE; v++) {
      for (let u = 0; u < SIZE; u++, at += 4) {
        const glass = across[u] * up[v];
        data[at] = Math.round(255 * glass);
        data[at + 1] = Math.round(255 * light * Math.max(0, wide[u] * high[v] - glass));
        data[at + 2] = Math.round(255 * mirror * glass);
        data[at + 3] = Math.round(255 * (course ? 1 - JOINT * joint : 1));
      }
    }
  }
  return data;
}

/** The kinds with courses, near enough to see them: how many a floor has, and how much darker the joints are. */
const COURSES = DRAWN.flatMap((f, i) => {
  const { floor, course, joint } = LOOKS[f];
  return course ? [`if (kind == ${i}) courses = vec2(${Math.round(floor / course).toFixed(1)}, ${joint.toFixed(3)});`] : [];
}).join('\n  ');

// Numbers are mediump where that shows nothing: phones do those faster.
class Walls extends MaterialPluginBase {
  private readonly pictures: RawTexture2DArray;
  constructor(material: Material) {
    super(material, 'Walls', 215, { WALLS: false });
    const p = this.pictures = new RawTexture2DArray(wallPictures(), SIZE, SIZE, DRAWN.length, Constants.TEXTUREFORMAT_RGBA, material.getScene(), true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
    p.name = 'walls';
    p.wrapU = p.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE;
    p.anisotropicFilteringLevel = 4;
    this._enable(true);
  }
  override getClassName() { return 'Walls'; }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.WALLS = true;
    defines.SPECULARTERM = false; // the lights would have every pixel work out a shine that is black
  }
  override getAttributes(attributes: string[]) { attributes.push('wallAt'); }
  override getSamplers(samplers: string[]) { samplers.push('wallPictures'); }
  override isReadyForSubMesh() { return this.pictures.isReady(); }
  override bindForSubMesh(ubo: UniformBuffer) { ubo.setTexture('wallPictures', this.pictures); }
  override dispose(forceDisposeTextures?: boolean) {
    this.pictures.dispose();
    super.dispose(forceDisposeTextures);
  }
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
uniform mediump sampler2DArray wallPictures;
float wallChance(highp vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.y); }`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
mediump float wallMirror = 0.0, facing = 0.0; // facing: how straight the wall is looked at
{
  // Whole again: a hair off between corners, neighbouring pixels counted different windows on one wall.
  highp int code = int(vWallAt.w + 0.5), kind = code & 7;
  highp vec2 p = vWallAt.xy * ${1 / WALL_UNITS}, count = vec2(floor(vWallAt.z + 0.5), float(code >> 3));
  mediump vec4 look = texture(wallPictures, vec3(p, float(kind)));
  mediump vec2 w = 1.3 * fwidth(p) + 1e-4;
  if (vWallAt.z < ${(LANES_ROAD + 500).toFixed(1)}) {
    // A road's line between two lanes, not at its edges: how much of the pixel's width it covers, and of its length the dashes, so that
    // from afar it grows faint and does not flicker. In its middle, with as many lanes on both sides, two whole yellow ones.
    highp vec2 wide = w / 1.3;
    highp float line = floor(p.y + 0.5), off = abs(p.y - line);
    if (abs(2.0 * line - count.y) < 0.5) {
      highp vec2 from = vec2(off - 0.5 * wide.y) + vec2(-1.0, 1.0) * ${LANE.middle.off}, covered = max(vec2(0.0), min(vec2(${LANE.middle.half}), from + wide.y) - max(vec2(-${LANE.middle.half}), from));
      baseColor.rgb = mix(baseColor.rgb, vec3(${LANE.middle.paint.join(', ')}), (covered.x + covered.y) / wide.y);
    } else if (line > 0.5 && line < count.y - 0.5) {
      highp vec2 ends = p.x + vec2(-0.5, 0.5) * wide.x, dashes = floor(ends) * ${LANE.dash} + clamp(fract(ends) - ${(0.5 - LANE.dash / 2).toFixed(3)}, 0.0, ${LANE.dash});
      highp float across = max(0.0, min(${LANE.half}, off + 0.5 * wide.y) - max(-${LANE.half}, off - 0.5 * wide.y)) / wide.y;
      baseColor.rgb = mix(baseColor.rgb, vec3(${LANE.paint.join(', ')}), across * (dashes.y - dashes.x) / wide.x);
    }
  }
  if (kind > 0) {
    // Only whole windows: none in the margins, in the foundation or where a wall is too short.
    mediump vec2 within = clamp(min(p, count - p) / w + 0.5, 0.0, 1.0);
    look.rgb *= within.x * within.y;
    mediump vec3 wall = mix(baseColor.rgb, vec3(0.9, 0.89, 0.86), look.g);
    if (w.y < 0.04) {
      mediump vec2 courses = vec2(0.0);
      ${COURSES}
      mediump float c = w.y * courses.x;
      if (courses.x > 0.0 && c < 0.8) {
        highp vec2 k = p.y * courses.x + vec2(-0.5, 0.5) * c;
        mediump vec2 h = clamp(fract(k), 0.0, ${JOINT});
        look.a = 1.0 - courses.y * mix(((floor(k.y) - floor(k.x)) * ${JOINT} + h.y - h.x) / max(c, 1e-4), ${JOINT}, smoothstep(0.35, 0.8, c));
      }
    }
    wall *= look.a;
    if (look.r > 0.0) {
      // Near enough to tell one window from the next, each is a little different: blinds, a darker room.
      mediump float near = 1.6 - 6.0 * max(w.x, w.y), own = 0.5;
      mediump vec3 pane = vec3(0.075, 0.09, 0.105);
      if (near > 0.0) {
        near = min(near, 1.0);
        own = mix(0.5, wallChance(floor(p) + count.x * 1.37), near);
        pane *= 0.55 + 0.9 * own;
        if (kind < 4) pane = mix(pane, vec3(0.5, 0.49, 0.45), 0.55 * near * step(0.72, own) * clamp((fract(p.y) - 1.3 + own * 0.7) / w.y + 0.5, 0.0, 1.0));
      }
      facing = dot(viewDirectionW, normalW);
      mediump float edge = 1.0 - min(abs(facing), 1.0), edge2 = edge * edge;
      wallMirror = (look.b + (look.r - look.b) * edge2 * edge2 * edge) * (0.8 + 0.4 * own);
      wall = mix(wall, pane, look.r);
    }
    baseColor.rgb = wall;
  }
}`,
      // The sky and the ground opposite, in the glass: not lit by the sun as the wall is.
      CUSTOM_FRAGMENT_BEFORE_FOG: `
if (wallMirror > 0.0) {
  mediump float up = 2.0 * facing * normalW.y - viewDirectionW.y; // of the view reflected: all of it costs an Adreno 2 to 3 % over a city
  mediump vec3 seen = up > 0.0 ? mix(vec3(0.66, 0.75, 0.84), vec3(0.36, 0.55, 0.8), sqrt(up)) : mix(vec3(0.66, 0.75, 0.84), vec3(0.4, 0.43, 0.43), min(1.0, -up * 5.0));
  color.rgb = mix(color.rgb, seen, clamp(wallMirror, 0.0, 1.0));
}`,
    };
  }
}

/** Draws the walls of what this material is on; its meshes have the corners' `wallAt` (houses.ts). */
export function drawWalls(material: Material) { new Walls(material); }
