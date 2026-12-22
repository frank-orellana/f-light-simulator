// The glTF files of the model files (docs/MODELS.md): written by build.ts for `pnpm models`, and
// by the model editor's server when it saves one. No Blender.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Model } from '../../../../packages/core/src/model/model.ts';
import { modelGlb } from './glb.ts';

const root = join(import.meta.dirname, '../../../..');
/** Where the game loads them from (props.ts modelKind). */
export const GLB_DIR = join(root, 'apps/web/public/models/props');
/** The pictures materials name. */
export const SURFACES_DIR = join(import.meta.dirname, 'surfaces');

/** The files of a model for maps, high and low detail: their names and bytes. None for an aircraft (build.ts makes those). */
export function glbFiles(model: Model, surfaces = SURFACES_DIR): { name: string; bytes: Uint8Array }[] {
  if (!model.placing) return [];
  const read = (file: string) => readFileSync(join(surfaces, file));
  return [
    { name: `${model.id}.glb`, bytes: modelGlb(model, 'high', read) },
    { name: `${model.id}-low.glb`, bytes: modelGlb(model, 'low', read) },
  ];
}

/** Writes them, and returns a line about each. */
export function writeGlbs(model: Model, dir = GLB_DIR, surfaces = SURFACES_DIR): string[] {
  mkdirSync(dir, { recursive: true });
  return glbFiles(model, surfaces).map(({ name, bytes }) => {
    writeFileSync(join(dir, name), bytes);
    return `MODEL ${name} bytes=${bytes.length}`;
  });
}
