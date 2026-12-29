// Model edits for the model editor (docs/MODELS.md): pure operations that return a new model
// and never change the one given, so undo is keeping the old ones (editor/history.ts). A part
// is named by its path, 'group/part'. An edit of a part that is not there changes nothing.
import { dot, sub, type Vec3 } from '../math.ts';
import { anglesOf, type Axes } from '../turn.ts';
import {
  MODEL_VERSION, type BoxPart, type CylinderPart, type FoliagePart, type GroupPart, type LathePart, type LoftPart, type MeshPart, type Model, type ModelMaterial, type ModelPart, type ModelSource, type PlatePart,
  type ShapePart, type SpherePart, type TubePart, type Vec2, type WingPart,
} from './model.ts';
import { THICKNESS_RATIO } from './airfoil.ts';
import { firstFrames } from './place.ts';

type Own<T> = Omit<T, 'shape' | 'parts'>;
type AnyOwn = Own<BoxPart> & Own<CylinderPart> & Own<SpherePart> & Own<TubePart> & Own<PlatePart> & Own<LathePart> & Own<WingPart> & Own<LoftPart> & Own<FoliagePart> & Own<MeshPart>;
/** Fields an edit may change; undefined removes an optional one. A tube's radius may be a list. */
export type PartPatch = Partial<Omit<AnyOwn, 'radius'> & Pick<TubePart, 'radius'>>;
/** The shapes the editor makes; a mesh comes from a file. */
export type MadeShape = Exclude<ShapePart['shape'], 'mesh'>;

/** To a tenth of a millimetre, and about a thousandth of a degree. */
const metres = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
const radians = (v: number) => Math.round(v * 1e5) / 1e5 + 0;
const point = (p: Vec3): Vec3 => [metres(p[0]), metres(p[1]), metres(p[2])];

const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');
const join = (group: string, id: string) => (group ? `${group}/${id}` : id);

/** The part at a path. */
export function partAt(parts: readonly ModelPart[], path: string): ModelPart | undefined {
  const [id, ...rest] = path.split('/');
  const part = parts.find((p) => p.id === id);
  if (!rest.length || !part) return part;
  return part.shape === 'group' ? partAt(part.parts, rest.join('/')) : undefined;
}

/** Every part's path, groups before what is in them. */
export const partPaths = (parts: readonly ModelPart[], group = ''): string[] => parts.flatMap((p) => {
  const path = join(group, p.id);
  return p.shape === 'group' ? [path, ...partPaths(p.parts, path)] : [path];
});

/** The parts with the list inside a group ('': the model's own) changed. */
function changeList(parts: readonly ModelPart[], group: string, change: (list: ModelPart[]) => ModelPart[]): ModelPart[] {
  if (!group) return change([...parts]);
  const [id, ...rest] = group.split('/');
  return parts.map((p) => (p.id === id && p.shape === 'group' ? { ...p, parts: changeList(p.parts, rest.join('/'), change) } : p));
}

const editPart = (model: Model, path: string, edit: (part: ModelPart) => ModelPart): Model => (partAt(model.parts, path)
  ? { ...model, parts: changeList(model.parts, parentOf(path), (list) => list.map((p) => (join(parentOf(path), p.id) === path ? edit(p) : p))) }
  : model);

/** The first free id: name, name2, name3… */
export function freeId(used: Iterable<string>, name: string): string {
  const taken = new Set(used);
  if (!taken.has(name)) return name;
  const stem = name.replace(/\d+$/, '') || name;
  for (let n = 2; ; n++) if (!taken.has(`${stem}${n}`)) return `${stem}${n}`;
}
const idsIn = (model: Model, group: string) => {
  const list = group ? partAt(model.parts, group) : undefined;
  return (group ? (list?.shape === 'group' ? list.parts : []) : model.parts).map((p) => p.id);
};

/** A new model: one box to start from, for maps. */
export const newModel = (id: string): Model => ({
  version: MODEL_VERSION, id, source: { origin: 'own', licence: 'own' }, placing: { surface: 'concrete' },
  materials: { grey: { colour: '#9a9da0' } },
  parts: [{ id: 'box', shape: 'box', at: [0, 0.5, 0], size: [1, 1, 1], material: 'grey', solid: true }],
});

/** A new part of each shape, half a metre or so across, standing on the ground. */
function freshPart(shape: MadeShape, id: string, material: string): ShapePart {
  switch (shape) {
    case 'box': return { id, shape, at: [0, 0.25, 0], size: [0.5, 0.5, 0.5], material };
    case 'cylinder': return { id, shape, at: [0, 0.25, 0], radius: 0.25, height: 0.5, material };
    case 'sphere': return { id, shape, at: [0, 0.25, 0], radius: 0.25, material };
    case 'tube': return { id, shape, path: [[-0.4, 0, 0], [-0.4, 0.5, 0], [0.4, 0.5, 0], [0.4, 0, 0]], radius: 0.03, material };
    case 'plate': return { id, shape, outline: [[-0.4, 0], [0.4, 0], [0.4, 0.5], [0, 0.8], [-0.4, 0.5]], thickness: 0.04, material };
    case 'lathe': return { id, shape, profile: [[0.17, 0.03], [0.24, 0], [0.29, 0.03], [0.3, 0.115], [0.29, 0.2], [0.24, 0.23], [0.17, 0.2]], material };
    case 'wing': return { id, shape, at: [0, 0.25, 0], span: 0.7, chord: 0.24, airfoil: 'flatBottom', material, mirror: 'x' };
    case 'foliage': return { id, shape, clumps: [[0, 0.5, 0, 0.5]], material };
    case 'loft': return {
      id, shape, at: [0, 0.25, 0], material,
      sections: [{ z: 0.5, width: 0.1, height: 0.1 }, { z: 0.2, width: 0.14, height: 0.14 }, { z: -0.5, width: 0.04, height: 0.05 }],
    };
  }
}

/** Adds a part of a shape to a group ('': the model itself), in the model's first material. */
export function addPart(model: Model, shape: MadeShape, group = ''): { model: Model; path: string } {
  const id = freeId(idsIn(model, group), shape), named = Object.keys(model.materials);
  const materials = named.length ? model.materials : { grey: { colour: '#9a9da0' } };
  const part = freshPart(shape, id, named[0] ?? 'grey');
  return { model: { ...model, materials, parts: changeList(model.parts, group, (list) => [...list, part]) }, path: join(group, id) };
}

export function updatePart(model: Model, path: string, patch: PartPatch): Model {
  return editPart(model, path, (part) => {
    const next = { ...part, ...patch } as Record<string, unknown>;
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    return next as unknown as ModelPart;
  });
}

/** Removes a part, and a group it leaves empty. A model's last part stays. */
export function removePart(model: Model, path: string): Model {
  if (!partAt(model.parts, path)) return model;
  const group = parentOf(path);
  if (idsIn(model, group).length === 1) return group ? removePart(model, group) : model;
  return withoutSpares({ ...model, parts: changeList(model.parts, group, (list) => list.filter((p) => join(group, p.id) !== path)) });
}

/** A copy right after a part, in the same place. */
export function duplicatePart(model: Model, path: string): { model: Model; path: string } {
  const part = partAt(model.parts, path), group = parentOf(path);
  if (!part) return { model, path };
  const id = freeId(idsIn(model, group), part.id);
  return {
    model: { ...model, parts: changeList(model.parts, group, (list) => list.flatMap((p) => (p === part ? [p, { ...p, id }] : [p]))) },
    path: join(group, id),
  };
}

/** Puts a part in a new group of its own, to add more to: nothing moves. */
export function groupPart(model: Model, path: string): { model: Model; path: string } {
  const part = partAt(model.parts, path), group = parentOf(path);
  if (!part) return { model, path };
  const id = freeId(idsIn(model, group), 'group');
  return {
    model: { ...model, parts: changeList(model.parts, group, (list) => list.map((p): ModelPart => (p === part ? { id, shape: 'group', parts: [p] } : p))) },
    path: join(group, id),
  };
}

/** The turn's fields, those at 0 left out. */
function turnFields(axes: Axes): Pick<PartPatch, 'heading' | 'pitch' | 'roll'> {
  const { heading, pitch, roll } = anglesOf(axes);
  return { heading: radians(heading) || undefined, pitch: radians(pitch) || undefined, roll: radians(roll) || undefined };
}

/** A turn by several axes undone: v as the frame of `a` sees it. */
const unapply = (a: Axes, v: Vec3): Vec3 => [dot(a[0], v), dot(a[1], v), dot(a[2], v)];

/**
 * Moves and turns a part so that its first copy stands at a place and turn given in the model's
 * axes, as the editor's handles give them; its other copies follow.
 */
export function posePart(model: Model, path: string, at: Vec3, axes?: Axes): Model {
  const frames = firstFrames(model.parts, path);
  if (!frames) return model;
  const { parent } = frames, local = point(unapply(parent.axes, sub(at, parent.at)));
  return updatePart(model, path, {
    at: local.some((v) => v !== 0) ? local : undefined,
    ...(axes ? turnFields(axes.map((a) => unapply(parent.axes, a)) as Axes) : {}),
  });
}

/** The one factor meant for something that has one size: the first that is not 1. */
const oneOf = (f: Vec3) => f.find((v) => v !== 1) ?? 1;
/** Never down to nothing. */
const size = (v: number) => Math.max(0.0005, metres(v));

/** A shape resized about its origin, along its own axes. */
function resized(part: ModelPart, f: Vec3): ModelPart {
  // A round shape stays round: its radius takes the change across, whichever way it was pulled.
  const across = f[0] === 1 ? f[2] : f[2] === 1 ? f[0] : Math.sqrt(f[0] * f[2]);
  const whole = f[0] === f[1] && f[1] === f[2];
  switch (part.shape) {
    case 'box': case 'mesh': return { ...part, size: [size(part.size[0] * f[0]), size(part.size[1] * f[1]), size(part.size[2] * f[2])] };
    case 'cylinder': return {
      ...part, radius: size(part.radius * across), height: size(part.height * f[1]),
      ...(part.topRadius ? { topRadius: size(part.topRadius * across) } : {}), ...(part.hole ? { hole: size(part.hole * across) } : {}),
    };
    case 'sphere': {
      if (whole) return { ...part, radius: size(part.radius * f[0]) };
      const { stretch: _, ...ball } = part, stretch = (part.stretch ?? [1, 1, 1]).map((v, k) => size(v * f[k])) as Vec3;
      return stretch.every((v) => v === 1) ? ball : { ...ball, stretch };
    }
    // A bar gets longer, not thicker, unless it is resized as a whole.
    case 'tube': return { ...part, path: part.path.map((p) => point([p[0] * f[0], p[1] * f[1], p[2] * f[2]])), ...(whole ? { radius: typeof part.radius === 'number' ? size(part.radius * f[0]) : part.radius.map((r) => size(r * f[0])), ...(part.hole ? { hole: size(part.hole * f[0]) } : {}) } : {}) };
    case 'plate': return { ...part, outline: part.outline.map((p): Vec2 => [metres(p[0] * f[0]), metres(p[1] * f[1])]), thickness: size(part.thickness * f[2]) };
    case 'lathe': return { ...part, profile: part.profile.map((p): Vec2 => [metres(p[0] * across), metres(p[1] * f[1])]) };
    case 'wing': return {
      ...part, span: size(part.span * f[0]), chord: size(part.chord * f[2]),
      ...(part.tipChord ? { tipChord: size(part.tipChord * f[2]) } : {}), ...(part.sweep ? { sweep: metres(part.sweep * f[2]) } : {}), ...(part.inside ? { inside: size(part.inside * f[0]) } : {}),
      // Thicker only when it is pulled up.
      ...(f[1] === f[2] ? {} : { thicknessRatio: Math.min(0.5, size((part.thicknessRatio ?? THICKNESS_RATIO) * f[1] / f[2])) }),
    };
    // As a bar: farther apart, not larger, unless it is resized as a whole.
    case 'foliage': return { ...part, clumps: part.clumps.map(([x, y, z, r]) => [...point([x * f[0], y * f[1], z * f[2]]), whole ? size(r * f[0]) : r]) };
    case 'loft': return {
      ...part, sections: part.sections.map((s) => ({
        ...s, z: metres(s.z * f[2]), width: size(s.width * f[0]), height: size(s.height * f[1]), ...(s.y ? { y: metres(s.y * f[1]) } : {}),
      })),
    };
    case 'group': {
      // Its parts may be turned any way, so a group is resized as a whole.
      const k = oneOf(f), by = (v: Vec3) => point([v[0] * k, v[1] * k, v[2] * k]);
      return {
        ...part, parts: part.parts.map((p) => ({
          ...resized(p, [k, k, k]), ...(p.at ? { at: by(p.at) } : {}), ...(p.repeat ? { repeat: { ...p.repeat, step: by(p.repeat.step) } } : {}),
        })),
      } satisfies GroupPart;
    }
  }
}

/** Resizes a part by a factor along each of its own axes; round shapes stay round. */
export const resizePart = (model: Model, path: string, factors: Vec3): Model => editPart(model, path, (p) => resized(p, factors));

/** Adds a material, named after `name`, and returns its name. */
export function addMaterial(model: Model, name: string, look: ModelMaterial): { model: Model; name: string } {
  const free = freeId(Object.keys(model.materials), name);
  return { model: { ...model, materials: { ...model.materials, [free]: look } }, name: free };
}

/** Changes a material's look; undefined goes back to the default. */
export function updateMaterial(model: Model, name: string, patch: Partial<ModelMaterial>): Model {
  if (!Object.hasOwn(model.materials, name)) return model;
  const next = { ...model.materials[name], ...patch };
  for (const k of Object.keys(next) as (keyof ModelMaterial)[]) if (next[k] === undefined) delete next[k];
  return { ...model, materials: { ...model.materials, [name]: next } };
}

/** The materials some part uses. */
export function usedMaterials(parts: readonly ModelPart[]): Set<string> {
  return new Set(parts.flatMap((p) => (p.shape === 'group' ? [...usedMaterials(p.parts)]
    : [p.material, ...(p.shape === 'box' ? Object.values(p.faces ?? {}) : []),
      ...(p.shape === 'wing' ? (p.controls ?? []).flatMap((c) => c.material ?? []) : [])].flat())));
}

/** Removes a material no part uses. */
export function removeMaterial(model: Model, name: string): Model {
  if (!Object.hasOwn(model.materials, name) || usedMaterials(model.parts).has(name)) return model;
  const { [name]: _gone, ...materials } = model.materials;
  return { ...model, materials };
}

/** The parts with every material's name changed. */
const withNames = (parts: readonly ModelPart[], name: (material: string) => string): ModelPart[] => parts.map((p) => {
  if (p.shape === 'group') return { ...p, parts: withNames(p.parts, name) };
  const material = Array.isArray(p.material) ? p.material.map(name) : name(p.material);
  if (p.shape === 'wing' && p.controls) return { ...p, material, controls: p.controls.map((c) => (c.material ? { ...c, material: name(c.material) } : c)) };
  return p.shape === 'box' && p.faces
    ? { ...p, material, faces: Object.fromEntries(Object.entries(p.faces).map(([k, m]) => [k, name(m)])) }
    : { ...p, material };
});

/** Renames a material, on every part too. A name taken or not given changes nothing. */
export function renameMaterial(model: Model, from: string, to: string): Model {
  if (!to || Object.hasOwn(model.materials, to) || !Object.hasOwn(model.materials, from)) return model;
  const name = (m: string) => (m === from ? to : m);
  return {
    ...model, parts: withNames(model.parts, name),
    materials: Object.fromEntries(Object.entries(model.materials).map(([k, look]) => [name(k), look])),
  };
}

// ---- Models in models ----
// Always a copy: a change to the other model must not break this one. The group remembers which
// it was (from), so the other can be taken again when the user asks for it.

const same = (a: object, b: object) => {
  const sorted = (v: object) => JSON.stringify(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)));
  return sorted(a) === sorted(b);
};
const all = (parts: readonly ModelPart[]): ModelPart[] => parts.flatMap((p) => (p.shape === 'group' ? [p, ...all(p.parts)] : [p]));

/** Without the outside sources nothing in it comes from any more: no piece, and no copy of that model. */
function withoutSpares(model: Model): Model {
  if (!model.includes) return model;
  const used = new Set(all(model.parts).flatMap((p) => (p.shape === 'mesh' ? p.piece.split('/')[0] : p.shape === 'group' && p.from ? `${p.from}.glb` : [])));
  const { includes, ...rest } = model, kept = includes.filter((s) => !s.file || used.has(s.file));
  return kept.length ? { ...rest, includes: kept } : rest;
}

/**
 * Another model's parts as they go into this one, and this one with the materials and sources they
 * need. Left out: what only its pilot sees, its roles and, in an aircraft, its controls (this
 * one's own fly it), and what is solid where the model is not hit or the group is solid already.
 */
function takeParts(model: Model, other: Model, hit: boolean): { model: Model; parts: ModelPart[] } {
  const parts = (list: readonly ModelPart[]): ModelPart[] => list.filter((p) => p.seen !== 'pilot').flatMap((p): ModelPart[] => {
    const next = { ...p };
    delete next.role;
    if (!hit) delete next.solid;
    if (model.aircraft) {
      delete next.moves;
      if (next.shape === 'wing') delete next.controls;
    }
    if (next.shape !== 'group') return [next];
    next.parts = parts(next.parts);
    return next.parts.length ? [next] : [];
  });
  const taken = parts(other.parts), used = usedMaterials(taken), materials = { ...model.materials }, names = new Map<string, string>();
  for (const [name, look] of Object.entries(other.materials)) {
    if (!used.has(name)) continue;
    const free = Object.hasOwn(materials, name) && same(materials[name], look) ? name : freeId(Object.keys(materials), name);
    materials[free] = look;
    names.set(name, free);
  }
  const sources: ModelSource[] = [...(model.includes ?? [])];
  for (const s of [other.source, ...(other.includes ?? [])]) {
    if (s.origin !== 'own' && ![model.source, ...sources].some((have) => same(have, s))) sources.push(s);
  }
  return { model: { ...model, ...(sources.length ? { includes: sources } : {}), materials }, parts: withNames(taken, (m) => names.get(m) ?? m) };
}

const solidAround = (model: Model, path: string): boolean => !!path && (!!partAt(model.parts, path)?.solid || solidAround(model, parentOf(path)));

/** Adds a copy of another model, as a group, to a group ('': the model itself). */
export function addModel(model: Model, other: Model, group = ''): { model: Model; path: string } {
  const id = freeId(idsIn(model, group), other.id), hit = !!model.placing && !solidAround(model, group);
  const { model: next, parts } = takeParts(model, other, hit);
  if (!parts.length) return { model, path: group };
  // A model that is never hit on its own (an aircraft) is one box here: nothing flies through it.
  const solid = hit && !all(parts).some((p) => p.solid);
  const copy: GroupPart = { id, shape: 'group', from: other.id, ...(solid ? { solid } : {}), parts };
  return { model: { ...next, parts: changeList(next.parts, group, (list) => [...list, copy]) }, path: join(group, id) };
}

/** Takes the model a group was copied from again, as it is now: what was changed inside is lost, where it stands is kept. */
export function takeAgain(model: Model, path: string, other: Model): Model {
  const group = partAt(model.parts, path);
  if (group?.shape !== 'group' || group.from !== other.id) return model;
  // Materials only the old copy used go with it.
  const before = usedMaterials(group.parts), alone = editPart(model, path, (p) => ({ ...p, parts: [] }) as GroupPart), still = usedMaterials(alone.parts);
  const materials = Object.fromEntries(Object.entries(model.materials).filter(([name]) => !before.has(name) || still.has(name)));
  const { model: next, parts } = takeParts({ ...alone, materials }, other, !!model.placing && !solidAround(model, path));
  return parts.length ? withoutSpares(editPart(next, path, (p) => ({ ...p, parts }) as GroupPart)) : model;
}
