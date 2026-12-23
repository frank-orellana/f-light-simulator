// An aircraft's flight spec, measured from its model file (docs/MODELS.md, "Aircraft"): sizes and
// places from the parts by their roles, the balance and inertia from their masses, and what a
// shape cannot tell from the file's aircraft block.
import type { AirplaneSpec, ControlSurface } from '../airplane.ts';
import { REST_DEPTH } from '../rigidBody.ts';
import { cross, dot, type Vec3 } from '../math.ts';
import { modelMeshes, type PartMesh } from './mesh.ts';
import { ModelError, type Model, type ModelPart, type PartRole, type WingControl, type WingPart } from './model.ts';
import { copiesOf, MODEL_FRAME, type Frame } from './place.ts';

/** What a set of parts weighs and how that is spread. */
export interface MassProperties {
  mass: number;
  /** The centre of gravity, in the model's axes. */
  centre: Vec3;
  /** Moments about the axes through the centre of gravity, kg·m²: x (pitch), y (yaw), z (roll). */
  inertia: Vec3;
}

const inPart = (path: string) => (m: PartMesh) => m.part === path || m.part.startsWith(`${path}/`);

/** Every triangle's corners. */
const trianglesOf = (meshes: readonly PartMesh[]) => meshes.flatMap(({ positions, indices }) =>
  Array.from({ length: indices.length / 3 }, (_, t) => [0, 1, 2].map((k): Vec3 => {
    const i = indices[t * 3 + k] * 3;
    return [positions[i], positions[i + 1], positions[i + 2]];
  }) as [Vec3, Vec3, Vec3]));

/** A model's triangles, built once for all that is measured from them (an edit gives a new model). */
const built = new WeakMap<object, PartMesh[]>();
function meshesOf(model: Pick<Model, 'materials' | 'parts'>): PartMesh[] {
  const meshes = built.get(model) ?? modelMeshes(model, 'high');
  built.set(model, meshes);
  return meshes;
}

/**
 * The parts that have a mass, each taken as solid and the same all through. That is right for
 * where a hollow wing or fuselage balances, and close enough for its inertia. Undefined: none has one.
 */
export function massProperties(model: Pick<Model, 'materials' | 'parts'>): MassProperties | undefined {
  const meshes = meshesOf(model);
  let mass = 0;
  const first: Vec3 = [0, 0, 0], second: Vec3 = [0, 0, 0]; // mass × x, and mass × x²
  const add = (path: string, own: number) => {
    // The part cut into pyramids from the origin to each triangle; those facing back count against.
    let volume = 0;
    const x: Vec3 = [0, 0, 0], xx: Vec3 = [0, 0, 0];
    for (const [a, b, c] of trianglesOf(meshes.filter(inPart(path)))) {
      const v = dot(a, cross(b, c)) / 6;
      volume += v;
      for (let k = 0; k < 3; k++) {
        const sum = a[k] + b[k] + c[k];
        x[k] += v * sum / 4;
        xx[k] += v * (sum * sum + a[k] ** 2 + b[k] ** 2 + c[k] ** 2) / 20;
      }
    }
    if (!(volume > 0)) return;
    mass += own;
    for (let k = 0; k < 3; k++) {
      first[k] += own * x[k] / volume;
      second[k] += own * xx[k] / volume;
    }
  };
  const walk = (parts: readonly ModelPart[], group: string) => {
    for (const p of parts) {
      if (p.shape === 'group') walk(p.parts, `${group}${p.id}/`);
      else if (p.mass) add(group + p.id, p.mass);
    }
  };
  walk(model.parts, '');
  if (!mass) return undefined;
  const centre = first.map((v) => v / mass) as Vec3;
  const spread = second.map((v, k) => v - mass * centre[k] ** 2);
  return { mass, centre, inertia: [spread[1] + spread[2], spread[0] + spread[2], spread[0] + spread[1]] };
}

interface Found { path: string; part: ModelPart; frames: Frame[] }

/** The parts with a role, each with all its copies. */
function findRoles(parts: readonly ModelPart[]): Map<PartRole, Found[]> {
  const out = new Map<PartRole, Found[]>();
  const walk = (list: readonly ModelPart[], parents: readonly Frame[], group: string) => {
    for (const part of list) {
      const frames = parents.flatMap((f) => copiesOf(part, f).map((c) => c.frame));
      if (part.role) out.set(part.role, [...(out.get(part.role) ?? []), { path: group + part.id, part, frames }]);
      if (part.shape === 'group') walk(part.parts, frames, `${group}${part.id}/`);
    }
  };
  walk(parts, [MODEL_FRAME], '');
  return out;
}

/** Its centre of gravity: the one its file gives, else as its parts weigh. */
export const balanceOf = (model: Model, masses?: MassProperties) => model.aircraft?.balance ?? (masses ?? massProperties(model))?.centre;

/** The pilot's eye from the centre of gravity: the origin of the part with the role cockpit. Undefined: it has none. */
export function pilotEye(model: Model): Vec3 | undefined {
  const at = findRoles(model.parts).get('cockpit')?.[0].frames[0].at, balance = balanceOf(model, massProperties(model));
  return at && balance && [tidy(at[0] - balance[0]), tidy(at[1] - balance[1]), tidy(at[2] - balance[2])];
}

const tidy = (v: number) => Math.round(v * 1e6) / 1e6 + 0;

/**
 * The flight spec of a model with an aircraft block. Throws ModelError, naming what is missing or
 * what the flight model has no place for yet (two wings, a tailwheel).
 */
export function measureAirplane(model: Model): AirplaneSpec {
  const { aircraft } = model;
  if (!aircraft) throw new ModelError(['aircraft: missing']);
  if (!aircraft.motor) throw new ModelError(['aircraft.motor: missing, so it gives only the look']);
  const problems: string[] = [];
  const roles = findRoles(model.parts), meshes = meshesOf(model), masses = massProperties(model);
  const one = (role: PartRole): Found | undefined => {
    const list = roles.get(role) ?? [];
    if (list.length !== 1) problems.push(`role ${role}: ${list.length} parts, needs 1`);
    return list[0];
  };
  /** The one part with a role that has to be a wing, with as many copies as it should have. */
  const surface = (role: 'wing' | 'stabiliser' | 'fin', copies: number) => {
    const found = one(role);
    if (!found) return undefined;
    const { part, path, frames } = found;
    if (part.shape !== 'wing') problems.push(`${path}: role ${role} is for a wing shape`);
    else if (frames.length !== copies) problems.push(`${path}: ${frames.length} copies, needs ${copies}`);
    else return { part, path, frame: frames[0] };
    return undefined;
  };
  const wing = surface('wing', 2), stabiliser = surface('stabiliser', 2), fin = surface('fin', 1);
  const fuselage = roles.get('fuselage') ?? [], propeller = one('propeller'), wheels = one('wheel'), noseWheel = one('noseWheel');
  if (!fuselage.length) problems.push('role fuselage: 0 parts, needs 1 or more');
  const cockpits = (roles.get('cockpit') ?? []).reduce((n, f) => n + f.frames.length, 0);
  if (cockpits > 1) problems.push(`role cockpit: ${cockpits} parts, needs 1 at most`);
  if (wheels && wheels.frames.length !== 2) problems.push(`${wheels.path}: ${wheels.frames.length} copies, needs 2`);

  const balance = balanceOf(model, masses), mass = aircraft.mass ?? masses?.mass;
  if (!balance || !mass) problems.push('no part has a mass');
  const control = (w: { part: WingPart; path: string } | undefined, kind: WingControl['kind'], optional = false) => {
    const found = w?.part.controls?.find((c) => c.kind === kind);
    if (w && !found && !optional) problems.push(`${w.path}: no ${kind}`);
    return found;
  };
  const aileron = control(wing, 'aileron'), flap = control(wing, 'flap', true);
  const elevator = control(stabiliser, 'elevator'), rudder = control(fin, 'rudder');
  if (problems.length || !balance || !mass || !wing || !stabiliser || !fin || !propeller || !wheels || !noseWheel || !aileron || !elevator || !rudder) {
    throw new ModelError(problems);
  }

  const from = (p: Vec3): Vec3 => [tidy(p[0] - balance[0]), tidy(p[1] - balance[1]), tidy(p[2] - balance[2])];
  const cornersOf = (path: string) => trianglesOf(meshes.filter(inPart(path))).flat();
  const least = (points: readonly Vec3[], k: 0 | 1 | 2) => points.reduce((v, p) => Math.min(v, p[k]), Infinity);
  const most = (points: readonly Vec3[], k: 0 | 1 | 2) => points.reduce((v, p) => Math.max(v, p[k]), -Infinity);
  const moving = ({ chord, throw: angle }: WingControl): ControlSurface => ({ chord, throw: angle });
  /** A tapered, swept side as the plain one with its area, at the middle of its lift. */
  const plain = ({ part, frame }: { part: WingPart; frame: Frame }) => {
    const { span, chord, tipChord = chord, sweep = 0 } = part, [across, , ahead] = frame.axes;
    const back = sweep * (chord + 2 * tipChord) / (3 * (chord + tipChord));
    return {
      span, chord: tidy((chord + tipChord) / 2), airfoil: part.airfoil,
      at: from([frame.at[0], frame.at[1], frame.at[2] - back]),
      dihedral: tidy(Math.atan2(across[1], Math.abs(across[0]))), incidence: tidy(Math.asin(ahead[1])),
    };
  };
  const both = (w: { part: WingPart; frame: Frame }) => {
    // A side that starts away from the middle: the wing goes through the body.
    const p = plain(w), span = p.span + Math.abs(p.at[0]) / Math.cos(p.dihedral);
    return { ...p, span: tidy(2 * span), at: [0, p.at[1], p.at[2]] as Vec3 };
  };
  const main = both(wing), tail = both(stabiliser), upright = plain(fin);

  const body = fuselage.flatMap((f) => cornersOf(f.path));
  const width = most(body, 0) - least(body, 0), height = most(body, 1) - least(body, 1);
  // One behind the other (a cowl, a cabin), their sides add up. Seen from the side, each triangle's shadow; every spot of it is under two, near and far.
  const sideArea = trianglesOf(fuselage.flatMap((f) => meshes.filter(inPart(f.path)))).reduce((sum, [a, b, c]) =>
    sum + Math.abs((b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])) / 4, 0);
  const hub = propeller.frames[0].at;
  const reach = cornersOf(propeller.path).reduce((r, p) => Math.max(r, Math.hypot(p[0] - hub[0], p[1] - hub[1])), 0);
  const wheel = wheels.frames[0].at;
  const { prop, ...motor } = aircraft.motor;
  const spread = masses && { inertia: masses.inertia.map((v) => Number((v * mass / masses.mass).toPrecision(5))) as Vec3 };
  return {
    mass,
    ...spread,
    ...(aircraft.spoilers ? { spoilers: aircraft.spoilers } : {}),
    wing: { ...main, aileron: { ...moving(aileron), span: tidy(1 - aileron.from) }, ...(flap ? { flap: moving(flap) } : {}) },
    stabiliser: { ...tail, elevator: moving(elevator) },
    fin: { height: tidy(upright.span * fin.frame.axes[0][1]), chord: upright.chord, at: [0, upright.at[1], upright.at[2]], rudder: moving(rudder) },
    body: {
      // The box that has the body's front and side: a body that narrows is a shorter box.
      length: tidy(sideArea / height), width: tidy(width), height: tidy(height),
      ends: [
        tidy(Math.max(most(body, 2), hub[2]) - balance[2]),
        tidy(Math.min(...[...fuselage, stabiliser, fin].map((f) => least(cornersOf(f.path), 2))) - balance[2]),
      ],
    },
    motor: { ...motor, at: from(hub), prop: { ...prop, diameter: tidy(2 * reach) } } as AirplaneSpec['motor'],
    ...(aircraft.battery ? { battery: aircraft.battery } : {}),
    // The model stands as parked, with its springs settled.
    gearHeight: tidy(balance[1] - least(cornersOf(wheels.path), 1) + REST_DEPTH),
    gearTrack: tidy(2 * Math.abs(wheel[0])),
    axles: [tidy(noseWheel.frames[0].at[2] - balance[2]), tidy(wheel[2] - balance[2])],
    ...(aircraft.mixer ? { mixer: aircraft.mixer } : {}),
  };
}
