// Map objects: the props catalogue and a map's objects file (docs/RACING.md, "Map editor").
// Everything here is data and maths: the kinds of prop (their models, where those came from,
// and their collision boxes) and the objects placed on a map, in 3D from the start. A road
// piece is a ribbon along a centreline whose points each have their own height and bank, so it
// can rise onto a deck and cross itself at another level; a deck is solid on its top and its
// underside and open below. The renderer reads the ribbon and model parts. The world registers the boxes
// from objectBoxes when a map uses an objects file.
import { isBuildingKind, type BuildingKind } from './buildings.ts';
import type { Detail } from './levels.ts';
import type { Structure, SurfaceKind } from './map.ts';
import type { Vec3 } from './math.ts';
import { bendBoxes, canBend } from './model/bend.ts';
import { levelsOf, MODEL_LICENCES, needsGlb, sourcesOf, type Model, type ModelLicence, type ModelSource } from './model/model.ts';
import { modelBounds, solidBoxes } from './model/solids.ts';
import { lineThrough, range, scaledShape, type SolidShape } from './solidShape.ts';
import { anglesOf, applyAxes, axesOf, type Axes } from './turn.ts';

export const OBJECTS_VERSION = 1;

/** A map model's glTF file in one level of detail, under the web app's models/ folder. */
export const glbName = (id: string, level: Detail) => `props/${id}${level === 'high' ? '' : `-${level}`}.glb`;

/** Licences that need a credit in the game's credits screen. */
export const needsCredit = (licence: ModelLicence) => licence === 'CC-BY-3.0' || licence === 'CC-BY-4.0';

/**
 * One collision box of a kind, in the kind's own frame: origin at the middle of its base on the
 * surface it stands on, x across (to its right), y up, z along (its front, heading 0 = north).
 * The physics knows boxes, and the round or tapered shape one may have in it, so a bridge is a deck and railings.
 */
export interface PropBox {
  /** The middle of the box. */
  at: Vec3;
  /** Width (x), height (y), length (z), m. */
  size: Vec3;
  /** Turned in the kind's frame, rad, as Structure's heading, pitch and roll. */
  heading?: number;
  pitch?: number;
  roll?: number;
  /** What of the box is solid, when not all of it (solidShape.ts). */
  shape?: SolidShape;
  /** What its top is made of; default the kind's surface. */
  surface?: SurfaceKind;
}

/** A road piece's ribbon: its width and how thick it is (a deck's underside is this far below its top). */
export interface RoadSpec { width: number; thickness: number }

export interface PropKind {
  /** The catalogue id a MapObject or RoadPiece names. */
  id: string;
  /** object: placed at a point. road: a ribbon along a centreline (RoadPiece). */
  placement: 'object' | 'road';
  /**
   * glTF files under the web app's public folder, one for each level of detail it has: only for a model with pieces
   * from outside. The others are drawn from their model file, and a road from its centreline.
   */
  model?: Partial<Record<Detail, string>>;
  source: ModelSource;
  /** Other models' parts in it, from outside. */
  includes?: ModelSource[];
  /** What its top is made of. */
  surface: SurfaceKind;
  /** Objects: the ground it covers, width (x) and length (z), before scale. */
  footprint?: { width: number; length: number };
  /** Objects: its collision boxes. */
  boxes?: PropBox[];
  /** Objects: whether scale may differ per axis (only for kinds whose boxes are not turned). */
  stretch?: boolean;
  /** Objects: whether one may be bent along its length, z (model/bend.ts; its boxes not turned either). */
  bends?: boolean;
  /** Roads: the ribbon. */
  road?: RoadSpec;
}

const OWN: ModelSource = { origin: 'own', licence: 'own' };

/**
 * A model that can be placed on maps, as a kind: its boxes and footprint measured from its parts, when
 * first asked for. The catalogue is long, and a game uses a few of it.
 */
export function modelKind(model: Model): PropKind | undefined {
  if (!model.placing) return undefined;
  const { surface, stretch, bends } = model.placing;
  let footprint: PropKind['footprint'], boxes: PropBox[] | undefined;
  const measure = () => {
    const { min, max } = modelBounds(model);
    // Centred on the origin, however lopsided the model.
    const across = (k: 0 | 2) => 2 * Math.max(-min[k], max[k]);
    return { width: across(0), length: across(2) };
  };
  return {
    id: model.id, placement: 'object',
    ...(needsGlb(model) ? { model: Object.fromEntries(levelsOf(model).map((level) => [level, `models/${glbName(model.id, level)}`])) } : {}),
    source: model.source, surface,
    get footprint() { return footprint ??= measure(); },
    get boxes() { return boxes ??= solidBoxes(model); },
    ...(model.includes ? { includes: model.includes } : {}), ...(stretch ? { stretch } : {}), ...(bends ? { bends } : {}),
  };
}

const kinds: PropKind[] = [
  { id: 'kartTrack', placement: 'road', source: OWN, surface: 'asphalt', road: { width: 8, thickness: 0.5 } },
  { id: 'pitLane', placement: 'road', source: OWN, surface: 'asphalt', road: { width: 5, thickness: 0.3 } },
  { id: 'footpath', placement: 'road', source: OWN, surface: 'concrete', road: { width: 2.5, thickness: 0.3 } },
];
const library = new Map<string, Model>();

/**
 * The catalogue: the road kinds, and the models added so far that can be placed (docs/MODELS.md). The
 * game adds those its maps use, as it loads them (docs/CONTENT_RELEASES.md); importing
 * model/models.ts adds every built-in one, for the tools and tests.
 */
export const PROPS: readonly PropKind[] = kinds;

/** Adds models to the catalogue, or puts them in the place of the ones with their ids. */
export function addModels(models: readonly Model[]): readonly Model[] {
  for (const model of models) {
    library.set(model.id, model);
    const kind = modelKind(model), at = kinds.findIndex((k) => k.id === model.id);
    if (at >= 0) kinds.splice(at, 1);
    if (kind) kinds.push(kind);
  }
  return models;
}
/** Takes a model out of the catalogue: its file was deleted. */
export function removeModel(id: string): void {
  if (!library.delete(id)) return;
  const at = kinds.findIndex((k) => k.id === id);
  if (at >= 0) kinds.splice(at, 1);
}
export const findModel = (id: string) => library.get(id);

export const findProp = (id: string, catalogue: readonly PropKind[] = PROPS) => catalogue.find((k) => k.id === id);

/** Every credit an outside model needs, once each, for the credits screen. */
export const propCredits = (catalogue: readonly PropKind[] = PROPS): string[] =>
  [...new Set(catalogue.flatMap(sourcesOf).filter((s) => needsCredit(s.licence) && s.credit).map((s) => s.credit as string))];

/** Problems with a catalogue: unknown or missing licences and credits, bad boxes, ids used twice. */
export function catalogueProblems(catalogue: readonly PropKind[] = PROPS): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const k of catalogue) {
    if (ids.has(k.id)) problems.push(`${k.id}: id used twice`);
    ids.add(k.id);
    for (const s of sourcesOf(k)) {
      if (!MODEL_LICENCES.includes(s.licence)) problems.push(`${k.id}: licence ${String(s.licence)}`);
      if ((s.origin === 'own') !== (s.licence === 'own')) problems.push(`${k.id}: only our own models have the licence own`);
      if (s.origin !== 'own' && (!s.author || !s.url?.startsWith('https://'))) problems.push(`${k.id}: an outside model needs its author and page`);
      if (needsCredit(s.licence) && !s.credit) problems.push(`${k.id}: ${s.licence} needs a credit`);
    }
    if (k.placement === 'road') {
      if (!k.road || !(k.road.width > 0) || !(k.road.thickness > 0)) problems.push(`${k.id}: a road needs a width and a thickness`);
      if (k.boxes || k.model) problems.push(`${k.id}: a road's boxes and look come from its centreline`);
    } else {
      if (!k.footprint || !(k.footprint.width > 0) || !(k.footprint.length > 0)) problems.push(`${k.id}: footprint`);
      if (!k.boxes?.length) problems.push(`${k.id}: no collision boxes`);
      for (const b of k.boxes ?? []) if (!b.size.every((v) => v > 0)) problems.push(`${k.id}: a box with no size`);
      if ((k.stretch || k.bends) && k.boxes?.some((b) => b.heading || b.pitch || b.roll)) problems.push(`${k.id}: a stretched or bent kind's boxes cannot be turned`);
      if (k.bends && k.model) problems.push(`${k.id}: a model with pieces from outside cannot bend`);
    }
  }
  return problems;
}

/** A prop placed on a map. */
export interface MapObject {
  /** Stable within the file, e.g. 'o12'. */
  id: string;
  /** A catalogue id of an object kind. */
  kind: string;
  /** World metres: the middle of its base, y absolute (on the ground, a deck or a roof). */
  position: Vec3;
  /** rad, 0 = its front to +z (north), positive turns towards +x, as a gate's. */
  heading: number;
  /** rad, as Structure's: positive raises its front; then roll, positive moves its top towards its right. */
  pitch?: number;
  roll?: number;
  /** One number, or [x, y, z] for kinds that stretch. Default 1. */
  scale?: number | Vec3;
  /**
   * rad: how much it turns from its back to its front, to the right for a positive one, for kinds that
   * bend (model/bend.ts). Its length stays; position and heading are its middle's.
   */
  bend?: number;
}

export const scaleOf = (o: Pick<MapObject, 'scale'>): Vec3 => (typeof o.scale === 'number' ? [o.scale, o.scale, o.scale] : o.scale ?? [1, 1, 1]);

/** A point of a road's centreline. */
export interface RoadPoint {
  /** World metres, y absolute: the top of the road's surface at its middle. */
  position: Vec3;
  /** Tilt across the road, rad: positive lowers its right edge (seen driving on), as for a right-hand bend. */
  bank?: number;
  /** The road's width here, if not the piece's. */
  width?: number;
}

/** A road piece: a karting track, a pit lane, a path. Driven from its first point to its last. */
export interface RoadPiece {
  id: string;
  /** A catalogue id of a road kind. */
  kind: string;
  points: RoadPoint[];
  /** A loop: the last point joins the first. */
  closed?: boolean;
  /** Its width, if not the kind's. */
  width?: number;
}

/** A map's objects file, `packages/core/src/data/maps/<map>/objects.json`. */
export interface MapObjects {
  version: number;
  /** FieldMap.id. */
  map: string;
  objects: MapObject[];
  roads: RoadPiece[];
  /** The map's own buildings taken away, left out when there are none (buildings.ts, takeAway). */
  removed?: RemovedBuilding[];
}

/**
 * A building of the map's own that is not there any more: the one standing over this point, which
 * was the middle of its footprint. A place built again has its buildings in another order, and
 * a little moved: the point still finds it.
 */
export interface RemovedBuilding {
  id: string;
  kind: BuildingKind;
  position: Vec3;
}

/** The steepest a road may climb or bank, rad. */
export const ROAD_MAX_SLOPE = Math.PI / 4;
/** The sharpest a road may turn at one point, rad: a tighter bend takes more points. */
export const ROAD_MAX_TURN = Math.PI / 2;
/** The least distance between two points of a road, m. */
export const ROAD_MIN_STEP = 0.5;

export class ObjectsError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid objects file: ${problems.join('; ')}`);
    this.problems = problems;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNumber);

/**
 * An objects file from JSON (a built-in file, the map editor), checked against the catalogue:
 * throws ObjectsError listing every problem.
 */
export function parseMapObjects(json: unknown, catalogue: readonly PropKind[] = PROPS): MapObjects {
  const problems: string[] = [];
  const fail = (p: string) => { problems.push(p); };
  if (!isObject(json)) throw new ObjectsError(['not an object']);
  if (json.version !== OBJECTS_VERSION) fail(`version ${String(json.version)} (expected ${OBJECTS_VERSION})`);
  if (typeof json.map !== 'string' || !json.map) fail('map');
  const ids = new Set<string>();
  const newId = (id: unknown, where: string): id is string => {
    if (typeof id !== 'string' || !id) { fail(`${where}.id`); return false; }
    if (ids.has(id)) fail(`${where}: id ${id} used twice`);
    ids.add(id);
    return true;
  };

  const objects: MapObject[] = [];
  const objectList: unknown = json.objects ?? [];
  if (!Array.isArray(objectList)) fail('objects');
  else objectList.forEach((o: unknown, i: number) => {
    const where = `objects[${i}]`;
    if (!isObject(o)) return fail(where);
    if (!newId(o.id, where)) return;
    const kind = typeof o.kind === 'string' ? findProp(o.kind, catalogue) : undefined;
    if (!kind) fail(`${o.id}.kind ${String(o.kind)}`);
    else if (kind.placement !== 'object') fail(`${o.id}.kind: ${kind.id} is a road`);
    if (!isVec3(o.position)) fail(`${o.id}.position`);
    if (!isNumber(o.heading)) fail(`${o.id}.heading`);
    for (const k of ['pitch', 'roll'] as const) if (o[k] !== undefined && !isNumber(o[k])) fail(`${o.id}.${k}`);
    const scale = o.scale;
    if (scale !== undefined) {
      if (isNumber(scale)) { if (scale <= 0) fail(`${o.id}.scale`); }
      else if (!isVec3(scale) || !scale.every((v) => v > 0)) fail(`${o.id}.scale`);
      else if (kind && !kind.stretch && !(scale[0] === scale[1] && scale[1] === scale[2])) fail(`${o.id}.scale: ${kind.id} does not stretch`);
    }
    if (o.bend !== undefined) {
      if (!isNumber(o.bend)) fail(`${o.id}.bend`);
      else if (kind && o.bend && !kind.bends) fail(`${o.id}.bend: ${kind.id} does not bend`);
      else if (kind?.footprint) {
        const [sx, , sz] = scaleOf({ scale: scale as MapObject['scale'] });
        if (!canBend(kind.footprint.width * sx, kind.footprint.length * sz, o.bend)) fail(`${o.id}.bend: too tight for its width`);
      }
    }
    objects.push({
      id: o.id, kind: o.kind as string, position: o.position as Vec3, heading: o.heading as number,
      ...(isNumber(o.pitch) && o.pitch ? { pitch: o.pitch } : {}),
      ...(isNumber(o.roll) && o.roll ? { roll: o.roll } : {}),
      ...(scale !== undefined && scale !== 1 ? { scale: scale as number | Vec3 } : {}),
      ...(isNumber(o.bend) && o.bend ? { bend: o.bend } : {}),
    });
  });

  const roads: RoadPiece[] = [];
  const roadList: unknown = json.roads ?? [];
  if (!Array.isArray(roadList)) fail('roads');
  else roadList.forEach((r: unknown, i: number) => {
    const where = `roads[${i}]`;
    if (!isObject(r)) return fail(where);
    if (!newId(r.id, where)) return;
    const kind = typeof r.kind === 'string' ? findProp(r.kind, catalogue) : undefined;
    if (!kind) fail(`${r.id}.kind ${String(r.kind)}`);
    else if (kind.placement !== 'road') fail(`${r.id}.kind: ${kind.id} is not a road`);
    if (r.closed !== undefined && typeof r.closed !== 'boolean') fail(`${r.id}.closed`);
    if (r.width !== undefined && !(isNumber(r.width) && r.width > 0)) fail(`${r.id}.width`);
    const points: RoadPoint[] = [];
    if (!Array.isArray(r.points)) return fail(`${r.id}.points`);
    r.points.forEach((p: unknown, j: number) => {
      const at = `${String(r.id)}.points[${j}]`;
      if (!isObject(p) || !isVec3(p.position)) return fail(at);
      if (p.bank !== undefined && !(isNumber(p.bank) && Math.abs(p.bank) <= ROAD_MAX_SLOPE)) fail(`${at}.bank`);
      if (p.width !== undefined && !(isNumber(p.width) && p.width > 0)) fail(`${at}.width`);
      points.push({
        position: p.position,
        ...(isNumber(p.bank) && p.bank ? { bank: p.bank } : {}),
        ...(isNumber(p.width) ? { width: p.width } : {}),
      });
    });
    const piece: RoadPiece = {
      id: r.id, kind: r.kind as string, points,
      ...(r.closed === true ? { closed: true } : {}), ...(isNumber(r.width) ? { width: r.width } : {}),
    };
    if (points.length < (piece.closed ? 3 : 2)) fail(`${r.id}.points: ${piece.closed ? 'a loop needs three or more' : 'two or more'}`);
    else if (points.length === r.points.length) for (const p of roadProblems(piece)) fail(`${r.id}: ${p}`);
    roads.push(piece);
  });

  const removed: RemovedBuilding[] = [];
  const removedList: unknown = json.removed ?? [];
  if (!Array.isArray(removedList)) fail('removed');
  else removedList.forEach((b: unknown, i: number) => {
    const where = `removed[${i}]`;
    if (!isObject(b)) return fail(where);
    if (!newId(b.id, where)) return;
    if (!isBuildingKind(b.kind)) return fail(`${b.id}.kind ${String(b.kind)}`);
    if (!isVec3(b.position)) return fail(`${b.id}.position`);
    removed.push({ id: b.id, kind: b.kind, position: b.position });
  });

  if (problems.length) throw new ObjectsError(problems);
  return { version: OBJECTS_VERSION, map: json.map as string, objects, roads, ...(removed.length ? { removed } : {}) };
}

/**
 * A collision box in world axes, shaped as a Structure (without its kind): x, z the middle of
 * its footprint, top and bottom absolute, turned as world.ts turns boxes. Its prop kind and
 * the object or road it belongs to say what it is.
 */
export interface ObjectBox {
  prop: string;
  /** The MapObject's or RoadPiece's id. */
  of: string;
  x: number;
  z: number;
  width: number;
  length: number;
  top: number;
  bottom: number;
  heading?: number;
  pitch?: number;
  roll?: number;
  shape?: SolidShape;
  surface: SurfaceKind;
}

function box(prop: string, of: string, middle: Vec3, size: Vec3, a: Axes, surface: SurfaceKind, shape?: SolidShape): ObjectBox {
  const { heading, pitch, roll } = anglesOf(a);
  return {
    prop, of, x: middle[0], z: middle[2], width: size[0], length: size[2],
    top: middle[1] + size[1] / 2, bottom: middle[1] - size[1] / 2,
    ...(heading ? { heading } : {}), ...(pitch ? { pitch } : {}), ...(roll ? { roll } : {}),
    ...(shape ? { shape } : {}), surface,
  };
}

/** One placed object's collision boxes in world axes. */
export function objectBoxesOf(o: MapObject, kind: PropKind): ObjectBox[] {
  const s = scaleOf(o);
  const turn = axesOf(o.heading, o.pitch, o.roll);
  const sized = (kind.boxes ?? []).map((b): PropBox =>
    ({ ...b, at: [b.at[0] * s[0], b.at[1] * s[1], b.at[2] * s[2]], size: [b.size[0] * s[0], b.size[1] * s[1], b.size[2] * s[2]], ...(b.shape ? { shape: scaledShape(b.shape, s) } : {}) }));
  return (o.bend && kind.footprint ? bendBoxes(sized, kind.footprint.length * s[2], o.bend) : sized).map((b) => {
    const off = applyAxes(turn, b.at);
    const own = axesOf(b.heading, b.pitch, b.roll);
    const axes: Axes = [applyAxes(turn, own[0]), applyAxes(turn, own[1]), applyAxes(turn, own[2])];
    return box(kind.id, o.id, [o.position[0] + off[0], o.position[1] + off[1], o.position[2] + off[2]],
      b.size, axes, b.surface ?? kind.surface, b.shape);
  });
}

// --- Roads.
//
// A road's surface is one shape shared by its look and its collision: the ribbon. At each
// centreline point it has a left and a right edge (roadEdges), mitred at a turn so the road
// keeps its width round a bend, and banked. Between two points the edges run straight, so the
// width and the bank change evenly. roadSurface gives the rows the renderer draws its mesh
// through (more of them where the bank changes, which twists the ribbon), and roadBoxes the
// collision boxes, cut until each stays within ROAD_TOLERANCE of that same ribbon.

/** One straight stretch of a road, from a point to the next: its direction and tilt. */
export interface RoadSegment {
  from: Vec3;
  to: Vec3;
  /** Along the ground, m. */
  run: number;
  /** As a Structure's, rad: heading from +z towards +x, pitch raising its far end. */
  heading: number;
  pitch: number;
}

const widthAt = (piece: RoadPiece, kind: PropKind | undefined, i: number) =>
  piece.points[i].width ?? piece.width ?? kind?.road?.width ?? 1;

/** The road's straight stretches, first to last (and back to the first on a loop). */
export function roadSegments(piece: RoadPiece): RoadSegment[] {
  const n = piece.points.length, count = piece.closed ? n : n - 1;
  const out: RoadSegment[] = [];
  for (let i = 0; i < count; i++) {
    const from = piece.points[i].position, to = piece.points[(i + 1) % n].position;
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    const run = Math.hypot(dx, dz);
    out.push({ from, to, run, heading: Math.atan2(dx, dz), pitch: Math.atan2(dy, run) });
  }
  return out;
}

/** a - b as a turn, in -PI..PI. */
const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** What is wrong with a road's shape: points too close, too steep, too sharp a turn. */
export function roadProblems(piece: RoadPiece): string[] {
  const problems: string[] = [];
  const segments = roadSegments(piece);
  segments.forEach((s, i) => {
    if (Math.hypot(s.run, s.to[1] - s.from[1]) < ROAD_MIN_STEP) problems.push(`points ${i} and ${(i + 1) % piece.points.length} are closer than ${ROAD_MIN_STEP} m`);
    else if (Math.abs(s.pitch) > ROAD_MAX_SLOPE + 1e-9) problems.push(`steeper than 45° after point ${i}`);
  });
  for (let i = 1; i < segments.length + (piece.closed ? 1 : 0); i++) {
    const a = segments[i - 1], b = segments[i % segments.length];
    if (a.run > 0 && b.run > 0 && Math.abs(turnBetween(b.heading, a.heading)) > ROAD_MAX_TURN + 1e-9) problems.push(`turns too sharply at point ${i % piece.points.length}`);
  }
  return problems;
}

/**
 * The road's edges at each centreline point, banked (the right edge lower for a positive
 * bank) and mitred: at a turn they lie along the line halfway between the two stretches, far
 * enough out that the road keeps its width on both. The corners of the ribbon.
 */
export function roadEdges(piece: RoadPiece, kind?: PropKind): { left: Vec3[]; right: Vec3[] } {
  const segments = roadSegments(piece);
  const n = piece.points.length;
  const left: Vec3[] = [], right: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const before = i > 0 ? segments[i - 1] : piece.closed ? segments[segments.length - 1] : undefined;
    const after = i < segments.length ? segments[i] : undefined;
    const ha = before?.heading ?? after?.heading ?? 0, hb = after?.heading ?? ha;
    const turn = turnBetween(hb, ha);
    const heading = ha + turn / 2;
    const half = widthAt(piece, kind, i) / 2, bank = piece.points[i].bank ?? 0;
    const p = piece.points[i].position;
    // Its right, level: +x when heading north. Out along the mitre: wider by 1 / cos(turn / 2).
    const rx = Math.cos(heading), rz = -Math.sin(heading);
    const across = (half * Math.cos(bank)) / Math.cos(turn / 2), drop = half * Math.sin(bank);
    right.push([p[0] + rx * across, p[1] - drop, p[2] + rz * across]);
    left.push([p[0] - rx * across, p[1] + drop, p[2] - rz * across]);
  }
  return { left, right };
}

/** How far a road's collision boxes may stray from its ribbon, m: up, down or sideways. */
export const ROAD_TOLERANCE = 0.05;
/** How many times a stretch may be cut in half, for its rows or its boxes. */
const MAX_CUTS = 12;

/** A row across the ribbon: its left and right edge. */
export interface RoadRow { left: Vec3; right: Vec3 }

const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const crossV = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** How far a quad's last corner is from the plane through its other three: its twist. */
function twistOf(a: RoadRow, b: RoadRow): number {
  const n = crossV(sub(a.right, a.left), sub(b.right, a.left));
  const l = len(n);
  return l < 1e-12 ? 0 : Math.abs(dot(sub(b.left, a.left), n)) / l;
}

/**
 * The ribbon, one list of rows per stretch (its first row at the stretch's start point, its
 * last at its end point): the drawn surface is two triangles between each two rows, and the
 * renderer's mesh runs through them. A stretch whose bank changes is twisted, so it gets rows
 * in between, close enough that the triangles stay within ROAD_TOLERANCE of it.
 */
export function roadSurface(piece: RoadPiece, kind?: PropKind): RoadRow[][] {
  const { left, right } = roadEdges(piece, kind);
  const n = piece.points.length, count = piece.closed ? n : n - 1;
  const out: RoadRow[][] = [];
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % n;
    const row = (t: number): RoadRow => ({ left: lerp3(left[i], left[j], t), right: lerp3(right[i], right[j], t) });
    const list: RoadRow[] = [row(0)];
    const cut = (t0: number, t1: number, depth: number) => {
      if (depth < MAX_CUTS && twistOf(row(t0), row(t1)) > ROAD_TOLERANCE / 2) {
        cut(t0, (t0 + t1) / 2, depth + 1);
        cut((t0 + t1) / 2, t1, depth + 1);
      } else list.push(row(t1));
    };
    cut(0, 1, 0);
    out.push(list);
  }
  return out;
}

type Triangle = [Vec3, Vec3, Vec3];

/** The ribbon as triangles, as drawn. */
const ribbonTriangles = (surface: RoadRow[][]): Triangle[] => surface.flatMap((rows) =>
  rows.slice(1).flatMap((q, k): Triangle[] => { const p = rows[k]; return [[p.left, p.right, q.right], [p.left, q.right, q.left]]; }));

/** Where x, z is in a triangle seen from above: its height there, or undefined. */
function heightIn(t: Triangle, x: number, z: number): number | undefined {
  const [a, b, c] = t;
  const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  if (Math.abs(d) < 1e-12) return undefined;
  const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
  const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
  const e = -1e-9;
  return u >= e && v >= e && u + v <= 1 - e ? u * a[1] + v * b[1] + (1 - u - v) * c[1] : undefined;
}

/** The drawn road's height at x, z: the one nearest to y, as a road can cross itself; undefined off the road. */
export function roadHeights(piece: RoadPiece, kind?: PropKind): (x: number, z: number, y: number) => number | undefined {
  const all = ribbonTriangles(roadSurface(piece, kind)).map((t) => ({
    t, x0: Math.min(...t.map((p) => p[0])), x1: Math.max(...t.map((p) => p[0])), z0: Math.min(...t.map((p) => p[2])), z1: Math.max(...t.map((p) => p[2])),
  }));
  return (x, z, y) => {
    let best: number | undefined;
    for (const { t, x0, x1, z0, z1 } of all) {
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      const h = heightIn(t, x, z);
      if (h !== undefined && (best === undefined || Math.abs(h - y) < Math.abs(best - y))) best = h;
    }
    return best;
  };
}

/** How far x, z is from a triangle seen from above, m (0 inside it). */
function distanceTo(t: Triangle, x: number, z: number): number {
  if (heightIn(t, x, z) !== undefined) return 0;
  let least = Infinity;
  for (let i = 0; i < 3; i++) {
    const p = t[i], q = t[(i + 1) % 3];
    const dx = q[0] - p[0], dz = q[2] - p[2], l2 = dx * dx + dz * dz;
    const s = l2 > 0 ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[2]) * dz) / l2)) : 0;
    least = Math.min(least, Math.hypot(x - p[0] - dx * s, z - p[2] - dz * s));
  }
  return least;
}

/** The heights of a set of triangles above x, z, highest first, within a centimetre counted once. */
function heightsAt(triangles: readonly Triangle[], x: number, z: number): number[] {
  const hs = triangles.map((t) => heightIn(t, x, z)).filter((h): h is number => h !== undefined).sort((a, b) => b - a);
  return hs.filter((h, i) => i === 0 || hs[i - 1] - h > 0.01);
}

/** The heights of the ribbon itself above x, z, as drawn, highest first: for the builder and the tests. */
export function roadSurfaceAt(piece: RoadPiece, kind?: PropKind): (x: number, z: number) => number[] {
  const triangles = ribbonTriangles(roadSurface(piece, kind));
  return (x, z) => heightsAt(triangles, x, z);
}

/**
 * A road's collision boxes. Each stretch is cut into pieces, and each piece gets the box that
 * just holds its part of the ribbon: at a mitred end that box reaches into the next stretch's
 * ribbon, which is how a bend closes with no gap. A piece is cut again until its box's top keeps
 * within ROAD_TOLERANCE of the drawn ribbon everywhere and reaches no farther than that past its
 * edges, so there is no solid road where none is drawn and no hole where it is. Each box is as
 * thick as the road, so a stretch up on a deck is open below.
 *
 * A box may lie along the stretch or along either of its edges: where the width changes, a
 * half lying along its own edge follows it exactly, so a widening stretch needs two boxes, not
 * one every metre. A piece that strays is cut in half along the stretch, or across it when
 * that leaves the halves straying less.
 */
export function roadBoxes(piece: RoadPiece, kind: PropKind): ObjectBox[] {
  const thickness = kind.road?.thickness ?? 0.3;
  const surface = roadSurface(piece, kind);
  const triangles = ribbonTriangles(surface);
  const near = triangleGrid(triangles);
  const out: ObjectBox[] = [];
  const n = piece.points.length;
  surface.forEach((rows, i) => {
    const p0 = piece.points[i].position, p1 = piece.points[(i + 1) % n].position;
    const own = ribbonTriangles([rows]);
    const d = unit([p1[0] - p0[0], 0, p1[2] - p0[2]]);
    const slope = (p1[1] - p0[1]) / Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
    const station = (v: Vec3) => dot(sub(v, p0), d);
    const corners = rows.flatMap((r) => [r.left, r.right]);
    const s0 = Math.min(...corners.map(station)), s1 = Math.max(...corners.map(station));
    const right: Vec3 = [d[2], 0, -d[0]];
    const across = (v: Vec3) => dot(sub(v, p0), right);
    // The ways a box may lie: along the stretch, or along its left or right edge, each with
    // its own climb.
    const lineOf = (a: Vec3, b: Vec3): Line | undefined => {
      const run = Math.hypot(b[0] - a[0], b[2] - a[2]);
      return run > 1e-9 ? { d: unit([b[0] - a[0], 0, b[2] - a[2]]), slope: (b[1] - a[1]) / run } : undefined;
    };
    const first = rows[0], last = rows[rows.length - 1];
    const lines: Line[] = [{ d, slope }];
    for (const edge of [lineOf(first.left, last.left), lineOf(first.right, last.right)]) {
      if (edge && !lines.some((l) => Math.abs(dot(l.d, edge.d) - 1) < 1e-9 && Math.abs(l.slope - edge.slope) < 1e-9)) lines.push(edge);
    }
    /** A part of the stretch: between stations a and b along it, and h0 and h1 across it. */
    type Part = [number, number, number, number];
    /** The stretch's ribbon in a part: its triangles cut to it, as corners. */
    const partCorners = ([a, b, h0, h1]: Part): Vec3[] => {
      const pts: Vec3[] = [];
      for (const t of own) {
        let poly: Vec3[] = [...t];
        for (const [measure, limit, keep] of [[station, a, 1], [station, b, -1], [across, h0, 1], [across, h1, -1]] as const) {
          if (!Number.isFinite(limit)) continue;
          const next: Vec3[] = [];
          poly.forEach((p, k) => {
            const q = poly[(k + 1) % poly.length];
            const dp = (measure(p) - limit) * keep, dq = (measure(q) - limit) * keep;
            if (dp >= 0) next.push(p);
            if ((dp >= 0) !== (dq >= 0)) next.push(lerp3(p, q, dp / (dp - dq)));
          });
          poly = next;
        }
        pts.push(...poly);
      }
      return pts;
    };
    /** The box that holds these points lying along a line, and how far it strays from the ribbon. */
    const fit = (pts: Vec3[], line: Line) => {
      const ld = line.d, lslope = line.slope;
      const lright: Vec3 = [ld[2], 0, -ld[0]];
      // Its top: climbing as the line does, banked as best fits the ribbon in this part.
      const hs = pts.map((p) => dot(sub(p, p0), lright)), ss = pts.map((p) => dot(sub(p, p0), ld));
      const ys = pts.map((p, k) => p[1] - p0[1] - lslope * ss[k]);
      const mh = hs.reduce((t, h) => t + h, 0) / hs.length, my = ys.reduce((t, y) => t + y, 0) / ys.length;
      const shh = hs.reduce((t, h) => t + (h - mh) ** 2, 0);
      const bank = shh > 1e-9 ? hs.reduce((t, h, k) => t + (h - mh) * (ys[k] - my), 0) / shh : 0;
      const ez = unit([ld[0], lslope, ld[2]]);
      const ex = unit(sub([lright[0], bank, lright[2]], [ez[0] * bank * ez[1], ez[1] * bank * ez[1], ez[2] * bank * ez[1]]));
      const ey = crossV(ez, ex);
      const ms = ss.reduce((t, v) => t + v, 0) / ss.length;
      const centre: Vec3 = [p0[0] + ld[0] * ms + lright[0] * mh, p0[1] + lslope * ms + my, p0[2] + ld[2] * ms + lright[2] * mh];
      const xs = pts.map((p) => dot(sub(p, centre), ex)), zs = pts.map((p) => dot(sub(p, centre), ez));
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      // How far it strays: points of its top off the ribbon, or above or below it. Its top is
      // checked on a grid and at every corner of the ribbon's triangles under it.
      let worst = 0;
      for (const p of pts) worst = Math.max(worst, Math.abs(dot(sub(p, centre), ey)));
      const middle: Vec3 = [0, 1, 2].map((k) => centre[k] + ex[k] * (x0 + x1) / 2 + ez[k] * (z0 + z1) / 2 - ey[k] * thickness / 2) as Vec3;
      const made = { worst, box: box(kind.id, piece.id, middle, [x1 - x0 + JOINT_OVERLAP, thickness, z1 - z0 + JOINT_OVERLAP], [ex, ey, ez], kind.surface) };
      // Its own corners already stray: it is cut anyway, so the rest need not be measured.
      if (worst > ROAD_TOLERANCE) return made;
      const planeAt = (x: number, z: number) => centre[1] - (ey[0] * (x - centre[0]) + ey[2] * (z - centre[2])) / ey[1];
      // Only the ribbon near this part counts: its top seen from above, a little wider.
      const reach = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([u, v]) => [centre[0] + ex[0] * u + ez[0] * v, centre[2] + ex[2] * u + ez[2] * v]);
      const lo = [Math.min(...reach.map((r) => r[0])) - 1, Math.min(...reach.map((r) => r[1])) - 1];
      const hi = [Math.max(...reach.map((r) => r[0])) + 1, Math.max(...reach.map((r) => r[1])) + 1];
      const nearby = near(lo, hi);
      const check = (x: number, z: number) => {
        const heights = heightsAt(nearby, x, z);
        if (heights.length) {
          const y = planeAt(x, z);
          worst = Math.max(worst, Math.min(...heights.map((h) => Math.abs(h - y))));
          return;
        }
        // Off the ribbon: how far, though only while it could still be the worst.
        let off = 1;
        for (const t of nearby) {
          off = Math.min(off, distanceTo(t, x, z));
          if (off <= worst) return;
        }
        worst = Math.max(worst, off);
      };
      for (let gu = 0; gu <= 4; gu++) for (let gv = 0; gv <= 4; gv++) {
        const u = x0 + ((x1 - x0) * gu) / 4, v = z0 + ((z1 - z0) * gv) / 4;
        check(centre[0] + ex[0] * u + ez[0] * v, centre[2] + ex[2] * u + ez[2] * v);
      }
      for (const p of new Set(nearby.flat())) {
        if (p[0] < lo[0] || p[0] > hi[0] || p[2] < lo[1] || p[2] > hi[1]) continue;
        const w: Vec3 = [p[0], planeAt(p[0], p[2]), p[2]];
        const u = dot(sub(w, centre), ex), v = dot(sub(w, centre), ez);
        if (u > x0 && u < x1 && v > z0 && v < z1) check(p[0], p[2]);
      }
      return { ...made, worst };
    };
    /** A part's best box: the first way to lie that keeps within the tolerance, else the one that strays least. */
    const boxFor = (part: Part) => {
      const pts = partCorners(part);
      if (pts.length < 3) return undefined;
      const hs = pts.map(across);
      let best: ReturnType<typeof fit> | undefined;
      for (const line of lines) {
        const made = fit(pts, line);
        if (!best || made.worst < best.worst) best = made;
        if (best.worst <= ROAD_TOLERANCE) break;
      }
      return { ...(best as ReturnType<typeof fit>), hMin: Math.min(...hs), hMax: Math.max(...hs) };
    };
    type Made = NonNullable<ReturnType<typeof boxFor>>;
    const strays = (halves: [Part, Made | undefined][]) => Math.max(0, ...halves.map(([, m]) => m?.worst ?? 0));
    // Cut a part that strays in half: along the stretch, unless those halves still stray and
    // cutting across leaves them straying less.
    const cut = (part: Part, made: Made | undefined, depth: number) => {
      if (!made) return;
      if (made.worst <= ROAD_TOLERANCE || depth >= MAX_CUTS) { out.push(made.box); return; }
      const [a, b, h0, h1] = part;
      const m = (a + b) / 2, h = (made.hMin + made.hMax) / 2;
      const along = ([[a, m, h0, h1], [m, b, h0, h1]] as Part[]).map((p): [Part, Made | undefined] => [p, boxFor(p)]);
      let halves = along;
      if (strays(along) > ROAD_TOLERANCE && made.hMax - made.hMin > 2 * ROAD_TOLERANCE) {
        const acrossHalves = ([[a, b, h0, h], [a, b, h, h1]] as Part[]).map((p): [Part, Made | undefined] => [p, boxFor(p)]);
        if (strays(acrossHalves) < strays(along)) halves = acrossHalves;
      }
      for (const [p, m2] of halves) cut(p, m2, depth + 1);
    };
    const whole: Part = [s0, s1, -Infinity, Infinity];
    cut(whole, boxFor(whole), 0);
  });
  return out;
}

/** A way a road box may lie: its direction seen from above, and how it climbs along it. */
interface Line { d: Vec3; slope: number }

/** The triangles whose extent seen from above meets a rectangle, found through a grid of cells. */
function triangleGrid(triangles: readonly Triangle[], cell = 4): (lo: number[], hi: number[]) => Triangle[] {
  const cells = new Map<string, number[]>();
  const bounds = triangles.map((t) => [Math.min(t[0][0], t[1][0], t[2][0]), Math.min(t[0][2], t[1][2], t[2][2]), Math.max(t[0][0], t[1][0], t[2][0]), Math.max(t[0][2], t[1][2], t[2][2])]);
  bounds.forEach(([x0, z0, x1, z1], k) => {
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) {
      for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) {
        const key = `${i},${j}`;
        const list = cells.get(key);
        if (list) list.push(k); else cells.set(key, [k]);
      }
    }
  });
  return (lo, hi) => {
    const found = new Set<number>();
    for (let i = Math.floor(lo[0] / cell); i <= Math.floor(hi[0] / cell); i++) {
      for (let j = Math.floor(lo[1] / cell); j <= Math.floor(hi[1] / cell); j++) {
        for (const k of cells.get(`${i},${j}`) ?? []) {
          const b = bounds[k];
          if (b[0] <= hi[0] && b[2] >= lo[0] && b[1] <= hi[1] && b[3] >= lo[1]) found.add(k);
        }
      }
    }
    return [...found].sort((p, q) => p - q).map((k) => triangles[k]);
  };
}

/** How far road boxes overlap their neighbours along the road, m: no seam to slip through. */
const JOINT_OVERLAP = 0.01;

/** Boxes worked out before, by the object or road: a new one is made for each edit, so they never change. */
const knownBoxes = new WeakMap<MapObject | RoadPiece, { kind: PropKind; boxes: readonly ObjectBox[] }>();
function boxesOf<T extends MapObject | RoadPiece>(piece: T, kind: PropKind, make: (piece: T, kind: PropKind) => ObjectBox[]) {
  let known = knownBoxes.get(piece);
  if (known?.kind !== kind) knownBoxes.set(piece, known = { kind, boxes: make(piece, kind) });
  return known.boxes;
}

/**
 * Every collision box of a map's objects and roads, in world axes. A piece's are kept with it: the
 * track builder asks at each move of the pointer, and a circuit's roads take tens of milliseconds.
 */
export function objectBoxes(file: MapObjects, catalogue: readonly PropKind[] = PROPS): ObjectBox[] {
  const out: ObjectBox[] = [];
  for (const o of file.objects) {
    const kind = findProp(o.kind, catalogue);
    if (kind) for (const b of boxesOf(o, kind, objectBoxesOf)) out.push(b);
  }
  for (const r of file.roads) {
    const kind = findProp(r.kind, catalogue);
    if (kind) for (const b of boxesOf(r, kind, roadBoxes)) out.push(b);
  }
  return out;
}

/**
 * A box as a Structure, for the physics (fieldWorld's structures to stand on, or its solids).
 * Its kind is 'building' only because Structure needs one, as gates' boxes do: the renderer
 * draws props from the catalogue, never from these.
 */
export const boxStructure = (b: ObjectBox): Structure => {
  const { prop: _prop, of: _of, ...rest } = b;
  return { kind: 'building', ...rest };
};

/** Where a vertical line through x, z is inside the box: [bottom, top], or undefined if it misses. */
export function boxSpanAt(b: ObjectBox, x: number, z: number): [number, number] | undefined {
  const a = axesOf(b.heading, b.pitch, b.roll);
  const half: Vec3 = [b.width / 2, (b.top - b.bottom) / 2, b.length / 2];
  const cy = (b.top + b.bottom) / 2;
  const dx = x - b.x, dz = z - b.z;
  if (b.shape) {
    const along = (v: Vec3) => a.map((axis) => dot(v, axis)) as Vec3;
    return lineThrough(b.shape, half, along([dx, 0, dz]), along([0, 1, 0])) ? [cy + range.lo, cy + range.hi] : undefined; // a pipe with what is in it
  }
  let lo = -Infinity, hi = Infinity;
  for (let i = 0; i < 3; i++) {
    // The line (dx, k, dz) from the middle, along this axis: origin + k * up.
    const origin = dx * a[i][0] + dz * a[i][2], up = a[i][1];
    if (Math.abs(up) < 1e-12) {
      if (Math.abs(origin) >= half[i]) return undefined;
      continue;
    }
    const p = (-half[i] - origin) / up, q = (half[i] - origin) / up;
    lo = Math.max(lo, Math.min(p, q));
    hi = Math.min(hi, Math.max(p, q));
  }
  return hi > lo ? [cy + lo, cy + hi] : undefined;
}

/**
 * The levels a thing placed at x, z can stand on, besides the ground: the tops of the boxes
 * above it (a deck, a road, a roof), highest first, leaving out a top covered by another box
 * (a pillar's under the deck it holds up). Levels within a centimetre count once.
 */
export function levelsAt(boxes: readonly ObjectBox[], x: number, z: number): number[] {
  const spans = boxes.map((b) => boxSpanAt(b, x, z)).filter((s): s is [number, number] => s !== undefined);
  const covered = (y: number) => spans.some(([bottom, top]) => bottom <= y && y < top);
  const tops = spans.map((s) => s[1]).filter((t) => !covered(t + 0.01)).sort((a, b) => b - a);
  return tops.filter((t, i) => i === 0 || tops[i - 1] - t > 0.01);
}

/**
 * How much room there is above a point at height y: up to the underside of the lowest box
 * over it (a bridge's deck), m. Infinity: open sky. 0: the point is inside a box.
 */
export function headroomAt(boxes: readonly ObjectBox[], x: number, y: number, z: number): number {
  let room = Infinity;
  for (const b of boxes) {
    const span = boxSpanAt(b, x, z);
    if (!span) continue;
    if (span[0] <= y && y < span[1]) return 0;
    if (span[0] > y) room = Math.min(room, span[0] - y);
  }
  return room;
}
