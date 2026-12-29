// The glTF files of the model files (docs/MODELS.md): written by build.ts for `pnpm models`, and
// by the model editor's server when it saves one. No Blender.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { filesOf, needsGlb, type Model, type ModelPart } from '../../../../packages/core/src/model/model.ts';
import type { Pieces } from '../../../../packages/core/src/model/mesh.ts';
import { modelGlb } from './glb.ts';
import { glbPieces } from './readGlb.ts';

const root = join(import.meta.dirname, '../../../..');
/** The game's: props/ for models with pieces from outside or pictures (props.ts modelKind), aircraft/ for what flies (aircraft.ts, look.model). */
export const GLB_DIR = join(root, 'apps/web/public/models');
/** The pictures materials name. */
export const SURFACES_DIR = join(import.meta.dirname, 'surfaces');

/** The outside models that mesh parts are pieces of, as they came. */
export const IMPORTED_DIR = join(import.meta.dirname, 'imported');

/** What a model's mesh parts look like; throws, naming it, on a piece its file does not have. */
export function piecesOf(model: Model, imported = IMPORTED_DIR): Pieces | undefined {
  const files = filesOf(model);
  if (!files.length) return undefined;
  const pieces = new Map(files.flatMap((file) => [...glbPieces(readFileSync(join(imported, file)), file)]));
  const check = (parts: readonly ModelPart[]) => {
    for (const p of parts) {
      if (p.shape === 'group') check(p.parts);
      else if (p.shape === 'mesh' && !pieces.has(p.piece)) throw new Error(`${p.id}: no piece ${p.piece}`);
    }
  };
  check(model.parts);
  return pieces;
}

/**
 * A model's files, in GLB_DIR, and their bytes: high for an aircraft; for maps, high and low detail, only
 * with pieces from outside or pictures, as the game draws the others from the model file.
 */
export function glbFiles(model: Model, surfaces = SURFACES_DIR, imported = IMPORTED_DIR): { name: string; bytes: Uint8Array }[] {
  const read = (file: string) => readFileSync(join(surfaces, file)), pieces = piecesOf(model, imported);
  return [
    ...(model.placing && needsGlb(model) ? (['high', 'low'] as const).map((detail) => ({ name: `props/${model.id}${detail === 'low' ? '-low' : ''}.glb`, bytes: modelGlb(model, detail, read, pieces) })) : []),
    ...(model.aircraft ? [{ name: `aircraft/${model.id}.glb`, bytes: modelGlb(model, 'high', read, pieces) }] : []),
  ];
}

/** Writes them, and returns a line about each. */
export function writeGlbs(model: Model, dir = GLB_DIR, surfaces = SURFACES_DIR, imported = IMPORTED_DIR): string[] {
  return glbFiles(model, surfaces, imported).map(({ name, bytes }) => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), bytes);
    return `MODEL ${name} bytes=${bytes.length}`;
  });
}
