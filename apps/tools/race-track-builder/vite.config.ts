import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const web = fileURLToPath(new URL('../../web', import.meta.url));
const tracksDir = fileURLToPath(new URL('../../../packages/core/src/data/tracks/', import.meta.url));
const registry = fileURLToPath(new URL('../../../packages/core/src/race/tracks.ts', import.meta.url));

const TRACK_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
const camel = (id: string) => id.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase()).replace(/^(\d)/, '_$1');

/**
 * Puts a new track file in the game's list (race/tracks.ts): an import, and an entry in
 * TRACKS. A track already listed is left as it is.
 */
function register(id: string) {
  let source = readFileSync(registry, 'utf8');
  const file = `../data/tracks/${id}.json`;
  if (source.includes(file)) return;
  const name = camel(id);
  const imports = [...source.matchAll(/^import \w+ from '\.\.\/data\/tracks\/[^']+' with \{ type: 'json' \};$/gm)];
  const last = imports[imports.length - 1];
  if (!last) throw new Error('tracks.ts: no track imports to add to');
  const at = last.index! + last[0].length;
  source = `${source.slice(0, at)}\nimport ${name} from '${file}' with { type: 'json' };${source.slice(at)}`;
  source = source.replace(/export const TRACKS: readonly RaceTrack\[\] = \[([^\]]*)\];/, (_, list: string) =>
    `export const TRACKS: readonly RaceTrack[] = [${list}, parseTrack(${name})];`);
  writeFileSync(registry, source);
}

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
          const files = readdirSync(tracksDir).filter((f) => f.endsWith('.json')).sort();
          return send(200, files.map((f) => JSON.parse(readFileSync(tracksDir + f, 'utf8'))));
        }
        if (req.method === 'PUT' && TRACK_ID.test(id)) {
          let body = '';
          req.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); });
          req.on('end', () => {
            try {
              const track = JSON.parse(body) as { id?: unknown };
              if (track.id !== id) return send(400, { error: 'id' });
              const isNew = !existsSync(`${tracksDir}${id}.json`);
              writeFileSync(`${tracksDir}${id}.json`, body.endsWith('\n') ? body : `${body}\n`);
              register(id);
              send(200, { saved: id, new: isNew });
            } catch (e) {
              send(400, { error: String(e) });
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
  plugins: [vue(), tracksApi()],
  // The game's maps, tiles, models and trees, as the game serves them.
  publicDir: `${web}/public`,
  resolve: { alias: { '@web': `${web}/src` } },
  define: { __APP_VERSION__: JSON.stringify('race-track-builder') },
  // As the game: Babylon served as it is (its shaders load by dynamic import).
  optimizeDeps: { exclude: ['@babylonjs/core', '@babylonjs/loaders'] },
  server: {
    port: 5180,
    fs: { allow: [repoRoot] },
    proxy: {
      // Local geodata draft places, as the game uses them in dev (apps/tools/geodata on :8790).
      '/places-dev': {
        target: `http://127.0.0.1:${process.env.GEODATA_PORT ?? 8790}`,
        rewrite: (path) => path.replace(/^\/places-dev/, '/places'),
      },
    },
  },
});
