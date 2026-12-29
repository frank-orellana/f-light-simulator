// The model files the builder's dev server reads and writes (vite.config.ts; docs/MODELS.md):
// packages/core/src/data/models, the list of them in model/models.ts, and their glTF files.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { DETAILS } from '../../../packages/core/src/levels.ts';
import { MODEL_ID, modelToJson } from '../../../packages/core/src/model/modelJson.ts';
import { filesOf, parseModel, type Model, type ModelSource } from '../../../packages/core/src/model/model.ts';
import { addModels, findProp, glbName, removeModel } from '../../../packages/core/src/props.ts';
import { writeGlbs } from '../asset-pipeline/models/modelFiles.ts';
import { glbPieces, importGlb } from '../asset-pipeline/models/readGlb.ts';
import { spanishNames, withName, withoutName } from './modelNamesFile.ts';
import { referencesTo, type References } from './modelReferences.ts';

export interface ModelDirs {
  /** The repo: where a model's uses are looked for. */
  root: string;
  /** The model files. */
  models: string;
  /** model/models.ts. */
  registry: string;
  /** Where their glTF files go, and the pictures their materials name. */
  glbs: string;
  surfaces: string;
  /** The outside .glb files that models are made from. */
  imported: string;
  /** The Spanish names (src/i18n/modelNames.es.ts). */
  names: string;
  /** Where deleted models' files are kept; Git ignores it. */
  deleted: string;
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

/** The most a picture added here may weigh, bytes: it goes inside every model that uses it. */
const MAX_PICTURE = 1e6;
/** Where each picture is from, a line each. */
const picturesList = (dirs: ModelDirs) => join(dirs.surfaces, 'README.md');
const lineOf = (name: string) => `- \`${name}\`: `;
const typeOf = (bytes: Uint8Array) => (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'jpg'
  : [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => bytes[i] === v) ? 'png' : undefined);

/** The pictures with what each weighs, bytes, and where it is from: 'own', a CC0 one's page, or none when the README has no line for it. */
export function describeSurfaces(dirs: ModelDirs) {
  const list = picturesList(dirs), lines = existsSync(list) ? readFileSync(list, 'utf8').split(/\r?\n/) : [];
  return listSurfaces(dirs.surfaces).map((file) => {
    const line = lines.find((l) => l.startsWith(lineOf(file)))?.slice(lineOf(file).length).trim();
    const from = line === 'our own' ? 'own' : /<(https:\/\/[^>]+)>/.exec(line ?? '')?.[1];
    return { file, bytes: statSync(join(dirs.surfaces, file)).size, ...(from ? { from } : {}) };
  });
}

/**
 * Keeps a picture for materials to name, and where it is from in the pictures' README: the page of a CC0
 * one, or none for our own. Returns its file name. Throws, with nothing written, on a name that is no
 * plain word ('id') or is there already ('taken'), what is no PNG or JPEG ('picture'), one that is too
 * large ('large'), and a page that is no address ('page').
 */
export function addSurface(dirs: ModelDirs, id: string, bytes: Uint8Array, page = ''): string {
  if (!MODEL_ID.test(id)) throw new Error('id');
  const type = typeOf(bytes), name = `${id}.${type}`;
  if (!type) throw new Error('picture');
  if (bytes.length > MAX_PICTURE) throw new Error('large');
  if (page && !/^https:\/\/[^\s<>()`]+$/.test(page)) throw new Error('page');
  if (listSurfaces(dirs.surfaces).some((f) => f.replace(/\.\w+$/, '').toLowerCase() === id.toLowerCase())) throw new Error('taken');
  const list = picturesList(dirs), before = existsSync(list) ? readFileSync(list, 'utf8').trimEnd() + '\n' : '';
  writeFileSync(join(dirs.surfaces, name), bytes);
  writeFileSync(list, `${before}${lineOf(name)}${page ? `CC0, <${page}>` : 'our own'}\n`);
  return name;
}

function writeRegistry(dirs: ModelDirs) {
  const source = registrySource(idsIn(dirs.models));
  if (!existsSync(dirs.registry) || readFileSync(dirs.registry, 'utf8') !== source) writeFileSync(dirs.registry, source);
}

/** Whether a new model cannot have this id: a road's, or a model's in any capitals. */
export const isTaken = (dirs: ModelDirs, id: string) => findProp(id)?.placement === 'road'
  || idsIn(dirs.models).some((other) => other.toLowerCase() === id.toLowerCase());

/**
 * Writes a model the editor sent, checked again here: its file, its two glTF files, and a new
 * one into the list, with its Spanish name. Throws, with nothing written, on a wrong model, another
 * id ('id'), a new one whose id is a road's or differs from another's only in capitals ('taken': one
 * file on Windows), or a new one with no Spanish name ('name') or another's ('nameTaken').
 */
export function saveModel(dirs: ModelDirs, id: string, body: string, spanish = '') {
  const model = parseModel(JSON.parse(body));
  if (model.id !== id || !MODEL_ID.test(id)) throw new Error('id');
  const isNew = !idsIn(dirs.models).includes(id);
  if (isNew && isTaken(dirs, id)) throw new Error('taken');
  const names = readFileSync(dirs.names, 'utf8'), known = spanishNames(names), name = spanish.trim();
  const toName = isNew && !Object.hasOwn(known, id);
  if (toName && !name) throw new Error('name');
  if (toName && Object.values(known).includes(name)) throw new Error('nameTaken');
  // First what can fail (a picture that is not there).
  for (const { texture } of Object.values(model.materials)) {
    if (texture && !existsSync(join(dirs.surfaces, texture.file))) throw new Error(`${texture.file}: no such picture`);
  }
  writeGlbs(model, dirs.glbs, dirs.surfaces, dirs.imported);
  writeFileSync(join(dirs.models, `${id}.json`), modelToJson(model));
  writeRegistry(dirs);
  if (toName) writeFileSync(dirs.names, withName(names, id, name, model.category));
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
  if (isTaken(dirs, id)) throw new Error('taken');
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

/** Why a model was not deleted: what uses it, or code that only mentions its name. */
export class ModelInUse extends Error {
  references: References;
  constructor(references: References) {
    super('inUse');
    this.references = references;
  }
}

const picturesOf = (model: Model) => Object.values(model.materials).flatMap(({ texture }) => (texture ? [texture.file] : []));

/**
 * Deletes a model: its file, its line in the list, its glTF files, the outside file and pictures no
 * other model has (with its line in their README), and its Spanish name. Its files are kept in 'deleted', in the folders they had.
 * Throws, with nothing deleted, on an id that is no model ('id'), and ModelInUse while something uses
 * it. Code and tests that only mention its name (it may be an ordinary word) stop it too, until the
 * caller has looked at them (mentionsChecked).
 */
export function deleteModel(dirs: ModelDirs, id: string, mentionsChecked = false) {
  if (!MODEL_ID.test(id) || !idsIn(dirs.models).includes(id)) throw new Error('id');
  const references = referencesTo(dirs, id);
  if (references.uses.length || (references.mentions.length && !mentionsChecked)) throw new ModelInUse(references);
  const models = listModels(dirs.models).map(parseModel), model = models.find((m) => m.id === id)!, others = models.filter((m) => m !== model);
  const only = (of: (m: Model) => string[]) => [...new Set(of(model))].filter((file) => !others.some((m) => of(m).includes(file)));
  const files = [
    join(dirs.models, `${id}.json`),
    ...[...DETAILS.map((level) => glbName(id, level)), `aircraft/${id}.glb`, `aircraft/${id}-thumb.png`].map((file) => join(dirs.glbs, file)),
    ...only(filesOf).map((file) => join(dirs.imported, file)),
    ...only(picturesOf).map((file) => join(dirs.surfaces, file)),
  ].filter((file) => existsSync(file));
  const names = readFileSync(dirs.names, 'utf8'), name = spanishNames(names)[id];
  const kept = join(dirs.deleted, `${id}-${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}`);
  // All copied before any is deleted.
  for (const file of files) {
    const to = join(kept, relative(dirs.root, file));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(file, to);
  }
  if (name) writeFileSync(join(kept, 'spanish-name.txt'), `${name}\n`);
  for (const file of files) rmSync(file);
  const list = picturesList(dirs), gone = only(picturesOf).map(lineOf);
  if (gone.length && existsSync(list)) writeFileSync(list, readFileSync(list, 'utf8').split('\n').filter((line) => !gone.some((start) => line.startsWith(start))).join('\n'));
  writeRegistry(dirs);
  writeFileSync(dirs.names, withoutName(names, id));
  removeModel(id);
  return { deleted: id, files: files.map((file) => relative(dirs.root, file).replaceAll('\\', '/')), kept };
}
