// The model files the builder's dev server reads and writes (vite.config.ts; docs/MODELS.md):
// packages/core/src/data/models, the list of them in model/models.ts, and their glTF files.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_ID, modelToJson } from '../../../packages/core/src/model/modelJson.ts';
import { parseModel } from '../../../packages/core/src/model/model.ts';
import { writeGlbs } from '../asset-pipeline/models/modelFiles.ts';

export interface ModelDirs {
  /** The model files. */
  models: string;
  /** model/models.ts. */
  registry: string;
  /** Where their glTF files go, and the pictures their materials name. */
  glbs: string;
  surfaces: string;
}

const idsIn = (models: string) => readdirSync(models).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();

/** model/models.ts for these models: written whole, in id order. */
export const registrySource = (ids: readonly string[]) => `// The built-in models (packages/core/src/data/models), checked when loaded. Written by the
// model editor when it saves a new one; by hand, add its import and its name to the list.
${ids.map((id) => `import ${id}Json from '../data/models/${id}.json' with { type: 'json' };`).join('\n')}
import { parseModel, type Model } from './model.ts';

export const MODELS: readonly Model[] = [${ids.map((id) => `${id}Json`).join(', ')}].map(parseModel);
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
  writeGlbs(model, dirs.glbs, dirs.surfaces);
  writeFileSync(join(dirs.models, `${id}.json`), modelToJson(model));
  const source = registrySource(idsIn(dirs.models));
  if (!existsSync(dirs.registry) || readFileSync(dirs.registry, 'utf8') !== source) writeFileSync(dirs.registry, source);
  return { saved: id, new: isNew };
}
