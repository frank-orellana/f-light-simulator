// The model editor's part of the builder's dev server (docs/MODELS.md). Behind vite.config.ts's guard.
import { readFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { MODEL_ID } from '../../../packages/core/src/model/modelJson.ts';
import { GLB_DIR, SURFACES_DIR } from '../asset-pipeline/models/modelFiles.ts';
import { listModels, listSurfaces, saveModel, type ModelDirs } from './modelFiles.ts';

const core = fileURLToPath(new URL('../../../packages/core/src/', import.meta.url));
const dirs: ModelDirs = { models: join(core, 'data/models'), registry: join(core, 'model/models.ts'), glbs: GLB_DIR, surfaces: SURFACES_DIR };
const isModelFile = (file: string) => normalize(dirname(file)) === normalize(dirs.models) && file.endsWith('.json');

/**
 * GET /builder-api/models: the model files as they are on disk; PUT /builder-api/models/<id>
 * writes one with its glTF files, and lists a new one in the game. GET /builder-api/surfaces:
 * the pictures' names; /builder-api/surfaces/<file>: one. A model file changed on disk (by an
 * agent, or git) is told to the open editors as 'models:changed'.
 */
export const modelsApi = (): Plugin => ({
  name: 'models-api',
  apply: 'serve',
  // The editor takes the change itself; a page reload would lose its undo.
  handleHotUpdate({ file, modules }) {
    return isModelFile(file) || normalize(file) === normalize(dirs.registry) ? [] : modules;
  },
  configureServer(server) {
    server.watcher.add(dirs.models);
    const changed = (file: string) => { if (isModelFile(file)) server.ws.send({ type: 'custom', event: 'models:changed' }); };
    for (const event of ['add', 'change', 'unlink'] as const) server.watcher.on(event, changed);

    server.middlewares.use('/builder-api/models', (req, res) => {
      const send = (status: number, body: unknown) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
      };
      try {
        const id = decodeURIComponent((req.url ?? '/').replace(/^\//, '').split('?')[0]);
        if (req.method === 'GET' && !id) return send(200, listModels(dirs.models));
        if (req.method !== 'PUT' || !MODEL_ID.test(id)) return send(404, { error: 'not found' });
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => { chunks.push(chunk); });
        req.on('end', () => {
          try {
            send(200, saveModel(dirs, id, Buffer.concat(chunks).toString('utf8')));
          } catch (e) {
            send(400, { error: e instanceof Error ? e.message : String(e) });
          }
        });
      } catch (e) {
        send(500, { error: e instanceof Error ? e.message : String(e) });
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
