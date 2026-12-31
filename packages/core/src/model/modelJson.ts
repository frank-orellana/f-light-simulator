// A model as its file (packages/core/src/data/models/*.json): fields in a fixed order and a
// part to a line, so a saved model diffs well in review.
import type { Model, ModelAircraft, ModelMaterial, ModelPart, ModelSource } from './model.ts';

/** An id a model file may have, as its name: a lower case letter, then letters and digits. */
export const MODEL_ID = /^[a-z][A-Za-z0-9]{0,62}$/;

/** A part's fields in the file's order; `parts` goes last, a line each. */
const PART_KEYS = [
  'id', 'shape', 'from', 'piece', 'at', 'heading', 'pitch', 'roll', 'size', 'bevel', 'radius', 'stretch', 'dome', 'topRadius', 'hole', 'height', 'path', 'outline', 'profile', 'arc', 'sides', 'flutes', 'thickness',
  'span', 'chord', 'tipChord', 'sweep', 'airfoil', 'thicknessRatio', 'inside', 'controls', 'sections', 'clumps', 'crops', 'upright', 'drape',
  'material', 'faces', 'repeat', 'mirror', 'solid', 'role', 'moves', 'mass', 'seen', 'detail',
];
const MATERIAL_KEYS: readonly (keyof ModelMaterial)[] = ['colour', 'rough', 'metal', 'glow', 'opacity', 'bothSides', 'texture'];
const SOURCE_KEYS: readonly (keyof ModelSource)[] = ['origin', 'licence', 'author', 'url', 'credit', 'file'];

const AIRCRAFT_KEYS: readonly (keyof ModelAircraft)[] = ['mass', 'balance', 'motor', 'battery', 'mixer', 'spoilers'];

/** JSON on one line, with a space after each comma and colon and inside braces. */
function line(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(line).join(', ')}]`;
  if (typeof v === 'object' && v !== null) return `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${line(x)}`).join(', ')} }`;
  return JSON.stringify(v);
}
const fields = (v: object, keys: readonly string[]) =>
  keys.filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}: ${line((v as Record<string, unknown>)[k])}`).join(', ');

function partLines(part: ModelPart, indent: string): string {
  const own = `${indent}{ ${fields(part, PART_KEYS)}`;
  if (part.shape !== 'group') return `${own} }`;
  return `${own}, "parts": [\n${part.parts.map((p) => partLines(p, `${indent}  `)).join(',\n')}\n${indent}] }`;
}

export function modelToJson(model: Model): string {
  const out = [
    `"version": ${model.version}`,
    `"id": ${JSON.stringify(model.id)}`,
    ...(model.category ? [`"category": ${JSON.stringify(model.category)}`] : []),
    ...(model.themes ? [`"themes": ${line(model.themes)}`] : []),
    `"source": { ${fields(model.source, SOURCE_KEYS)} }`,
    ...(model.includes ? [`"includes": [\n${model.includes.map((v) => `    { ${fields(v, SOURCE_KEYS)} }`).join(',\n')}\n  ]`] : []),
    ...(model.placing ? [`"placing": { ${fields(model.placing, ['surface', 'stretch', 'bends'])} }`] : []),
    ...(model.aircraft ? [`"aircraft": { ${fields(model.aircraft, AIRCRAFT_KEYS)} }`] : []),
    `"materials": {\n${Object.entries(model.materials).map(([name, m]) => `    ${JSON.stringify(name)}: { ${fields(m, MATERIAL_KEYS)} }`).join(',\n')}\n  }`,
    `"parts": [\n${model.parts.map((p) => partLines(p, '    ')).join(',\n')}\n  ]`,
  ];
  return `{\n  ${out.join(',\n  ')}\n}\n`;
}
