// An agent's edits of a model (docs/MODELS.md, "Working with an agent"): a list applied in order with
// core's own edits, all of it or none.
import * as z from 'zod/v4';
import type { Vec3 } from '../../../packages/core/src/math.ts';
import {
  addMaterial, addModel, addPart, duplicatePart, freeId, groupPart, partAt, partPaths, posePart, removeMaterial, removePart, renameMaterial, resizePart, updateMaterial, updatePart, type PartPatch,
} from '../../../packages/core/src/model/edits.ts';
import { ModelError, parseModel, type Model, type ModelMaterial } from '../../../packages/core/src/model/model.ts';
import { firstFrames } from '../../../packages/core/src/model/place.ts';
import { AIRFOILS } from '../../../packages/core/src/aero.ts';
import { axesOf } from '../../../packages/core/src/turn.ts';

const part = z.string().describe("The part's path: 'wheel', or 'group/wheel' for one in a group");
const group = z.string().optional().describe('The path of the group to add it to; left out: the model itself');
const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const fields = z.record(z.string(), z.unknown());

export const Edit = z.discriminatedUnion('do', [
  z.object({ do: z.literal('add'), group, part: fields.describe('The whole part, as in the format; without an id it gets a free one') }),
  z.object({ do: z.literal('change'), part, set: fields.describe('The fields to change; null removes one. A new id renames the part') }),
  z.object({ do: z.literal('remove'), part }),
  z.object({ do: z.literal('duplicate'), part, id: z.string().optional().describe("The copy's id") }),
  z.object({ do: z.literal('group'), part, id: z.string().optional().describe("The group's id") }).describe('Puts a part in a new group of its own, to add more to; nothing moves'),
  z.object({
    do: z.literal('move'), part, at: vec3.optional(), heading: z.number().optional(), pitch: z.number().optional(), roll: z.number().optional(),
  }).describe("Places a part in the model's axes, whatever groups it is in ('change' at and turns are in its group's). Any turn given: the others are 0"),
  z.object({ do: z.literal('resize'), part, factors: vec3.describe("Factors along the part's own x, y and z") }),
  z.object({ do: z.literal('material'), name: z.string(), set: fields.describe('Its fields; null removes one') }).describe('Adds a material, or changes one'),
  z.object({ do: z.literal('removeMaterial'), name: z.string() }),
  z.object({ do: z.literal('renameMaterial'), from: z.string(), to: z.string() }),
  z.object({ do: z.literal('settings'), set: fields.describe('Of: category, themes, placing, source, aircraft; null removes one') }),
  z.object({ do: z.literal('addModel'), model: z.string().describe("Another model's id"), group }).describe('Adds a copy of another model, as a group'),
]);
export type Edit = z.infer<typeof Edit>;

/** The model format in short, for an agent. Tests hold it to the parser. */
export const FORMAT = `Metres and radians; x right, y up, z forward (the front); ground at y 0. Colours '#rrggbb'.
Part: needed are shape, the fields below without ?, and, except in a group, material (a name in materials; a list gives each repeated copy its own). Optional: id (letters, digits, - and _), at [x,y,z] (default 0,0,0), heading (about y, + turns the front to the right), pitch (about x, + front up), roll (about z, + leans to the right), repeat {count, step [x,y,z]}, mirror 'x'|'z'|'xz' (adds the mirrored copies), solid true (can be hit), detail 'low'|'medium'|'high'|'ultra' or a list of two or more (only in those levels of detail; every model has low and high, and medium or ultra once a part names it; with foliage all four; without its own, medium shows low and ultra shows high), mass (kg), role, moves, seen 'pilot'|'outside'|'never'.
In an aircraft: role 'wing'|'stabiliser'|'fin'|'fuselage'|'propeller'|'rotor'|'tailRotor'|'wheel'|'noseWheel'|'cockpit'|'camera'; moves 'aileron'|'flap'|'elevator'|'rudder' (it turns with a wing's control of that kind). Read an aircraft before making one.
box: size [w,h,l], bevel?, faces? {left,right,bottom,top,back,front: material}. Origin in its middle.
cylinder: radius, height, topRadius? (0: a cone), hole? (radius), flutes? (grooves up it: how deep every other corner lies, a share of the radius), sides?. Upright, origin in its middle.
sphere: radius, stretch? [x,y,z], dome? true (the upper half), sides?.
tube: path [[x,y,z],...], radius (a number, or a list with one for each point: a taper, a limb), hole?, sides?. Bends mitred.
plate: outline [[x,y],...] (a simple polygon), thickness (along z).
lathe: profile [[radius,y],...] (3 points or more, the outline of what is turned about y; radius 0 only at both its ends), arc? ([from, to] headings: only that part of the turn, as a curved wall), sides?.
wing: span, chord, airfoil (${Object.keys(AIRFOILS).join(', ')}), tipChord?, sweep?, thicknessRatio?, controls? [{kind (as moves), from, to (shares of the span), chord (share), throw}]. Grows to +x from its root; mirror 'x' gives both.
loft: sections [{z,width,height,y?,round?},...] in order along z.
foliage: clumps [[x,y,z,reach],...] (bunches of leaves; the flat cards of each are made for each level of detail), crops? [[left,top,right,bottom],...] (the bunches in its material's picture, as shares of it from its top left, taken in turn). Its material: a cutout texture and bothSides.
group: parts [part,...], solid? (one box round it all; 'round' a cylinder). Its parts are in its axes.
Material: colour, rough? 0..1, metal? 0..1, glow? 0..1, opacity? 0..1, bothSides?, texture? {file, size (m), cutout? true (nothing where the picture is see-through: leaves, wire)}.
placing (what it stands on in a map; without it a map cannot place it): {surface 'grass'|'asphalt'|'concrete'|'water'|'tree'}.`;

const SETTINGS = ['category', 'themes', 'placing', 'source', 'aircraft'];
/** Null as a field that is not there. */
const patchOf = (set: Record<string, unknown>) => Object.fromEntries(Object.entries(set).map(([k, v]) => [k, v ?? undefined]));
const groupOf = (path: string) => path.split('/').slice(0, -1).join('/');
const inGroup = (at: string, id: string) => (at ? `${at}/${id}` : id);

/** One edit; says what is there when it names something that is not. path: the part it made or renamed. */
function applyOne(model: Model, edit: Edit, find: (id: string) => Model): { model: Model; path?: string } {
  const partOf = (path: string) => {
    const found = partAt(model.parts, path);
    if (!found) throw new Error(`no part '${path}'; there are: ${partPaths(model.parts).join(', ')}`);
    return found;
  };
  const idsIn = (at: string) => {
    if (!at) return model.parts.map((p) => p.id);
    const found = partOf(at);
    if (found.shape !== 'group') throw new Error(`'${at}' is a ${found.shape}, not a group`);
    return found.parts.map((p) => p.id);
  };
  const material = (name: string) => {
    if (!Object.hasOwn(model.materials, name)) throw new Error(`no material '${name}'; there are: ${Object.keys(model.materials).join(', ')}`);
  };
  const named = (made: { model: Model; path: string }, id?: string) => (id === undefined ? made
    : { model: updatePart(made.model, made.path, { id }), path: inGroup(groupOf(made.path), id) });

  switch (edit.do) {
    case 'add': {
      const at = edit.group ?? '', ids = idsIn(at), { shape } = edit.part;
      const id = typeof edit.part.id === 'string' ? edit.part.id : freeId(ids, typeof shape === 'string' ? shape : 'part');
      if (ids.includes(id)) throw new Error(`there is a part '${inGroup(at, id)}' already`);
      // In a new box's place.
      const box = addPart(model, 'box', at);
      return { model: updatePart(box.model, box.path, { at: undefined, size: undefined, material: undefined, ...edit.part, id } as PartPatch), path: inGroup(at, id) };
    }
    case 'change': {
      partOf(edit.part);
      const { id } = edit.set, path = typeof id === 'string' ? inGroup(groupOf(edit.part), id) : undefined;
      if (path && path !== edit.part && partAt(model.parts, path)) throw new Error(`there is a part '${path}' already`);
      return { model: updatePart(model, edit.part, patchOf(edit.set) as PartPatch), path };
    }
    case 'remove': {
      partOf(edit.part);
      const next = removePart(model, edit.part);
      if (next === model) throw new Error("a model's last part stays: add another first");
      return { model: next };
    }
    case 'duplicate': case 'group': {
      partOf(edit.part);
      if (edit.id !== undefined && idsIn(groupOf(edit.part)).includes(edit.id)) throw new Error(`there is a part '${inGroup(groupOf(edit.part), edit.id)}' already`);
      return named((edit.do === 'group' ? groupPart : duplicatePart)(model, edit.part), edit.id);
    }
    case 'move': {
      partOf(edit.part);
      const { heading, pitch, roll } = edit, turned = heading !== undefined || pitch !== undefined || roll !== undefined;
      const at = edit.at ?? firstFrames(model.parts, edit.part)!.frame.at as Vec3;
      return { model: posePart(model, edit.part, at, turned ? axesOf(heading, pitch, roll) : undefined) };
    }
    case 'resize':
      partOf(edit.part);
      if (edit.factors.some((f) => f <= 0)) throw new Error('factors must be above 0');
      return { model: resizePart(model, edit.part, edit.factors) };
    case 'material':
      return { model: Object.hasOwn(model.materials, edit.name) ? updateMaterial(model, edit.name, patchOf(edit.set))
        : addMaterial(model, edit.name, edit.set as unknown as ModelMaterial).model };
    case 'removeMaterial': {
      material(edit.name);
      const next = removeMaterial(model, edit.name);
      if (next === model) throw new Error(`a part still has the material '${edit.name}'`);
      return { model: next };
    }
    case 'renameMaterial': {
      material(edit.from);
      if (Object.hasOwn(model.materials, edit.to)) throw new Error(`there is a material '${edit.to}' already`);
      return { model: renameMaterial(model, edit.from, edit.to) };
    }
    case 'settings': {
      const other = Object.keys(edit.set).filter((k) => !SETTINGS.includes(k));
      if (other.length) throw new Error(`not a setting: ${other.join(', ')}`);
      return { model: Object.fromEntries(Object.entries({ ...model, ...patchOf(edit.set) }).filter(([, v]) => v !== undefined)) as unknown as Model };
    }
    case 'addModel': {
      idsIn(edit.group ?? '');
      if (edit.model === model.id) throw new Error('a model cannot have a copy of itself');
      const made = addModel(model, find(edit.model), edit.group);
      if (made.model === model) throw new Error(`nothing of '${edit.model}' can be added`);
      return made;
    }
  }
}

/** All the edits, or an error that names the one that cannot be made. made: the paths of new and renamed parts. */
export function applyEdits(model: Model, edits: readonly Edit[], find: (id: string) => Model): { model: Model; made: string[] } {
  let now = model;
  const made: string[] = [];
  for (const [i, edit] of edits.entries()) {
    try {
      const { model: next, path } = applyOne(now, edit, find);
      parseModel(next);
      now = next;
      if (path) made.push(path);
    } catch (e) {
      const why = e instanceof ModelError ? e.problems.join('; ') : e instanceof Error ? e.message : String(e);
      throw new Error(`Nothing was changed: edit ${i + 1} of ${edits.length} (${edit.do}): ${why}`);
    }
  }
  return { model: now, made };
}
