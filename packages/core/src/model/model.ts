// The model file (docs/MODELS.md): an object as a list of named parts, which people, agents and
// tools all edit. Its triangles come from mesh.ts and its collision boxes from solids.ts.
// Metres; x right, y up, z to the front; the origin is the middle of the base; turns in rad, as
// a Structure's.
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
  /** A picture (asset-pipeline/models/surfaces) repeated over the surface; size: the metres one repeat covers. */
  texture?: { file: string; size: number };
}

export const BOX_FACES = ['left', 'right', 'bottom', 'top', 'back', 'front'] as const;
export type BoxFace = typeof BOX_FACES[number];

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
  /** Only in the high, or only in the low detail model (a plain stand-in). Default both. */
  detail?: 'high' | 'low';
  /** Can be hit: gives the collision boxes. On a group, one box round all of it. */
  solid?: boolean;
}

/** Several materials: one for each repeat in turn (a red and white kerb). */
interface Painted { material: string | string[] }

/** A box round its origin: width (x), height (y), length (z). faces: other materials on some sides. */
export interface BoxPart extends PartBase, Painted { shape: 'box'; size: Vec3; faces?: Partial<Record<BoxFace, string>> }
/** Upright, round its origin. topRadius: a cone (0) or a taper. */
export interface CylinderPart extends PartBase, Painted { shape: 'cylinder'; radius: number; topRadius?: number; height: number }
export interface SpherePart extends PartBase, Painted { shape: 'sphere'; radius: number }
/** A round bar along a path, mitred at its bends. */
export interface TubePart extends PartBase, Painted { shape: 'tube'; path: Vec3[]; radius: number }
/** A flat outline (x, y) as thick as thickness, half to each side along z. */
export interface PlatePart extends PartBase, Painted { shape: 'plate'; outline: Vec2[]; thickness: number }
/**
 * An outline (radius, y) turned about the y axis. From axis to axis (both ends at radius 0) it is
 * solid; otherwise its last point joins its first, a ring such as a tyre.
 */
export interface LathePart extends PartBase, Painted { shape: 'lathe'; profile: Vec2[] }
/** Parts that move and turn together. */
export interface GroupPart extends PartBase { shape: 'group'; parts: ModelPart[] }

export type ShapePart = BoxPart | CylinderPart | SpherePart | TubePart | PlatePart | LathePart;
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
}

/** For a model that can be placed on a map: what the catalogue (props.ts) needs besides its shape. */
export interface ModelPlacing {
  /** What its tops are made of. */
  surface: SurfaceKind;
  /** Whether a map may scale it differently per axis (not with turned collision boxes). */
  stretch?: boolean;
}

export interface Model {
  version: number;
  id: string;
  source: ModelSource;
  materials: Record<string, ModelMaterial>;
  parts: ModelPart[];
  placing?: ModelPlacing;
}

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

/** The most copies one repeat may make: a slip of the hand must not hang the editor. */
const MAX_REPEAT = 500;
const BASE: Fields = {
  id: need(isId), shape: need(isText), at: may(isVec3), heading: may(isNumber), pitch: may(isNumber), roll: may(isNumber),
  repeat: may((v) => isObject(v) && Object.keys(v).length === 2 && Number.isInteger(v.count) && isPositive(v.count) && v.count <= MAX_REPEAT && isVec3(v.step)),
  mirror: may(oneOf('x', 'z', 'xz')), detail: may(oneOf('high', 'low')), solid: may(isBool),
};
const PAINTED: Fields = { ...BASE, material: need((v) => isText(v) || listOf(isText, 1)(v)) };
const SHAPES: Record<ModelPart['shape'], Fields> = {
  box: {
    ...PAINTED, size: need((v) => isVec3(v) && v.every(isPositive)),
    faces: may((v) => isObject(v) && Object.keys(v).every(oneOf(...BOX_FACES)) && Object.values(v).every(isText)),
  },
  cylinder: { ...PAINTED, radius: need(isPositive), topRadius: may((v) => isNumber(v) && v >= 0), height: need(isPositive) },
  sphere: { ...PAINTED, radius: need(isPositive) },
  tube: { ...PAINTED, path: need(listOf(isVec3, 2)), radius: need(isPositive) },
  plate: { ...PAINTED, outline: need(listOf(isVec2, 3)), thickness: need(isPositive) },
  lathe: { ...PAINTED, profile: need(listOf((p) => isVec2(p) && p[0] >= 0, 3)) },
  group: { ...BASE, parts: need(listOf(isObject, 1)) },
};
const MATERIAL: Fields = {
  colour: need((v) => isText(v) && /^#[0-9a-f]{6}$/i.test(v)), rough: may(isShare), metal: may(isShare), glow: may(isShare), opacity: may(isShare),
  texture: may((v) => isObject(v) && Object.keys(v).length === 2 && isPicture(v.file) && isPositive(v.size)),
};
const SOURCE: Fields = {
  origin: need(oneOf(...MODEL_ORIGINS)), licence: need(oneOf(...MODEL_LICENCES)), author: may(isText), url: may(isText), credit: may(isText),
};
const PLACING: Fields = { surface: need(oneOf('grass', 'asphalt', 'concrete', 'water', 'tree')), stretch: may(isBool) };
const MODEL: Fields = {
  version: need(oneOf(MODEL_VERSION)), id: need(isId), source: need(isObject), materials: need(isObject),
  parts: need(listOf(isObject, 1)), placing: may(isObject),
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
  const used = [part.material, ...(part.shape === 'box' ? Object.values(part.faces ?? {}) : [])].flat();
  for (const m of new Set(used)) if (!Object.hasOwn(materials, m)) problems.push(`material: no material ${m}`);
  if (part.shape === 'plate' && !isSimpleOutline(part.outline)) problems.push('outline: crosses itself');
  if (part.shape === 'lathe') {
    const first = part.profile[0], last = part.profile[part.profile.length - 1];
    if (!isSimpleOutline(part.profile)) problems.push('profile: crosses itself');
    else if ((first[0] === 0) !== (last[0] === 0) || part.profile.slice(1, -1).some((p) => p[0] === 0)) problems.push('profile: may touch the axis only at both ends');
  }
  if (part.shape === 'tube') {
    const problem = pathProblem(part.path);
    if (problem) problems.push(`path: ${problem}`);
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
  if (isObject(json.source)) check(json.source, SOURCE, 'source.');
  if (isObject(json.placing)) check(json.placing, PLACING, 'placing.');

  const checkParts = (list: readonly unknown[], group: string, inSolid: boolean) => {
    const ids = new Set<unknown>();
    list.forEach((p, i) => {
      if (!isObject(p)) return; // told by the list's own check
      const where = `${group}${isText(p.id) ? p.id : `[${i}]`}`;
      if (ids.has(p.id)) problems.push(`${where}: id used twice`);
      ids.add(p.id);
      const fields = isText(p.shape) && Object.hasOwn(SHAPES, p.shape) ? SHAPES[p.shape as ModelPart['shape']] : undefined;
      if (!fields) { problems.push(`${where}.shape ${String(p.shape)}`); return; }
      const sound = check(p, fields, `${where}.`);
      if (inSolid && p.solid) problems.push(`${where}.solid: its group is solid already`);
      if (p.shape === 'group') {
        if (Array.isArray(p.parts)) checkParts(p.parts, `${where}/`, inSolid || p.solid === true);
      } else if (sound) problems.push(...shapeProblems(p as unknown as ShapePart, materials).map((s) => `${where}.${s}`));
    });
  };
  if (Array.isArray(json.parts)) checkParts(json.parts, '', false);
  if (problems.length) throw new ModelError(problems);
  return json as unknown as Model;
}
