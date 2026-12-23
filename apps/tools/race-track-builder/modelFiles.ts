// The model files the builder's dev server reads and writes (vite.config.ts; docs/MODELS.md):
// packages/core/src/data/models, the list of them in model/models.ts, and their glTF files.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_ID, modelToJson } from '../../../packages/core/src/model/modelJson.ts';
import { parseModel, type ModelSource } from '../../../packages/core/src/model/model.ts';
import { addModels } from '../../../packages/core/src/props.ts';
import { writeGlbs } from '../asset-pipeline/models/modelFiles.ts';
import { glbPieces, importGlb } from '../asset-pipeline/models/readGlb.ts';

export interface ModelDirs {
  /** The model files. */
  models: string;
  /** model/models.ts. */
  registry: string;
  /** Where their glTF files go, and the pictures their materials name. */
  glbs: string;
  surfaces: string;
  /** The outside .glb files that models are made from. */
  imported: string;
}

const idsIn = (models: string) => readdirSync(models).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();

/** model/models.ts for these models: written whole, in id order. */
export const registrySource = (ids: readonly string[]) => `// The built-in models (packages/core/src/data/models), checked and put in the catalogue (props.ts)
// when imported: by tools and tests. The game loads only those its maps use (delivery.ts). Written by
// the model editor when it saves a new one; by hand, add its import and its name to the list.
${ids.map((id) => `import ${id}Json from '../data/models/${id}.json' with { type: 'json' };`).join('\n')}
import { addModels } from '../props.ts';
import { parseModel, type Model } from './model.ts';

export const MODELS: readonly Model[] = addModels([${ids.map((id) => `${id}Json`).join(', ')}].map(parseModel));
`;

/** Every model file, read, in id order. Throws, naming it, on one that is not JSON. */
export const listModels = (models: string): unknown[] => idsIn(models).map((id) => {
  try {
    return JSON.parse(readFileSync(join(models, `${id}.json`), 'utf8'));
  } catch (e) {
    throw new Error(`${id}.json: ${e instanceof Error ? e.message : String(e)}`);
  }
});

/** The pictures a material can name. */
export const listSurfaces = (surfaces: string) => readdirSync(surfaces).filter((f) => /\.(jpe?g|png)$/i.test(f)).sort();

/**
 * Writes a model the editor sent, checked again here: its file, its two glTF files, and a new
 * one into the list. Throws, with nothing written, on a wrong model, another id ('id'), or a new
 * one whose name differs from another's only in capitals ('taken': one file on Windows).
 */
export function saveModel(dirs: ModelDirs, id: string, body: string) {
  const model = parseModel(JSON.parse(body));
  if (model.id !== id || !MODEL_ID.test(id)) throw new Error('id');
  const isNew = !idsIn(dirs.models).includes(id);
  if (isNew && idsIn(dirs.models).some((other) => other.toLowerCase() === id.toLowerCase())) throw new Error('taken');
  // First what can fail (a picture that is not there).
  for (const { texture } of Object.values(model.materials)) {
    if (texture && !existsSync(join(dirs.surfaces, texture.file))) throw new Error(`${texture.file}: no such picture`);
  }
  writeGlbs(model, dirs.glbs, dirs.surfaces, dirs.imported);
  writeFileSync(join(dirs.models, `${id}.json`), modelToJson(model));
  const source = registrySource(idsIn(dirs.models));
  if (!existsSync(dirs.registry) || readFileSync(dirs.registry, 'utf8') !== source) writeFileSync(dirs.registry, source);
  addModels([model]); // so a map or course saved next can place it
  return { saved: id, new: isNew };
}

const LICENCE_NAMES: Partial<Record<ModelSource['licence'], string>> = { 'CC-BY-3.0': 'CC BY 3.0', 'CC-BY-4.0': 'CC BY 4.0' };

export interface ImportRequest extends Omit<ModelSource, 'credit' | 'file'> { title?: string; longest?: number }

/**
 * Takes in an outside .glb as the model 'id': keeps the file and its pictures, and returns the first
 * model file, not saved yet. Throws, with nothing written, on a file that cannot be read, a wrong or
 * taken name, or a licence whose credit cannot be written.
 */
export function importModel(dirs: ModelDirs, id: string, glb: Uint8Array, { title, longest, ...source }: ImportRequest) {
  if (!MODEL_ID.test(id)) throw new Error('id');
  if (idsIn(dirs.models).some((other) => other.toLowerCase() === id.toLowerCase())) throw new Error('taken');
  const licence = LICENCE_NAMES[source.licence];
  if (licence && !(title && source.author && source.url)) throw new Error('credit');
  const credit = licence ? `"${title!}" by ${source.author!} (${source.url!}), ${licence}, changed` : undefined;
  const { model, pictures } = importGlb(glb, { id, longest, source: { ...source, ...(credit ? { credit } : {}) } });
  mkdirSync(dirs.imported, { recursive: true });
  writeFileSync(join(dirs.imported, model.source.file!), glb);
  for (const { name, bytes } of pictures) writeFileSync(join(dirs.surfaces, name), bytes);
  return model;
}

/** An imported file's pieces for the editor to draw; undefined: no such file. */
export function importedPieces(dirs: ModelDirs, file: string) {
  // Only a name on the list: never a path.
  if (!existsSync(dirs.imported) || !readdirSync(dirs.imported).includes(file)) return undefined;
  return Object.fromEntries(glbPieces(readFileSync(join(dirs.imported, file)), file));
}
