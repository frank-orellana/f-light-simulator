// The model editor's part of the builder's dev server (docs/MODELS.md). Behind vite.config.ts's guard.
import { readFileSync } from 'node:fs';
import { basename, dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { MODEL_ID } from '../../../packages/core/src/model/modelJson.ts';
import { parseModel } from '../../../packages/core/src/model/model.ts';
import { addModels, removeModel } from '../../../packages/core/src/props.ts';
import { GLB_DIR, IMPORTED_DIR, SURFACES_DIR } from '../asset-pipeline/models/modelFiles.ts';
import { mapLibrary } from '../mapLibrary.ts';
import { library, trackStore } from '../trackLibrary.ts';
import { editorWindows } from './editorWindows.ts';
import { modelMcp } from './modelMcp.ts';
import { addSurface, deleteModel, describeSurfaces, importedPieces, importModel, listModels, listSurfaces, ModelInUse, saveModel, type ImportRequest, type ModelDirs } from './modelFiles.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url)), core = join(root, 'packages/core/src');
const dirs: ModelDirs = {
  root, models: join(core, 'data/models'), registry: join(core, 'model/models.ts'), glbs: GLB_DIR, surfaces: SURFACES_DIR, imported: IMPORTED_DIR,
  names: fileURLToPath(new URL('src/i18n/modelNames.es.ts', import.meta.url)), deleted: join(root, '.cache/deleted-models'),
};
/** Every map and course, a draft before what is released, with what it places. */
const places = () => [
  ...mapLibrary(root).map(({ layer }) => ({ name: `map ${layer.map}`, objects: layer })),
  ...library(trackStore(root)).map(({ track }) => ({ name: `course ${track.id}`, objects: track.scenery })),
];
/** The largest outside model taken in, bytes. */
const MAX_IMPORT = 40e6;

/** A request's body, up to a size. */
const bodyOf = (req: IncomingMessage, most: number) => new Promise<Buffer>((done, failed) => {
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => { if ((size += chunk.length) <= most) chunks.push(chunk); });
  req.on('error', failed);
  req.on('end', () => (size > most ? failed(new Error(`larger than ${most / 1e6} MB`)) : done(Buffer.concat(chunks))));
});

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}
const nameIn = (req: IncomingMessage) => decodeURIComponent((req.url ?? '/').replace(/^\//, '').split('?')[0]);
const queryOf = (req: IncomingMessage) => new URL(req.url ?? '/', 'http://localhost').searchParams;
const isModelFile = (file: string) => normalize(dirname(file)) === normalize(dirs.models) && file.endsWith('.json');
/** The files that a new or deleted model changes besides its own. */
const isList = (file: string) => [dirs.registry, dirs.names].some((f) => normalize(f) === normalize(file));

/** Keeps this server's own list of what a map can place (props.ts) as the files are: a Git pull changes them too. */
function follow(file: string, gone: boolean) {
  if (gone) return removeModel(basename(file, '.json'));
  try {
    addModels([parseModel(JSON.parse(readFileSync(file, 'utf8')))]);
  } catch { /* half written, or wrong: the editor says what */ }
}

/**
 * GET /builder-api/models: the model files as they are on disk; PUT /builder-api/models/<id>
 * writes one with its glTF files, and lists a new one in the game with its Spanish name (?es=);
 * DELETE /builder-api/models/<id> deletes one, or answers 409 with what uses it (?checked=1: though
 * code mentions its name). GET /builder-api/surfaces: the pictures, what each weighs and where it is from; /builder-api/surfaces/<file>: one;
 * POST /builder-api/surfaces/<name>?page=: keeps a new one (the body), and answers with its file name. POST /builder-api/import/<id>: takes in an
 * outside .glb (the body; ImportRequest in the address) and answers with its first model file;
 * GET /builder-api/pieces/<file>: what is in one. A model file changed on disk (by an
 * agent, or git) is told to the open editors as 'models:changed'; a new or deleted one to the track
 * builder's pages as 'models:list'. /mcp: the same for an agent, with the open editor (modelMcp.ts).
 */
export const modelsApi = (): Plugin => ({
  name: 'models-api',
  apply: 'serve',
  // The server's own code reads the game's models too, so Vite takes their files for its settings:
  // each save would start it again and load the page again, losing the undo and an agent's connection.
  // follow() keeps what the server knows of them.
  configResolved({ configFileDependencies: files }) {
    files.splice(0, files.length, ...files.filter((f) => !isModelFile(f) && !isList(f)));
  },
  // The editor takes the change itself; a page reload would lose its undo.
  handleHotUpdate({ file, modules, server }) {
    if (normalize(file) === normalize(dirs.registry)) server.ws.send({ type: 'custom', event: 'models:list' });
    return isModelFile(file) || isList(file) ? [] : modules;
  },
  configureServer(server) {
    server.watcher.add([dirs.models, dirs.registry]);
    for (const event of ['add', 'change', 'unlink'] as const) {
      server.watcher.on(event, (file: string) => {
        if (!isModelFile(file)) return;
        follow(file, event === 'unlink');
        server.ws.send({ type: 'custom', event: 'models:changed' });
      });
    }

    server.middlewares.use('/mcp', modelMcp({
      dirs, places, windows: editorWindows(server), url: () => `${(server.resolvedUrls?.local[0] ?? 'http://localhost:5180/').replace(/\/$/, '')}/?model`,
    }));
    server.middlewares.use('/builder-api/import', (req, res) => {
      const fail = (e: unknown) => send(res, 400, { error: e instanceof Error ? e.message : String(e) });
      if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
      bodyOf(req, MAX_IMPORT).then((glb) => {
        const { longest, ...about } = Object.fromEntries(queryOf(req));
        send(res, 200, importModel(dirs, nameIn(req), glb, { ...about, ...(longest ? { longest: Number(longest) } : {}) } as unknown as ImportRequest));
      }).catch(fail);
    });
    server.middlewares.use('/builder-api/pieces', (req, res) => {
      try {
        const pieces = importedPieces(dirs, nameIn(req));
        send(res, pieces ? 200 : 404, pieces ?? { error: 'not found' });
      } catch (e) {
        send(res, 500, { error: e instanceof Error ? e.message : String(e) });
      }
    });
    server.middlewares.use('/builder-api/models', (req, res) => {
      try {
        const id = nameIn(req);
        if (req.method === 'GET' && !id) return send(res, 200, listModels(dirs.models));
        if (req.method === 'DELETE') {
          try {
            return send(res, 200, deleteModel(dirs, id, queryOf(req).get('checked') === '1'));
          } catch (e) {
            if (e instanceof ModelInUse) return send(res, 409, { error: e.message, ...e.references });
            return send(res, 400, { error: e instanceof Error ? e.message : String(e) });
          }
        }
        if (req.method !== 'PUT' || !MODEL_ID.test(id)) return send(res, 404, { error: 'not found' });
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => { chunks.push(chunk); });
        req.on('end', () => {
          try {
            send(res, 200, saveModel(dirs, id, Buffer.concat(chunks).toString('utf8'), queryOf(req).get('es') ?? ''));
          } catch (e) {
            send(res, 400, { error: e instanceof Error ? e.message : String(e) });
          }
        });
      } catch (e) {
        send(res, 500, { error: e instanceof Error ? e.message : String(e) });
      }
    });
    server.middlewares.use('/builder-api/surfaces', (req, res) => {
      if (req.method === 'POST') {
        bodyOf(req, MAX_IMPORT).then((bytes) => send(res, 200, addSurface(dirs, nameIn(req), bytes, queryOf(req).get('page') ?? '')))
          .catch((e: unknown) => send(res, 400, { error: e instanceof Error ? e.message : String(e) }));
        return;
      }
      const names = listSurfaces(dirs.surfaces), name = (req.url ?? '/').replace(/^\//, '').split('?')[0];
      if (!name) {
        res.setHeader('Content-Type', 'application/json');
        return void res.end(JSON.stringify(describeSurfaces(dirs)));
      }
      // Only a name on the list: never a path.
      if (!names.includes(name)) {
        res.statusCode = 404;
        return void res.end();
      }
      res.setHeader('Content-Type', extname(name).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg');
      res.end(readFileSync(join(dirs.surfaces, name)));
    });
  },
});
