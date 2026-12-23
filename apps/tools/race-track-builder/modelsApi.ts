// The model editor's part of the builder's dev server (docs/MODELS.md). Behind vite.config.ts's guard.
import { readFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { MODEL_ID } from '../../../packages/core/src/model/modelJson.ts';
import { GLB_DIR, IMPORTED_DIR, SURFACES_DIR } from '../asset-pipeline/models/modelFiles.ts';
import { importedPieces, importModel, listModels, listSurfaces, saveModel, type ImportRequest, type ModelDirs } from './modelFiles.ts';

const core = fileURLToPath(new URL('../../../packages/core/src/', import.meta.url));
const dirs: ModelDirs = { models: join(core, 'data/models'), registry: join(core, 'model/models.ts'), glbs: GLB_DIR, surfaces: SURFACES_DIR, imported: IMPORTED_DIR };
/** The largest outside model taken in, bytes. */
const MAX_IMPORT = 40e6;

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}
const nameIn = (req: IncomingMessage) => decodeURIComponent((req.url ?? '/').replace(/^\//, '').split('?')[0]);
const isModelFile = (file: string) => normalize(dirname(file)) === normalize(dirs.models) && file.endsWith('.json');

/**
 * GET /builder-api/models: the model files as they are on disk; PUT /builder-api/models/<id>
 * writes one with its glTF files, and lists a new one in the game. GET /builder-api/surfaces:
 * the pictures' names; /builder-api/surfaces/<file>: one. POST /builder-api/import/<id>: takes in an
 * outside .glb (the body; ImportRequest in the address) and answers with its first model file;
 * GET /builder-api/pieces/<file>: what is in one. A model file changed on disk (by an
 * agent, or git) is told to the open editors as 'models:changed'.
 */
export const modelsApi = (): Plugin => ({
  name: 'models-api',
  apply: 'serve',
  // The server's own code reads the game's models too, so Vite takes their files for its settings:
  // each save would start it again and load the page again, losing the undo. A new model still does
  // (models.ts), as maps are checked against the list of kinds.
  configResolved({ configFileDependencies: files }) {
    files.splice(0, files.length, ...files.filter((f) => !isModelFile(f)));
  },
  // The editor takes the change itself; a page reload would lose its undo.
  handleHotUpdate({ file, modules }) {
    return isModelFile(file) || normalize(file) === normalize(dirs.registry) ? [] : modules;
  },
  configureServer(server) {
    server.watcher.add(dirs.models);
    const changed = (file: string) => { if (isModelFile(file)) server.ws.send({ type: 'custom', event: 'models:changed' }); };
    for (const event of ['add', 'change', 'unlink'] as const) server.watcher.on(event, changed);

    server.middlewares.use('/builder-api/import', (req, res) => {
      const fail = (e: unknown) => send(res, 400, { error: e instanceof Error ? e.message : String(e) });
      if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (chunk: Buffer) => { if ((size += chunk.length) <= MAX_IMPORT) chunks.push(chunk); });
      req.on('end', () => {
        try {
          if (size > MAX_IMPORT) throw new Error(`larger than ${MAX_IMPORT / 1e6} MB`);
          const { longest, ...about } = Object.fromEntries(new URL(req.url ?? '/', 'http://localhost').searchParams);
          send(res, 200, importModel(dirs, nameIn(req), Buffer.concat(chunks), { ...about, ...(longest ? { longest: Number(longest) } : {}) } as unknown as ImportRequest));
        } catch (e) {
          fail(e);
        }
      });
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
        if (req.method !== 'PUT' || !MODEL_ID.test(id)) return send(res, 404, { error: 'not found' });
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => { chunks.push(chunk); });
        req.on('end', () => {
          try {
            send(res, 200, saveModel(dirs, id, Buffer.concat(chunks).toString('utf8')));
          } catch (e) {
            send(res, 400, { error: e instanceof Error ? e.message : String(e) });
          }
        });
      } catch (e) {
        send(res, 500, { error: e instanceof Error ? e.message : String(e) });
      }
    });
    server.middlewares.use('/builder-api/surfaces', (req, res) => {
      const names = listSurfaces(dirs.surfaces), name = (req.url ?? '/').replace(/^\//, '').split('?')[0];
      if (!name) {
        res.setHeader('Content-Type', 'application/json');
        return void res.end(JSON.stringify(names));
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
