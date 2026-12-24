import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { ownTiles } from '../../web/ownTiles.ts';
import { placesDevPath } from '../../web/placesProxy.ts';
import { allowDevice } from 'web-dev-dashboard/guard';
import { modelsApi } from './modelsApi.ts';
import { BUILD_TARGETS } from '@f-light/core/place';
import { deliveryPlan, readSource } from '../delivery.ts';
import { trackStore } from '../trackLibrary.ts';
import { mapEntry, MAP_ID } from '../mapLibrary.ts';
import { library, changeProject, TRACK_ID } from './trackFiles.ts';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const web = fileURLToPath(new URL('../../web', import.meta.url));
const store = trackStore(repoRoot);

/** It writes track files, and is open to the LAN: only this PC and paired devices (guard.ts). */
const pairedOnly = (): Plugin => {
  const guard = (server: Pick<ViteDevServer, 'middlewares'>) => {
    server.middlewares.use((req, res, next) => { if (allowDevice(req, res)) next(); });
  };
  return { name: 'paired-only', configureServer: guard, configurePreviewServer: guard };
};

/** Dev-only library. PUT saves a draft. POST promotes the exact reviewed draft. */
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
        if (req.method === 'GET' && id.startsWith('map/') && MAP_ID.test(id.slice(4))) {
          return send(200, mapEntry(repoRoot, id.slice(4)));
        }
        if (req.method === 'GET' && !id) {
          return send(200, library(store));
        }
        if ((req.method === 'PUT' || req.method === 'POST') && TRACK_ID.test(id)) {
          const token = req.headers['x-track-revision'];
          if (typeof token !== 'string') return send(409, { error: 'conflict' });
          req.setEncoding('utf8');
          let body = '';
          req.on('data', (chunk: string) => { if (body.length <= 2000000) body += chunk; });
          req.on('end', () => {
            try {
              if (body.length > 2000000) return send(413, { error: 'size' });
              send(200, changeProject(repoRoot, id, token, JSON.parse(body), req.method === 'POST', () => {
                try {
                  const { source, index } = readSource(repoRoot);
                  for (const target of BUILD_TARGETS) deliveryPlan(index, source, target);
                } catch (error) {
                  console.error(error);
                  throw new Error('delivery');
                }
              }));
            } catch (e) {
              const code = e instanceof Error ? e.message : '';
              send(code === 'conflict' ? 409 : code === 'delivery' ? 422 : 400, { error: String(e) });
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
  define: { __APP_VERSION__: JSON.stringify('race-track-builder'), __OWN_TILES__: JSON.stringify(ownTiles()) },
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
