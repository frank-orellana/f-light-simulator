// The glTF files of the model files (docs/MODELS.md): written by build.ts for `pnpm models`, and
// by the model editor's server when it saves one. No Blender.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Model } from '../../../../packages/core/src/model/model.ts';
import { modelGlb } from './glb.ts';

const root = join(import.meta.dirname, '../../../..');
/** The game's models: props/ for maps (props.ts modelKind), aircraft/ for what flies (aircraft.ts, look.model). */
export const GLB_DIR = join(root, 'apps/web/public/models');
/** The pictures materials name. */
export const SURFACES_DIR = join(import.meta.dirname, 'surfaces');

/** A model's files, in GLB_DIR, and their bytes: high and low detail for maps, high for an aircraft. */
export function glbFiles(model: Model, surfaces = SURFACES_DIR): { name: string; bytes: Uint8Array }[] {
  const read = (file: string) => readFileSync(join(surfaces, file));
  return [
    ...(model.placing ? (['high', 'low'] as const).map((detail) => ({ name: `props/${model.id}${detail === 'low' ? '-low' : ''}.glb`, bytes: modelGlb(model, detail, read) })) : []),
    ...(model.aircraft ? [{ name: `aircraft/${model.id}.glb`, bytes: modelGlb(model, 'high', read) }] : []),
  ];
}

/** Writes them, and returns a line about each. */
export function writeGlbs(model: Model, dir = GLB_DIR, surfaces = SURFACES_DIR): string[] {
  return glbFiles(model, surfaces).map(({ name, bytes }) => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), bytes);
    return `MODEL ${name} bytes=${bytes.length}`;
  });
}
