import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { allowDevice } from 'web-dev-dashboard/guard';
import { withDevToken } from '../../../scripts/devAdminToken.ts';
import { gameFile } from './gameFile.ts';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const web = fileURLToPath(new URL('../../web', import.meta.url));

const pairedOnly = (): Plugin => {
  const guard = (server: Pick<ViteDevServer, 'middlewares'>) => {
    server.middlewares.use((req, res, next) => { if (allowDevice(req, res)) next(); });
  };
  return { name: 'paired-only', configureServer: guard, configurePreviewServer: guard };
};

const API = `http://127.0.0.1:${process.env.API_PORT ?? 8787}`;
const gameFiles = (): Plugin => ({
  name: 'game-file',
  configureServer: (server) => { server.middlewares.use('/game-file', (req, res) => { void gameFile(req, res, API); }); },
});

// The controller manager (docs/CONTROLLER_DB.md): its own dev app, sharing the game's
// WebXR board by path (@web), with its own translations.
export default defineConfig({
  plugins: [pairedOnly(), gameFiles(), vue()],
  // The controller manager's own icons (its favicon set).
  publicDir: fileURLToPath(new URL('./public', import.meta.url)),
  resolve: { alias: { '@web': `${web}/src` } },
  // It serves none of the world's tiles of its own (web/ownTiles.ts).
  define: { __OWN_TILES__: '{}' },
  // As the game: Babylon served as it is (its shaders load by dynamic import).
  optimizeDeps: { exclude: ['@babylonjs/core'] },
  server: {
    port: 5181,
    fs: { allow: [repoRoot] },
    // The controller database: /api/* -> the local Worker, as the game uses it in dev
    // (apps/server/scripts/dev.ts; API_PORT names another), with the local server's admin token
    // (scripts/devAdminToken.ts), read anew each call as each start of pnpm dev makes another.
    // The device guard above still decides which devices may use this server.
    proxy: {
      '/api': {
        target: API,
        rewrite: (path) => path.replace(/^\/api/, ''),
        configure: (proxy) => {
          proxy.on('proxyReq', (req) => {
            const { authorization } = withDevToken();
            if (authorization) req.setHeader('authorization', authorization);
          });
        },
      },
    },
  },
});
