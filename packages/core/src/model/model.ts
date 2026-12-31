// The model file (docs/MODELS.md): an object as a list of named parts, which people, agents and
// tools all edit. Its triangles come from mesh.ts and its collision boxes from solids.ts.
// Metres; x right, y up, z to the front; the origin is the middle of the base; turns in rad, as
// a Structure's.
import { AIRFOILS, type AirfoilName } from '../aero.ts';
import type { AirplaneSpec } from '../airplane.ts';
import { DETAILS, type Detail } from '../levels.ts';
import type { SurfaceKind } from '../map.ts';
import type { Vec3 } from '../math.ts';

export const MODEL_VERSION = 1;

export type Vec2 = [number, number];

/** What a part is painted with or made of. */
export interface ModelMaterial {
  /** '#rrggbb'; with a texture, multiplied with it. */
  colour: string;
  /** 0 mirror to 1 matt. Default 0.6. */
  rough?: number;
  /** 0 or 1, or between. Default 0. */
  metal?: number;
  /** How much of its colour it gives off as light, 0 to 1. Default 0. */
  glow?: number;
  /** Default 1. */
  opacity?: number;
  /** Seen from behind too: for outside models made of thin sheets. Costs more to draw. */
  bothSides?: boolean;
  /**
   * A picture (asset-pipeline/models/surfaces) repeated over the surface; size: the metres one
   * repeat covers. A mesh part places it as its own file does, whatever the size. cutout: where the
   * picture is see-through there is nothing: leaves, a wire fence. Such a surface is lit alike from
   * both sides, by the way its corners face.
   */
  texture?: { file: string; size: number; cutout?: true };
}

export const BOX_FACES = ['left', 'right', 'bottom', 'top', 'back', 'front'] as const;
export type BoxFace = typeof BOX_FACES[number];

/**
 * What a part is on an aircraft: how its flight spec is measured from it (aircraft.ts). The
 * cockpit's origin is the pilot's eye. rotor: a drone's propeller, each copy its own, or a helicopter's main
 * rotor; it and the tailRotor turn about their own y. camera: an FPV camera, made level with its origin
 * at its middle; the game tilts it.
 */
export const PART_ROLES = ['wing', 'stabiliser', 'fin', 'fuselage', 'propeller', 'rotor', 'tailRotor', 'wheel', 'noseWheel', 'cockpit', 'camera'] as const;
export type PartRole = typeof PART_ROLES[number];

/**
 * Who sees a part, when not everyone: only the pilot, from the seat (the cockpit); only those not
 * in it (dark windows, which the pilot looks out through); or nobody in the game (a battery, there
 * for its weight).
 */
export const PART_SEEN = ['pilot', 'outside', 'never'] as const;
export type PartSeen = typeof PART_SEEN[number];

interface PartBase {
  /** Unique among its siblings; a part in a group is named 'group/part'. */
  id: string;
  /** Where its origin goes, in its group (or the model). Default 0, 0, 0. */
  at?: Vec3;
  heading?: number;
  pitch?: number;
  roll?: number;
  /** Copies, each moved by step from the one before. */
  repeat?: { count: number; step: Vec3 };
  /** Mirrored copies across the group's (or model's) middle: left and right, front and back, or both. */
  mirror?: 'x' | 'z' | 'xz';
  /** Only in this level of detail, or in these, two or more. Default all the model has (levelsOf). */
  detail?: Detail | Detail[];
  /**
   * It turns with this control of the wing part (on its side of the middle): an outside model's
   * aileron, on the hinge of a wing that may itself be seen by nobody.
   */
  moves?: WingControl['kind'];
  /** Default by everyone. On a group, for all in it that do not say otherwise. */
  seen?: PartSeen;
  /**
   * Can be hit: gives the collision boxes (solids.ts). On a group, one box round all of it, or
   * 'round': one upright round shape (a stack of tyres).
   */
  solid?: boolean | 'round';
  role?: PartRole;
}

/** Several materials: one for each repeat in turn (a red and white kerb). */
interface Painted {
  material: string | string[];
  /** What it weighs, kg, all its copies together: for an aircraft's balance and inertia. */
  mass?: number;
}

/** A box round its origin: width (x), height (y), length (z). faces: other materials on some sides. */
/** bevel: how far its edges are rounded off, m, in high detail; at most half its thinnest side counts. */
export interface BoxPart extends PartBase, Painted { shape: 'box'; size: Vec3; bevel?: number; faces?: Partial<Record<BoxFace, string>> }
/** Upright, round its origin. topRadius: a cone (0) or a taper. hole: the radius of one all through it (a tyre, a pipe). sides: how many it has, half in low detail; missing: by its size. flutes: an old column's grooves: how deep every other corner lies, as a share of the radius, in high detail; its sides are an even number. */
export interface CylinderPart extends PartBase, Painted { shape: 'cylinder'; radius: number; topRadius?: number; hole?: number; height: number; sides?: number; flutes?: number }
/** A ball round its origin. stretch: an egg, its radius times this along x, y and z. dome: its upper half alone, flat below. sides: as a cylinder's. */
export interface SpherePart extends PartBase, Painted { shape: 'sphere'; radius: number; stretch?: Vec3; dome?: boolean; sides?: number }
/**
 * A round bar along a path, mitred at its bends. radius: a list, one for each point, tapers it (a
 * limb, a mast). hole: a pipe, open inside to this radius. sides: as a cylinder's.
 */
export interface TubePart extends PartBase, Painted { shape: 'tube'; path: Vec3[]; radius: number | number[]; hole?: number; sides?: number }
/** A tube's radius at each point of its path. */
export const radiiAlong = ({ path, radius }: Pick<TubePart, 'path' | 'radius'>): number[] => (typeof radius === 'number' ? path.map(() => radius) : radius);
/** A flat outline (x, y) as thick as thickness, half to each side along z. */
export interface PlatePart extends PartBase, Painted { shape: 'plate'; outline: Vec2[]; thickness: number }
/**
 * An outline (radius, y) turned about the y axis. From axis to axis (both ends at radius 0) it is
 * solid; otherwise its last point joins its first, a ring such as a tyre. arc: only from one heading
 * to another (rad, clockwise from the front), flat at both ends: a curved wall, a dam. sides: as a
 * cylinder's; along the arc, when it has one.
 */
export interface LathePart extends PartBase, Painted { shape: 'lathe'; profile: Vec2[]; arc?: Vec2; sides?: number }
export const CONTROL_KINDS = ['aileron', 'flap', 'elevator', 'rudder'] as const;
/** A part of a wing that moves on a hinge along it. */
export interface WingControl {
  kind: typeof CONTROL_KINDS[number];
  /** Where it starts and ends, as shares of the wing part's span from its root. */
  from: number;
  to: number;
  /** The share of the chord that moves: the back of it. */
  chord: number;
  /** Full deflection, rad. */
  throw: number;
  /** Default the wing's. */
  material?: string;
}
/**
 * One side of a wing or tail, from its root at its origin out along x, leading edge to the front.
 * The origin is a quarter of the chord behind the leading edge, where the lift acts. Mirror it for
 * the other side; roll lifts the tip (dihedral, negative on the right), or stands it up as a fin.
 */
export interface WingPart extends PartBase, Painted {
  shape: 'wing';
  span: number;
  chord: number;
  /** Default chord: no taper. */
  tipChord?: number;
  /** How far the tip's quarter chord is behind the root's, m. Default 0. */
  sweep?: number;
  airfoil: AirfoilName;
  /** Thickest part as a share of the chord. Default 0.12. */
  thicknessRatio?: number;
  /** How much of it, from its root, is inside the body, m: a pilot sitting there does not see it, in high detail. Default 0. */
  inside?: number;
  controls?: WingControl[];
}
/** A cross-section of a loft, square across z. */
export interface LoftSection {
  z: number;
  width: number;
  height: number;
  /** The height of its middle. Default 0. */
  y?: number;
  /** How round its corners are, 0 square to 1 as round as fits. Default 0.5. */
  round?: number;
}
/** A body through sections along z, in order from the front to the back or the other way. */
export interface LoftPart extends PartBase, Painted { shape: 'loft'; sections: LoftSection[] }
/** A piece of a picture: its left, top, right and bottom, as shares of the picture's width and height from its top left. */
export type PictureCrop = [left: number, top: number, right: number, bottom: number];
/**
 * Leaves: bunches of them, each some flat cards that cross at its middle, with a picture of leaves on
 * them. The cards are made for each level of detail (foliage.ts), so a model with foliage has all four.
 * Its material: bothSides, and a cutout picture. clumps: each bunch's middle and how far its leaves
 * reach. crops: the bunches in the picture, which should be square, taken in turn; missing: all of it.
 * upright: the picture's top stays up, for one of a spray that has a top; else its cards are turned any way.
 * drape: hanging vertical curtains turned round the upright axis, for weeping trees; overrides `upright`.
 */
export interface FoliagePart extends PartBase, Painted { shape: 'foliage'; clumps: [x: number, y: number, z: number, reach: number][]; crops?: PictureCrop[]; upright?: boolean; drape?: boolean }
/**
 * A piece of an outside model ('<source.file>/<its name there>'), fitted into a box of this size round its origin. All
 * that is measured or hit takes it as that box, so core needs no file for it.
 */
export interface MeshPart extends PartBase, Painted { shape: 'mesh'; piece: string; size: Vec3 }
/** Parts that move and turn together. from: the model they were copied from (edits.ts, addModel). */
export interface GroupPart extends PartBase { shape: 'group'; from?: string; parts: ModelPart[] }

export type ShapePart = BoxPart | CylinderPart | SpherePart | TubePart | PlatePart | LathePart | WingPart | LoftPart | FoliagePart | MeshPart;
export type ModelPart = ShapePart | GroupPart;

/**
 * Licences a model may have: our own, or one that allows a commercial game and changes
 * (RACING.md, "Requirements from Frank"). Never NC (non-commercial) or ND (no changes).
 */
export const MODEL_LICENCES = ['own', 'CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0'] as const;
export type ModelLicence = typeof MODEL_LICENCES[number];
export const MODEL_ORIGINS = ['own', 'kenney', 'quaternius', 'polyhaven', 'polypizza', 'sketchfab'] as const;

/** Where a model came from: our own or an outside source, checked before use. */
export interface ModelSource {
  origin: typeof MODEL_ORIGINS[number];
  licence: ModelLicence;
  /** Outside models: who made it and the page it came from. */
  author?: string;
  url?: string;
  /** CC BY: the credit to show, as the licence asks (title, author, licence). */
  credit?: string;
  /** The outside .glb its mesh parts come from, in asset-pipeline/models/imported. */
  file?: string;
}

/** A part is in this level of detail, if its group is. */
export const isIn = ({ detail }: Pick<PartBase, 'detail'>, level: Detail): boolean => !detail || [detail].flat().includes(level);

/** The levels of detail a model has: low and high, medium or ultra once a part names it, and all with foliage that names none. */
export function levelsOf({ parts }: { parts: readonly ModelPart[] }): Detail[] {
  const named = new Set<Detail>(['low', 'high']);
  const walk = (list: readonly ModelPart[], within: PartBase['detail']) => {
    for (const part of list) {
      const own = part.detail ?? within;
      for (const level of [own ?? (part.shape === 'foliage' ? DETAILS : [])].flat()) named.add(level);
      if (part.shape === 'group') walk(part.parts, own);
    }
  };
  walk(parts, undefined);
  return DETAILS.filter((level) => named.has(level));
}

/** For a model that can be placed on a map: what the catalogue (props.ts) needs besides its shape. */
export interface ModelPlacing {
  /** What its tops are made of. */
  surface: SurfaceKind;
  /** Whether a map may scale it differently per axis (not with turned collision boxes). */
  stretch?: boolean;
  /** Whether a map may bend it along its length, z, to follow a corner (bend.ts; not with turned collision boxes). */
  bends?: boolean;
}

/**
 * What an aircraft's shape does not tell. The rest of its flight spec is measured from the parts
 * by their roles (aircraft.ts); a value typed here beats the measured one.
 */
export interface ModelAircraft extends Pick<AirplaneSpec, 'battery' | 'mixer' | 'spoilers'> {
  /** Ready to fly, kg: the parts' masses are scaled to it. Missing: their sum. */
  mass?: number;
  /** The centre of gravity, in the model's axes. Missing: worked out from the parts' masses. */
  balance?: Vec3;
  /**
   * As AirplaneSpec's, without what the propeller part gives: its place and its diameter. Missing: the
   * file gives only the aircraft's look, and core has its flight spec (../aircraft.ts).
   */
  motor?: DistributiveOmit<AirplaneSpec['motor'], 'at' | 'prop'> & { prop: Omit<AirplaneSpec['motor']['prop'], 'diameter'> };
}
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Where the catalogue lists a model (catalogue.ts), in the order it shows them. */
export const MODEL_CATEGORIES = ['aircraft', 'vehicles', 'people', 'racetrack', 'playground', 'buildings', 'bridges', 'fences', 'street', 'nature', 'forest', 'indoor'] as const;
export type ModelCategory = typeof MODEL_CATEGORIES[number];
/** Sets of models, from any category, that make one kind of map together. */
export const MODEL_THEMES = ['japaneseGarden', 'minigolf'] as const;
export type ModelTheme = typeof MODEL_THEMES[number];

export interface Model {
  version: number;
  id: string;
  category?: ModelCategory;
  /** The sets it belongs to: the catalogue lists each together. */
  themes?: ModelTheme[];
  source: ModelSource;
  /** The outside models that parts copied from other models came from. */
  includes?: ModelSource[];
  materials: Record<string, ModelMaterial>;
  parts: ModelPart[];
  placing?: ModelPlacing;
  /** For a model that flies. */
  aircraft?: ModelAircraft;
}

/** Every place a model's parts came from. */
export const sourcesOf = ({ source, includes = [] }: Pick<Model, 'source' | 'includes'>): ModelSource[] => [source, ...includes];
/** The outside files a model's mesh parts are pieces of. */
export const filesOf = (model: Pick<Model, 'source' | 'includes'>): string[] => sourcesOf(model).flatMap((s) => s.file ?? []);
/** Whether the game draws it on maps from a glTF file: it has pieces from outside, or pictures. The others it draws from the model file. */
export const needsGlb = (model: Model): boolean => !!filesOf(model).length || Object.values(model.materials).some((m) => m.texture);
/** How much of a cutout picture must be there for a point of it to be drawn, 0 to 1. */
export const CUTOUT = 0.4;

export class ModelError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid model: ${problems.join('; ')}`);
    this.problems = problems;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPositive = (v: unknown): v is number => isNumber(v) && v > 0;
const isShare = (v: unknown) => isNumber(v) && v >= 0 && v <= 1;
const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNumber);
const isVec2 = (v: unknown): v is Vec2 => Array.isArray(v) && v.length === 2 && v.every(isNumber);
const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';
const isId = (v: unknown) => isText(v) && /^[A-Za-z][\w-]*$/.test(v);
/** A picture's plain file name: never a path. */
const isPicture = (v: unknown) => isText(v) && /^\w[\w-]*\.(jpe?g|png)$/i.test(v);
const isBool = (v: unknown) => typeof v === 'boolean';
const oneOf = (...list: readonly unknown[]) => (v: unknown) => list.includes(v);
const listOf = (item: (v: unknown) => boolean, least: number) => (v: unknown) => Array.isArray(v) && v.length >= least && v.every(item);

/** An object's fields and their checks; optional ones may be missing. */
type Fields = Record<string, { ok: (v: unknown) => boolean; optional?: true }>;
const need = (ok: (v: unknown) => boolean) => ({ ok });
const may = (ok: (v: unknown) => boolean) => ({ ok, optional: true as const });

/** A round shape's sides: from a prism to finer than the eye sees. */
const isSides = (v: unknown) => Number.isInteger(v) && (v as number) >= 3 && (v as number) <= 64;
/** The most copies one repeat may make: a slip of the hand must not hang the editor. */
const MAX_REPEAT = 500;
const BASE: Fields = {
  id: need(isId), shape: need(isText), at: may(isVec3), heading: may(isNumber), pitch: may(isNumber), roll: may(isNumber),
  repeat: may((v) => isObject(v) && Object.keys(v).length === 2 && Number.isInteger(v.count) && isPositive(v.count) && v.count <= MAX_REPEAT && isVec3(v.step)),
  mirror: may(oneOf('x', 'z', 'xz')), detail: may((v) => oneOf(...DETAILS)(v) || (listOf(oneOf(...DETAILS), 2)(v) && new Set(v as Detail[]).size === (v as Detail[]).length)), solid: may(isBool),
  role: may(oneOf(...PART_ROLES)), seen: may(oneOf(...PART_SEEN)), moves: may(oneOf(...CONTROL_KINDS)),
};
const PAINTED: Fields = { ...BASE, material: need((v) => isText(v) || listOf(isText, 1)(v)), mass: may(isPositive) };
const SHAPES: Record<ModelPart['shape'], Fields> = {
  box: {
    ...PAINTED, size: need((v) => isVec3(v) && v.every(isPositive)), bevel: may(isPositive),
    faces: may((v) => isObject(v) && Object.keys(v).every(oneOf(...BOX_FACES)) && Object.values(v).every(isText)),
  },
  cylinder: { ...PAINTED, radius: need(isPositive), topRadius: may((v) => isNumber(v) && v >= 0), hole: may(isPositive), height: need(isPositive), sides: may(isSides), flutes: may((v) => isPositive(v) && (v as number) <= 0.5) },
  sphere: { ...PAINTED, radius: need(isPositive), stretch: may((v) => isVec3(v) && v.every(isPositive)), dome: may(isBool), sides: may(isSides) },
  tube: { ...PAINTED, path: need(listOf(isVec3, 2)), radius: need((v) => isPositive(v) || listOf(isPositive, 2)(v)), hole: may(isPositive), sides: may(isSides) },
  plate: { ...PAINTED, outline: need(listOf(isVec2, 3)), thickness: need(isPositive) },
  lathe: { ...PAINTED, profile: need(listOf((p) => isVec2(p) && p[0] >= 0, 3)), arc: may((v) => isVec2(v) && v[1] > v[0] && v[1] - v[0] < 2 * Math.PI), sides: may(isSides) },
  wing: {
    ...PAINTED, span: need(isPositive), chord: need(isPositive), tipChord: may(isPositive), sweep: may(isNumber),
    airfoil: need((v) => isText(v) && Object.hasOwn(AIRFOILS, v)), thicknessRatio: may((v) => isPositive(v) && v <= 0.5), inside: may(isPositive), controls: may(listOf(isObject, 1)),
  },
  loft: { ...PAINTED, sections: need(listOf(isObject, 2)) },
  foliage: {
    ...PAINTED, clumps: need(listOf((v) => Array.isArray(v) && v.length === 4 && v.every(isNumber) && v[3] > 0, 1)),
    crops: may(listOf((v) => Array.isArray(v) && v.length === 4 && v.every(isShare) && v[0] < v[2] && v[1] < v[3], 1)), upright: may(isBool), drape: may(isBool),
  },
  mesh: { ...PAINTED, piece: need(isText), size: need((v) => isVec3(v) && v.every(isPositive)) },
  group: { ...BASE, from: may(isId), solid: may(oneOf(true, false, 'round')), parts: need(listOf(isObject, 1)) },
};
const CONTROL: Fields = {
  kind: need(oneOf(...CONTROL_KINDS)), from: need(isShare), to: need(isShare), chord: need((v) => isPositive(v) && v < 0.9), throw: need(isPositive), material: may(isText),
};
const SECTION: Fields = { z: need(isNumber), width: need(isPositive), height: need(isPositive), y: may(isNumber), round: may(isShare) };
const MOTOR: Fields = {
  kv: may(isPositive), resistance: may(isPositive), idleCurrent: may(isNumber), inertia: may(isPositive), braking: may(isBool),
  piston: may(isObject), prop: need(isObject), rightThrust: may(isNumber), downThrust: may(isNumber),
};
const AIRCRAFT_BLOCK: Record<string, Fields> = {
  '': { mass: may(isPositive), balance: may(isVec3), motor: may(isObject), battery: may(isObject), mixer: may(isObject), spoilers: may(isObject) },
  motor: MOTOR,
  'motor.piston': { power: need(isPositive), ratedRpm: need(isPositive), idleRpm: need(isPositive), inertia: may(isPositive), fuel: may(isPositive) },
  'motor.prop': {
    pitch: need(isPositive), turns: may(oneOf('clockwise', 'counterclockwise')), blades: may((v) => Number.isInteger(v) && isPositive(v)),
    coefficients: may((v) => isObject(v) && Object.keys(v).length === 2 && isPositive(v.thrust) && isPositive(v.power)),
  },
  battery: { cells: need(isPositive), resistance: may(isPositive), capacity: may(isPositive) },
  mixer: {
    differential: may(isShare), flaperon: may(isNumber), throttleCurve: may(listOf(isNumber, 2)), throttleToRoll: may(isNumber), tail: may(oneOf('normal', 'vTail')),
  },
  spoilers: { lift: may(isShare), drag: may(isNumber) },
};
const MATERIAL: Fields = {
  colour: need((v) => isText(v) && /^#[0-9a-f]{6}$/i.test(v)), rough: may(isShare), metal: may(isShare), glow: may(isShare), opacity: may(isShare), bothSides: may(isBool),
  texture: may((v) => isObject(v) && Object.keys(v).every(oneOf('file', 'size', 'cutout')) && isPicture(v.file) && isPositive(v.size) && (v.cutout === undefined || v.cutout === true)),
};
const SOURCE: Fields = {
  origin: need(oneOf(...MODEL_ORIGINS)), licence: need(oneOf(...MODEL_LICENCES)), author: may(isText), url: may(isText), credit: may(isText), file: may((v) => isText(v) && /^[A-Za-z]\w*\.glb$/.test(v)),
};
const PLACING: Fields = { surface: need(oneOf('grass', 'asphalt', 'concrete', 'water', 'tree')), stretch: may(isBool), bends: may(isBool) };
const MODEL: Fields = {
  version: need(oneOf(MODEL_VERSION)), id: need(isId), category: may(oneOf(...MODEL_CATEGORIES)), themes: may(listOf(oneOf(...MODEL_THEMES), 1)), source: need(isObject), includes: may(listOf(isObject, 1)), materials: need(isObject),
  parts: need(listOf(isObject, 1)), placing: may(isObject), aircraft: may(isObject),
};

/** Whether an outline is a simple shape: no side crosses or touches another. */
export function isSimpleOutline(outline: readonly Vec2[]): boolean {
  const n = outline.length;
  const side = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const within = (a: Vec2, b: Vec2, p: Vec2) =>
    Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
  for (let i = 0; i < n; i++) {
    const a = outline[i], b = outline[(i + 1) % n], c = outline[(i + 2) % n];
    if (a[0] === b[0] && a[1] === b[1]) return false;
    // Turning straight back over the side just drawn.
    if (side(a, b, c) === 0 && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0) return false;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // neighbours, round the end
      const p = outline[j], q = outline[(j + 1) % n];
      const s1 = side(a, b, p), s2 = side(a, b, q), s3 = side(p, q, a), s4 = side(p, q, b);
      if (s1 * s2 < 0 && s3 * s4 < 0) return false;
      if ((s1 === 0 && within(a, b, p)) || (s2 === 0 && within(a, b, q)) || (s3 === 0 && within(p, q, a)) || (s4 === 0 && within(p, q, b))) return false;
    }
  }
  return true;
}

/** A tube's sharpest bend, rad: past it the mitre would stick out far beyond the bend. */
export const TUBE_MAX_BEND = (2 * Math.PI) / 3;

function pathProblem(path: readonly Vec3[]): string | undefined {
  let before: Vec3 | undefined;
  for (let i = 1; i < path.length; i++) {
    const d: Vec3 = [path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]];
    const l = Math.hypot(...d);
    if (l < 1e-6) return `points ${i - 1} and ${i} are the same`;
    const way: Vec3 = [d[0] / l, d[1] / l, d[2] / l];
    if (before && before[0] * way[0] + before[1] * way[1] + before[2] * way[2] < Math.cos(TUBE_MAX_BEND) - 1e-9) return `bends too sharply at point ${i - 1}`;
    before = way;
  }
  return undefined;
}

/** What is wrong with a sound part's shape or paint, beyond its fields. */
function shapeProblems(part: ShapePart, materials: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const used = [part.material, ...(part.shape === 'box' ? Object.values(part.faces ?? {}) : []),
    ...(part.shape === 'wing' ? (part.controls ?? []).flatMap((c) => c.material ?? []) : [])].flat();
  for (const m of new Set(used)) if (!Object.hasOwn(materials, m)) problems.push(`material: no material ${m}`);
  if (part.shape === 'plate' && !isSimpleOutline(part.outline)) problems.push('outline: crosses itself');
  if (part.shape === 'lathe') {
    const first = part.profile[0], last = part.profile[part.profile.length - 1];
    if (!isSimpleOutline(part.profile)) problems.push('profile: crosses itself');
    else if ((first[0] === 0) !== (last[0] === 0) || part.profile.slice(1, -1).some((p) => p[0] === 0)) problems.push('profile: may touch the axis only at both ends');
  }
  if (part.shape === 'tube' && radiiAlong(part).length !== part.path.length) problems.push(`radius: ${radiiAlong(part).length} for ${part.path.length} points`);
  if ((part.shape === 'tube' || part.shape === 'cylinder') && part.hole && part.hole >= Math.min(...(part.shape === 'tube' ? radiiAlong(part) : [part.radius, part.topRadius || part.radius]))) problems.push('hole: as wide as it is round it');
  if (part.shape === 'cylinder' && part.hole && part.topRadius === 0) problems.push('hole: a cone has none');
  if (part.shape === 'cylinder' && part.flutes && (part.hole || !part.sides || part.sides % 2)) problems.push('flutes: need an even number of sides, and no hole');
  if (part.shape === 'tube') {
    const problem = pathProblem(part.path);
    if (problem) problems.push(`path: ${problem}`);
  }
  if (part.shape === 'wing') {
    if ((part.inside ?? 0) >= part.span) problems.push('inside: longer than the wing');
    const controls = [...(part.controls ?? [])].sort((a, b) => a.from - b.from);
    if (controls.some((c, i) => c.to - c.from < 1e-3 || (i > 0 && c.from < controls[i - 1].to - 1e-9))) problems.push('controls: end before they start, or overlap');
  }
  if (part.shape === 'loft') {
    const way = Math.sign(part.sections[1].z - part.sections[0].z);
    if (part.sections.some((s, i) => i > 0 && (s.z - part.sections[i - 1].z) * way < 1e-6)) problems.push('sections: not in order along z');
  }
  return problems;
}

/**
 * A model from JSON (a built-in file, the editor, an agent), checked: throws ModelError listing
 * every problem, each with the part it is in. Unknown fields are problems, so a misspelt one is
 * never silently ignored.
 */
export function parseModel(json: unknown): Model {
  const problems: string[] = [];
  /** Checks an object's fields; true when all are sound. */
  const check = (v: Record<string, unknown>, fields: Fields, where: string): boolean => {
    const count = problems.length;
    for (const [k, f] of Object.entries(fields)) if (v[k] === undefined ? !f.optional : !f.ok(v[k])) problems.push(`${where}${k}`);
    for (const k of Object.keys(v)) if (!Object.hasOwn(fields, k)) problems.push(`${where}${k}: unknown field`);
    return problems.length === count;
  };
  if (!isObject(json)) throw new ModelError(['not an object']);
  check(json, MODEL, '');
  const materials = isObject(json.materials) ? json.materials : {};
  for (const [name, m] of Object.entries(materials)) {
    if (isObject(m)) check(m, MATERIAL, `materials.${name}.`);
    else problems.push(`materials.${name}`);
  }
  const files = new Set<unknown>();
  for (const [where, source] of [['source', json.source], ...(Array.isArray(json.includes) ? json.includes : []).map((v, i) => [`includes[${i}]`, v])] as [string, unknown][]) {
    if (!isObject(source)) continue; // told above
    check(source, SOURCE, `${where}.`);
    if ((source.licence === 'CC-BY-3.0' || source.licence === 'CC-BY-4.0') && !source.credit) problems.push(`${where}.credit: its licence asks for one`);
    if (source.file) files.add(source.file);
  }
  if (isObject(json.placing)) check(json.placing, PLACING, 'placing.');
  if (isObject(json.aircraft)) {
    for (const [path, fields] of Object.entries(AIRCRAFT_BLOCK)) {
      const block = (path ? path.split('.') : []).reduce<unknown>((v, k) => (isObject(v) ? v[k] : undefined), json.aircraft);
      if (isObject(block)) check(block, fields, path ? `aircraft.${path}.` : 'aircraft.');
    }
    const { motor, battery } = json.aircraft;
    if (isObject(motor) && !motor.piston && !(motor.kv && motor.resistance && battery)) problems.push('aircraft.motor: needs kv, resistance and a battery, or piston');
  }

  /** The controls the wings have, and the parts that move with one. */
  const controls = new Set<unknown>(), movers: { where: string; moves: unknown }[] = [];
  const checkParts = (list: readonly unknown[], group: string, inSolid: boolean) => {
    const ids = new Set<unknown>();
    list.forEach((p, i) => {
      if (!isObject(p)) return; // told by the list's own check
      const where = `${group}${isText(p.id) ? p.id : `[${i}]`}`;
      if (ids.has(p.id)) problems.push(`${where}: id used twice`);
      ids.add(p.id);
      const fields = isText(p.shape) && Object.hasOwn(SHAPES, p.shape) ? SHAPES[p.shape as ModelPart['shape']] : undefined;
      if (!fields) { problems.push(`${where}.shape ${String(p.shape)}`); return; }
      let sound = check(p, fields, `${where}.`);
      const inner = p.shape === 'wing' ? { name: 'controls', list: p.controls, fields: CONTROL } : p.shape === 'loft' ? { name: 'sections', list: p.sections, fields: SECTION } : undefined;
      if (inner && Array.isArray(inner.list)) {
        inner.list.forEach((v, k) => { if (isObject(v) && !check(v, inner.fields, `${where}.${inner.name}[${k}].`)) sound = false; });
      }
      if ((p.seen === 'pilot' || p.seen === 'outside') && ['wing', 'stabiliser', 'fin', 'propeller', 'rotor', 'tailRotor'].includes(p.role as string)) problems.push(`${where}.seen: wings, tails and propellers are seen by everyone`);
      if (p.shape === 'wing' && Array.isArray(p.controls)) for (const c of p.controls) if (isObject(c)) controls.add(c.kind);
      if (p.moves !== undefined) movers.push({ where, moves: p.moves });
      if (p.shape === 'mesh' && isText(p.piece) && !files.has(p.piece.split('/')[0])) problems.push(`${where}.piece: its file is no source of the model`);
      if (inSolid && p.solid) problems.push(`${where}.solid: its group is solid already`);
      if (p.shape === 'group') {
        if (Array.isArray(p.parts)) checkParts(p.parts, `${where}/`, inSolid || !!p.solid);
      } else if (sound) problems.push(...shapeProblems(p as unknown as ShapePart, materials).map((s) => `${where}.${s}`));
    });
  };
  if (Array.isArray(json.parts)) checkParts(json.parts, '', false);
  for (const m of movers) if (!controls.has(m.moves)) problems.push(`${m.where}.moves: no wing has a control ${String(m.moves)}`);
  if (problems.length) throw new ModelError(problems);
  return json as unknown as Model;
}
