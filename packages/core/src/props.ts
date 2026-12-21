// Map objects: the props catalogue and a map's objects file (docs/RACING.md, "Map editor").
// Everything here is data and maths: the kinds of prop (their models, where those came from,
// and their collision boxes) and the objects placed on a map, in 3D from the start. A road
// piece is a ribbon along a centreline whose points each have their own height and bank, so it
// can rise onto a deck and cross itself at another level; a deck is solid on its top and its
// underside and open below. Nothing here is drawn or put in the physics yet: the renderer and
// the world take the boxes from objectBoxes when a map starts using an objects file.
import type { Structure, SurfaceKind } from './map.ts';
import type { Vec3 } from './math.ts';

export const OBJECTS_VERSION = 1;

/**
 * Licences a model may have: our own, or one that allows a commercial game and changes
 * (RACING.md, "Requirements from Frank"). Never NC (non-commercial) or ND (no changes).
 */
export const PROP_LICENCES = ['own', 'CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0'] as const;
export type PropLicence = typeof PROP_LICENCES[number];
/** Licences that need a credit in the game's credits screen. */
export const needsCredit = (licence: PropLicence) => licence === 'CC-BY-3.0' || licence === 'CC-BY-4.0';

/** Where a kind's model came from: our Blender scripts or an outside source, checked before use. */
export interface PropSource {
  /** 'own': apps/tools/asset-pipeline/models/props.py. Else the site it came from. */
  origin: 'own' | 'kenney' | 'quaternius' | 'polyhaven' | 'polypizza' | 'sketchfab';
  licence: PropLicence;
  /** Outside models: who made it and the page it came from. */
  author?: string;
  url?: string;
  /** CC BY: the credit to show, as the licence asks (title, author, licence). */
  credit?: string;
}

/**
 * One collision box of a kind, in the kind's own frame: origin at the middle of its base on the
 * surface it stands on, x across (to its right), y up, z along (its front, heading 0 = north).
 * The physics only knows boxes (world.ts), so a bridge is a deck and railings.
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
   * glTF files under the web app's public folder, high and low detail. Road pieces have none:
   * their ribbon is built from the centreline. A file may not be made yet.
   */
  model?: { file: string; low: string };
  source: PropSource;
  /** What its top is made of. */
  surface: SurfaceKind;
  /** Objects: the ground it covers, width (x) and length (z), before scale. */
  footprint?: { width: number; length: number };
  /** Objects: its collision boxes. */
  boxes?: PropBox[];
  /** Objects: whether scale may differ per axis (only for kinds whose boxes are not turned). */
  stretch?: boolean;
  /** Roads: the ribbon. */
  road?: RoadSpec;
}

const OWN: PropSource = { origin: 'own', licence: 'own' };
const own = (id: string) => ({ file: `models/props/${id}.glb`, low: `models/props/${id}-low.glb` });

/** The footbridge's deck: its top above the base, and how thick it is. Clearance under it is the difference. */
export const FOOTBRIDGE = { deck: 5, thickness: 0.4, width: 3, length: 16, railing: 1.1 };

/**
 * The catalogue. The first kinds are the town's karting circuit (WEEK-2026-12-21.md): its
 * track, pit lane and paths, kerbs, tyre walls, and the footbridge with its pillars.
 */
export const PROPS: readonly PropKind[] = [
  { id: 'kartTrack', placement: 'road', source: OWN, surface: 'asphalt', road: { width: 8, thickness: 0.5 } },
  { id: 'pitLane', placement: 'road', source: OWN, surface: 'asphalt', road: { width: 5, thickness: 0.3 } },
  { id: 'footpath', placement: 'road', source: OWN, surface: 'concrete', road: { width: 2.5, thickness: 0.3 } },
  {
    // A red and white kerb section, laid along a road's edge (roadEdges).
    id: 'kerb', placement: 'object', model: own('kerb'), source: OWN, surface: 'concrete',
    footprint: { width: 0.4, length: 2 }, boxes: [{ at: [0, 0.04, 0], size: [0.4, 0.08, 2] }],
  },
  {
    // Kart tyres stacked three high, 2 m of wall.
    id: 'tyreWall', placement: 'object', model: own('tyreWall'), source: OWN, surface: 'concrete',
    footprint: { width: 0.6, length: 2 }, boxes: [{ at: [0, 0.35, 0], size: [0.6, 0.7, 2] }], stretch: true,
  },
  {
    // A deck with railings, open below; it stands on pillars (their own pieces).
    id: 'footbridge', placement: 'object', model: own('footbridge'), source: OWN, surface: 'concrete',
    footprint: { width: FOOTBRIDGE.width, length: FOOTBRIDGE.length },
    boxes: [
      { at: [0, FOOTBRIDGE.deck - FOOTBRIDGE.thickness / 2, 0], size: [FOOTBRIDGE.width, FOOTBRIDGE.thickness, FOOTBRIDGE.length] },
      ...[-1, 1].map((side): PropBox => ({
        at: [side * (FOOTBRIDGE.width / 2 - 0.05), FOOTBRIDGE.deck + FOOTBRIDGE.railing / 2, 0],
        size: [0.1, FOOTBRIDGE.railing, FOOTBRIDGE.length],
      })),
    ],
  },
  {
    // A square pillar, stretched to the height it holds up.
    id: 'pillar', placement: 'object', model: own('pillar'), source: OWN, surface: 'concrete',
    footprint: { width: 0.6, length: 0.6 },
    boxes: [{ at: [0, (FOOTBRIDGE.deck - FOOTBRIDGE.thickness) / 2, 0], size: [0.6, FOOTBRIDGE.deck - FOOTBRIDGE.thickness, 0.6] }],
    stretch: true,
  },
];

export const findProp = (id: string, catalogue: readonly PropKind[] = PROPS) => catalogue.find((k) => k.id === id);

/** Every credit an outside model needs, once each, for the credits screen. */
export const propCredits = (catalogue: readonly PropKind[] = PROPS): string[] =>
  [...new Set(catalogue.filter((k) => needsCredit(k.source.licence) && k.source.credit).map((k) => k.source.credit as string))];

/** Problems with a catalogue: unknown or missing licences and credits, bad boxes, ids used twice. */
export function catalogueProblems(catalogue: readonly PropKind[] = PROPS): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const k of catalogue) {
    if (ids.has(k.id)) problems.push(`${k.id}: id used twice`);
    ids.add(k.id);
    const s = k.source;
    if (!PROP_LICENCES.includes(s.licence)) problems.push(`${k.id}: licence ${String(s.licence)}`);
    if ((s.origin === 'own') !== (s.licence === 'own')) problems.push(`${k.id}: only our own models have the licence own`);
    if (s.origin !== 'own' && (!s.author || !s.url?.startsWith('https://'))) problems.push(`${k.id}: an outside model needs its author and page`);
    if (needsCredit(s.licence) && !s.credit) problems.push(`${k.id}: ${s.licence} needs a credit`);
    if (k.placement === 'road') {
      if (!k.road || !(k.road.width > 0) || !(k.road.thickness > 0)) problems.push(`${k.id}: a road needs a width and a thickness`);
      if (k.boxes || k.model) problems.push(`${k.id}: a road's boxes and look come from its centreline`);
    } else {
      if (!k.model) problems.push(`${k.id}: no model`);
      if (!k.footprint || !(k.footprint.width > 0) || !(k.footprint.length > 0)) problems.push(`${k.id}: footprint`);
      if (!k.boxes?.length) problems.push(`${k.id}: no collision boxes`);
      for (const b of k.boxes ?? []) if (!b.size.every((v) => v > 0)) problems.push(`${k.id}: a box with no size`);
      if (k.stretch && k.boxes?.some((b) => b.heading || b.pitch || b.roll)) problems.push(`${k.id}: a stretched kind's boxes cannot be turned`);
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
}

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
}

/** The steepest a road may climb or bank, rad. */
export const ROAD_MAX_SLOPE = Math.PI / 4;
/** The sharpest a road may turn at one point, rad. */
export const ROAD_MAX_TURN = (2 * Math.PI) / 3;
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
    objects.push({
      id: o.id, kind: o.kind as string, position: o.position as Vec3, heading: o.heading as number,
      ...(isNumber(o.pitch) && o.pitch ? { pitch: o.pitch } : {}),
      ...(isNumber(o.roll) && o.roll ? { roll: o.roll } : {}),
      ...(scale !== undefined && scale !== 1 ? { scale: scale as number | Vec3 } : {}),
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
      const at = `${r.id}.points[${j}]`;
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

  if (problems.length) throw new ObjectsError(problems);
  return { version: OBJECTS_VERSION, map: json.map as string, objects, roads };
}

// --- Turning, as world.ts turns a Structure: roll about z, then pitch about x, then heading about y.

/** A turn as its three axes (where the frame's x, y and z go), in world axes. */
type Axes = [Vec3, Vec3, Vec3];

function turnVec(v: Vec3, heading: number, pitch: number, roll: number): Vec3 {
  let [x, y, z] = v;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  [x, y] = [x * cr + y * sr, -x * sr + y * cr];
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  [y, z] = [y * cp + z * sp, -y * sp + z * cp];
  const ch = Math.cos(heading), sh = Math.sin(heading);
  [x, z] = [x * ch + z * sh, -x * sh + z * ch];
  return [x, y, z];
}

const axesOf = (heading = 0, pitch = 0, roll = 0): Axes =>
  [turnVec([1, 0, 0], heading, pitch, roll), turnVec([0, 1, 0], heading, pitch, roll), turnVec([0, 0, 1], heading, pitch, roll)];

/** v (in the frame of `a`) in world axes. */
const apply = (a: Axes, v: Vec3): Vec3 => [
  a[0][0] * v[0] + a[1][0] * v[1] + a[2][0] * v[2],
  a[0][1] * v[0] + a[1][1] * v[1] + a[2][1] * v[2],
  a[0][2] * v[0] + a[1][2] * v[1] + a[2][2] * v[2],
];

const tidy = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);

/** The heading, pitch and roll that give these axes (as Structure takes them). */
export function anglesOf(a: Axes): { heading: number; pitch: number; roll: number } {
  const [ex, ey, ez] = a;
  const pitch = Math.asin(Math.max(-1, Math.min(1, ez[1])));
  // Straight up or down, heading and roll are one turn: put it all in the heading.
  if (Math.abs(ez[1]) > 1 - 1e-9) return { heading: tidy(Math.atan2(-ey[0] * Math.sign(ez[1]), -ey[2] * Math.sign(ez[1]))), pitch, roll: 0 };
  return { heading: tidy(Math.atan2(ez[0], ez[2])), pitch: tidy(pitch), roll: tidy(Math.atan2(-ex[1], ey[1])) };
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
  surface: SurfaceKind;
}

function box(prop: string, of: string, middle: Vec3, size: Vec3, a: Axes, surface: SurfaceKind): ObjectBox {
  const { heading, pitch, roll } = anglesOf(a);
  return {
    prop, of, x: middle[0], z: middle[2], width: size[0], length: size[2],
    top: middle[1] + size[1] / 2, bottom: middle[1] - size[1] / 2,
    ...(heading ? { heading } : {}), ...(pitch ? { pitch } : {}), ...(roll ? { roll } : {}),
    surface,
  };
}

/** One placed object's collision boxes in world axes. */
export function objectBoxesOf(o: MapObject, kind: PropKind): ObjectBox[] {
  const s: Vec3 = typeof o.scale === 'number' ? [o.scale, o.scale, o.scale] : o.scale ?? [1, 1, 1];
  const turn = axesOf(o.heading, o.pitch, o.roll);
  return (kind.boxes ?? []).map((b) => {
    const local: Vec3 = [b.at[0] * s[0], b.at[1] * s[1], b.at[2] * s[2]];
    const off = apply(turn, local);
    const own = axesOf(b.heading, b.pitch, b.roll);
    const axes: Axes = [apply(turn, own[0]), apply(turn, own[1]), apply(turn, own[2])];
    return box(kind.id, o.id, [o.position[0] + off[0], o.position[1] + off[1], o.position[2] + off[2]],
      [b.size[0] * s[0], b.size[1] * s[1], b.size[2] * s[2]], axes, b.surface ?? kind.surface);
  });
}

// --- Roads.

/** One straight stretch of a road, from a point to the next: its direction and tilt. */
export interface RoadSegment {
  from: Vec3;
  to: Vec3;
  /** Along the ground, m. */
  run: number;
  /** As a Structure's, rad: heading from +z towards +x, pitch raising its far end, roll (bank) lowering its right edge. */
  heading: number;
  pitch: number;
  roll: number;
  width: number;
}

const widthAt = (piece: RoadPiece, kind: PropKind | undefined, i: number) =>
  piece.points[i].width ?? piece.width ?? kind?.road?.width ?? 1;

/** The road's straight stretches, first to last (and back to the first on a loop). */
export function roadSegments(piece: RoadPiece, kind?: PropKind): RoadSegment[] {
  const n = piece.points.length, count = piece.closed ? n : n - 1;
  const out: RoadSegment[] = [];
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % n;
    const from = piece.points[i].position, to = piece.points[j].position;
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    const run = Math.hypot(dx, dz);
    out.push({
      from, to, run,
      heading: Math.atan2(dx, dz),
      pitch: Math.atan2(dy, run),
      roll: ((piece.points[i].bank ?? 0) + (piece.points[j].bank ?? 0)) / 2,
      width: (widthAt(piece, kind, i) + widthAt(piece, kind, j)) / 2,
    });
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
 * The road's edges, a point on each side of every centreline point, banked: for the ribbon's
 * mesh, its kerbs and what the builder shows. Directions at a point are the average of the
 * stretches either side of it.
 */
export function roadEdges(piece: RoadPiece, kind?: PropKind): { left: Vec3[]; right: Vec3[] } {
  const segments = roadSegments(piece, kind);
  const n = piece.points.length;
  const left: Vec3[] = [], right: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const before = i > 0 ? segments[i - 1] : piece.closed ? segments[segments.length - 1] : undefined;
    const after = i < segments.length ? segments[i] : undefined;
    const ha = before?.heading ?? after?.heading ?? 0, hb = after?.heading ?? ha;
    const heading = ha + turnBetween(hb, ha) / 2;
    const half = widthAt(piece, kind, i) / 2, bank = piece.points[i].bank ?? 0;
    const p = piece.points[i].position;
    // Its right, level: +x when heading north.
    const rx = Math.cos(heading), rz = -Math.sin(heading);
    const across = half * Math.cos(bank), drop = half * Math.sin(bank);
    right.push([p[0] + rx * across, p[1] - drop, p[2] + rz * across]);
    left.push([p[0] - rx * across, p[1] + drop, p[2] - rz * across]);
  }
  return { left, right };
}

/**
 * A road's collision boxes: one per stretch, its top on the centreline, as thick as its kind
 * says, so a stretch up on a deck has an underside and is open below. Each box runs a little
 * past its ends where the road turns or bends over a crest, so the joints have no gaps.
 */
export function roadBoxes(piece: RoadPiece, kind: PropKind): ObjectBox[] {
  const segments = roadSegments(piece, kind);
  const thickness = kind.road?.thickness ?? 0.3;
  const joint = (a: RoadSegment | undefined, b: RoadSegment | undefined, width: number) => {
    if (!a || !b) return 0;
    const turn = Math.min(Math.abs(turnBetween(b.heading, a.heading)), ROAD_MAX_TURN);
    const bend = Math.min(Math.abs(b.pitch - a.pitch), Math.PI / 2);
    return JOINT_OVERLAP + (width / 2) * Math.tan(turn / 2) + thickness * Math.tan(bend / 2) + Math.abs(Math.sin(b.roll - a.roll)) * width / 2;
  };
  const last = segments.length - 1;
  return segments.map((s, i) => {
    const before = i > 0 ? segments[i - 1] : piece.closed ? segments[last] : undefined;
    const after = i < last ? segments[i + 1] : piece.closed ? segments[0] : undefined;
    const back = joint(before, s, s.width), ahead = joint(s, after, s.width);
    const length = Math.hypot(s.run, s.to[1] - s.from[1]);
    const axes = axesOf(s.heading, s.pitch, s.roll);
    const [ey, ez] = [axes[1], axes[2]];
    // The middle of its top face, moved along the stretch for the extra at each end, then down
    // half its thickness.
    const shift = (ahead - back) / 2;
    const middle: Vec3 = [0, 1, 2].map((k) =>
      (s.from[k] + s.to[k]) / 2 + ez[k] * shift - ey[k] * thickness / 2) as Vec3;
    return box(kind.id, piece.id, middle, [s.width, thickness, length + back + ahead], axes, kind.surface);
  });
}

/** How far road boxes overlap at a joint even when the road runs straight on, m: no seam to slip through. */
const JOINT_OVERLAP = 0.01;

/** Every collision box of a map's objects and roads, in world axes. */
export function objectBoxes(file: MapObjects, catalogue: readonly PropKind[] = PROPS): ObjectBox[] {
  const out: ObjectBox[] = [];
  for (const o of file.objects) {
    const kind = findProp(o.kind, catalogue);
    if (kind) out.push(...objectBoxesOf(o, kind));
  }
  for (const r of file.roads) {
    const kind = findProp(r.kind, catalogue);
    if (kind) out.push(...roadBoxes(r, kind));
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
 * The tops of the boxes above x, z, highest first: the levels a thing placed there can stand
 * on (a deck, a road, a roof), besides the ground. Levels within a centimetre count once.
 */
export function levelsAt(boxes: readonly ObjectBox[], x: number, z: number): number[] {
  const tops = boxes.map((b) => boxSpanAt(b, x, z)?.[1]).filter((t): t is number => t !== undefined).sort((a, b) => b - a);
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
