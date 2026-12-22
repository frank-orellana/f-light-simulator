import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { placesDevPath } from '../../web/placesProxy.ts';
import { allowDevice } from 'web-dev-dashboard/guard';
import { modelsApi } from './modelsApi.ts';
import { listTracks, saveTrack, TRACK_ID } from './trackFiles.ts';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const web = fileURLToPath(new URL('../../web', import.meta.url));
const tracksDir = fileURLToPath(new URL('../../../packages/core/src/data/tracks/', import.meta.url));
const registry = fileURLToPath(new URL('../../../packages/core/src/race/tracks.ts', import.meta.url));

/** It writes track files, and is open to the LAN: only this PC and paired devices (guard.ts). */
const pairedOnly = (): Plugin => {
  const guard = (server: Pick<ViteDevServer, 'middlewares'>) => {
    server.middlewares.use((req, res, next) => { if (allowDevice(req, res)) next(); });
  };
  return { name: 'paired-only', configureServer: guard, configurePreviewServer: guard };
};

/**
 * The builder's local server (dev only): GET /builder-api/tracks lists the track files as
 * they are on disk; PUT /builder-api/tracks/<id> writes one (the builder has checked it) and
 * lists a new one in the game, ready to commit.
 */
const tracksApi = (): Plugin => ({
  name: 'tracks-api',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/builder-api/tracks', (req, res) => {
      const send = (status: number, body: unknown) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
      };
      try {
        const id = decodeURIComponent((req.url ?? '/').replace(/^\//, '').split('?')[0]);
        if (req.method === 'GET' && !id) {
          return send(200, listTracks(tracksDir));
        }
        if (req.method === 'PUT' && TRACK_ID.test(id)) {
          let body = '';
          req.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); });
          req.on('end', () => {
            try {
              send(200, saveTrack(tracksDir, registry, id, body));
            } catch (e) {
              send(400, { error: e instanceof Error && e.message === 'id' ? 'id' : String(e) });
            }
          });
          return;
        }
        send(404, { error: 'not found' });
      } catch (e) {
        send(500, { error: String(e) });
      }
    });
  },
});

export default defineConfig({
  plugins: [pairedOnly(), vue(), tracksApi(), modelsApi()],
  // The game's maps, tiles, models and trees, as the game serves them.
  publicDir: `${web}/public`,
  resolve: { alias: { '@web': `${web}/src` } },
  define: { __APP_VERSION__: JSON.stringify('race-track-builder') },
  // As the game: Babylon served as it is (its shaders load by dynamic import).
  optimizeDeps: { exclude: ['@babylonjs/core', '@babylonjs/loaders'] },
  server: {
    port: 5180,
    // On the LAN too, to try tracks from a phone or headset (as the game and the controller manager).
    host: true,
    fs: { allow: [repoRoot] },
    proxy: {
      // Local geodata draft places, as the game uses them in dev (apps/tools/geodata on :8790).
      '/places-dev': {
        target: `http://127.0.0.1:${process.env.GEODATA_PORT ?? 8790}`,
        rewrite: placesDevPath,
      },
    },
  },
});
