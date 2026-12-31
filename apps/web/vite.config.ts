import { deliveryPlan, readSource, writeContent } from '../tools/delivery.ts';
import { join, resolve } from 'node:path';
import { createReadStream, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { currentVersion } from './version.ts';
import { ownTiles, type TileAreas } from './ownTiles.ts';
import { deviceFrom, deviceName, saveHitches, saveResult } from './e2e/perfStore.ts';
import { openPlaces } from './placesProxy.ts';
import { contentSecurityPolicy, headersFile, hostedHeaders, readHeadersFile } from './securityHeaders.ts';
import { devStatePlugin } from './devState.ts';
import { devFeatureDefines } from './devFeatures.ts';
import { appTitle, type BuildOf } from './appTitle.ts';
import { TEST_ACCOUNTS, TEST_API, TEST_FEATURES, TEST_STORE } from './testServers.ts';
import { readVersion } from '@f-light/core/version';


const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/** The page's title names the build (appTitle.ts), in the HTML itself: a bookmark or a crashed page keeps it. */
const pageTitle = (build: BuildOf): Plugin => ({
  name: 'page-title',
  transformIndexHtml: (html) => html.replace(/<title>[^<]*<\/title>/, `<title>${appTitle(build)}</title>`),
});

/** Dev and the benchmark only: the tree sets to compare with the game's (src/dev/treeSet.ts), from the shared data folder: /tree-set/ lists them. */
const treeSets = (): Plugin => {
  const folder = join(process.env.F_LIGHT_DATA || join(repoRoot, '../data'), 'trees');
  const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', json: 'application/json', glb: 'model/gltf-binary' };
  const serve = (server: { middlewares: Connect.Server }) => {
    server.middlewares.use('/tree-set', (req, res) => {
      if (/^\/(?:\?|$)/.test(req.url ?? '/')) {
        const sets = existsSync(folder) ? readdirSync(folder).filter((name) => existsSync(join(folder, name, 'trees.json'))) : [];
        res.setHeader('Content-Type', types.json);
        return void res.end(JSON.stringify(sets));
      }
      const [, set, name, type] = /^\/([\w-]+)\/([\w-]+\.(png|jpg|json|glb))(?:\?|$)/.exec(req.url ?? '') ?? [];
      if (!name) return void res.writeHead(404).end();
      res.setHeader('Content-Type', types[type]);
      createReadStream(join(folder, set, name)).on('error', () => res.writeHead(404).end()).pipe(res);
    });
  };
  return { name: 'tree-sets', apply: 'serve', configureServer: serve, configurePreviewServer: serve };
};

/** Dev only: each page load gets the version as of then (__APP_VERSION__ reads it). */
const devVersion = (): Plugin => ({
  name: 'dev-version',
  apply: 'serve',
  transformIndexHtml: () => [{ tag: 'script', children: `globalThis.__appVersion = ${JSON.stringify(currentVersion())};`, injectTo: 'head-prepend' }],
});

/**
 * A missing file (tiles/terrain/... not baked in this copy) is a 404, not index.html: the game asks
 * the places server for a tile only then. In dev each index.html also runs git (devVersion) and
 * holds up the whole server meanwhile: dozens of missing tiles held up the shaders and models
 * behind them for 10 to 30 s.
 */
const missingFiles = (): Plugin => {
  // After Vite's own middlewares: the HTML fallback has turned a missing file into index.html.
  const refuse = (server: { middlewares: Connect.Server }) => () => {
    server.middlewares.use((req, res, next) => {
      const path = (req.originalUrl ?? '').split('?')[0];
      if (req.url !== '/index.html' || !/\.\w+$/.test(path) || path.endsWith('.html')) return next();
      res.statusCode = 404;
      res.end();
    });
  };
  return { name: 'missing-files', apply: 'serve', configureServer: refuse, configurePreviewServer: refuse };
};

/**
 * Dev only: a change to the render code reloads the page instead of hot-swapping modules. A
 * running Babylon scene keeps the old modules' meshes and shader programs, and swapping them
 * under it reported "program is null" until a reload.
 */
const renderReload = (): Plugin => {
  const render = fileURLToPath(new URL('src/render/', import.meta.url)).replaceAll('\\', '/');
  return {
    name: 'render-reload',
    apply: 'serve',
    handleHotUpdate({ file, server }) {
      if (!file.replaceAll('\\', '/').startsWith(render)) return;
      server.ws.send({ type: 'full-reload' });
      return [];
    },
  };
};

/**
 * Dev and bench builds only: keeps what devices measured (src/dev/sendPerf.ts) in the user's
 * folder that every copy of the repo shares (e2e/perfStore.ts).
 */
const devPerf = (): Plugin => {
  const take: Connect.NextHandleFunction = (req, res, next) => {
    const [path, query] = (req.url ?? '').split('?');
    if (path === '/b' || path === '/boston') { // short to type on a phone or a headset
      res.writeHead(302, { location: `/?bench=all${path === '/boston' ? '&map=kbos' : ''}${query ? `&${query}` : ''}` }).end();
      return;
    }
    if (req.method !== 'POST' || (path !== '/dev-perf' && path !== '/dev-perf/device')) return next();
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (part: string) => { if (body.length < 5_000_000) body += part; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        if (path === '/dev-perf/device') return void res.end(deviceName(deviceFrom(data, data.gpu)));
        if (data.kind === 'bench') saveResult(data);
        else if (data.kind === 'hitches') saveHitches(data);
        else throw new Error('kind');
        res.statusCode = 204;
      } catch {
        res.statusCode = 400;
      }
      res.end();
    });
  };
  return {
    name: 'dev-perf',
    configureServer: (server) => { server.middlewares.use(take); },
    configurePreviewServer: (server) => { server.middlewares.use(take); },
  };
};

/**
 * Chrome and Edge send a crash report (out of memory, a hung page) to the endpoint the page's
 * Reporting-Endpoints header names: the API's /v1/reports. Only from a secure page (localhost
 * or https), and only to https or localhost. Dev and preview send the header themselves; a
 * build for the web with an https API writes it into _headers (securityHeaders, below).
 */
const crashReports = (): Plugin => {
  const header = (url: string) => `crash-reporting="${url}/v1/reports"`;
  return {
    name: 'crash-reports',
    configureServer: (server) => { server.middlewares.use((_req, res, next) => { res.setHeader('Reporting-Endpoints', header('/api')); next(); }); },
    configurePreviewServer: (server) => { server.middlewares.use((_req, res, next) => { res.setHeader('Reporting-Endpoints', header('/api')); next(); }); },
  };
};

/**
 * The hosted game's security headers (securityHeaders.ts): a build for the web writes them into
 * _headers beside index.html (Cloudflare Pages), and the preview server sends a build's
 * _headers as Pages would, so the smoke test loads the game under them. The Android app gets
 * its content security policy as a meta tag. The desktop builds have the desktop app's own
 * (policy.cjs); the benchmark build plays a data: video to keep the screen on, and has none.
 */
const securityHeaders = (mode: string, api: string | undefined, places: string | undefined): Plugin => ({
  name: 'security-headers',
  configurePreviewServer(server) {
    const file = resolve(server.config.root, server.config.build.outDir, '_headers');
    if (!existsSync(file)) return;
    // Not HSTS: over https, a browser would then refuse plain http on every port of this computer's name for a year.
    const headers = readHeadersFile(readFileSync(file, 'utf8')).filter(([name]) => name !== 'Strict-Transport-Security');
    server.middlewares.use((_req, res, next) => {
      for (const [name, value] of headers) res.setHeader(name, value);
      next();
    });
  },
  transformIndexHtml() {
    if (mode !== 'android') return;
    return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy([appStore, appApi, appUpdates].flatMap(atEach), { inlineScripts: true }) }, injectTo: 'head-prepend' }];
  },
  generateBundle() {
    if (!hostedMode(mode)) return;
    this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(hostedHeaders(api, places)) });
  },
});

/** The hosted test site's game only: version.json beside the page says which build is published (platform/appUpdates.ts reads it). */
const publishedVersion = (mode: string): Plugin => ({
  name: 'published-version',
  apply: 'build',
  generateBundle() {
    if (mode !== 'test') return;
    const version = currentVersion();
    this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ build: readVersion(version).build, version })}\n` });
  },
});

/** The Android and Windows apps (scripts/appBuild.ts): which of the three it is (dev, test, or none for the players' own), and its servers. */
const appChannel = process.env.F_LIGHT_APP_BUILD ?? '';
const appStore = process.env.F_LIGHT_APP_STORE ?? '', appApi = process.env.F_LIGHT_APP_API ?? '', appUpdates = process.env.F_LIGHT_APP_UPDATES ?? '';
/** The computer's addresses for the dev app, when it has several: those above have the first. */
const appAddresses = process.env.F_LIGHT_APP_ADDRESSES ?? '';
const atEach = (url: string) => (appAddresses ? appAddresses.split(',').map((address) => Object.assign(new URL(url), { hostname: address }).href) : [url]);
/** The areas of the world's tiles that script packs into it after the build (ownTiles.ts). */
const packedTiles = JSON.parse(process.env.F_LIGHT_PACKED_TILES ?? '{}') as TileAreas;

/** A build for the hosted site: not the desktop app's, the Android app's or the benchmark's, nor the test site's game, whose site has one _headers for all of it (scripts/webTestSite.ts). */
const hostedMode = (mode: string) => !['preview', 'offline', 'android', 'bench', 'test'].includes(mode);

// pnpm dev uses the sibling simple-i18n-ts source when present; builds use the npm package.
const i18nLib = fileURLToPath(new URL('../../../simple-i18n-ts', import.meta.url));
const useLocalI18n = existsSync(`${i18nLib}/src/i18n.ts`);

// Development serves all promoted files. Preview is also the Electron preview build.
function content(mode: string): Plugin {
  return {
    name: 'course-content',
    configureServer(server) {
      let read: ReturnType<typeof readSource> & { at: number } | undefined;
      server.middlewares.use('/content', (req, res, next) => {
        const path = 'content' + req.url?.split('?')[0];
        if (!/^content\/(index|[a-f0-9]{64})\.json$/.test(path)) return next();
        // Every model too: a course sent from the builder can place any. A page asks for many files at
        // once, so what was read serves for a moment.
        if (!read || Date.now() - read.at > 2000) read = { at: Date.now(), ...readSource(repoRoot, true) };
        const { index, source } = read;
        const body = path === 'content/index.json' ? JSON.stringify(deliveryPlan(index, source, 'dev').delivery) : source.files.get(path);
        if (!body) return void res.writeHead(404).end();
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(body);
      });
    },
    writeBundle(options) {
      if (!options.dir) throw new Error('Missing content output path');
      const { source, index } = readSource(repoRoot);
      const target = mode === 'android' ? 'android' : mode === 'preview' || mode === 'offline' ? 'desktop' : 'web';
      const { delivery } = deliveryPlan(index, source, target);
      writeContent(resolve(options.dir), source, delivery);
    },
  };
}

/** The API's and remote places' addresses a build for the web is made with (.env files, or the environment). */
function builtUrls(mode: string): [string | undefined, string | undefined] {
  // The hosted test site's game: the test servers, whatever .env files this copy has; the environment may name others, to try it here.
  if (mode === 'test') return [process.env.VITE_API_URL ?? TEST_API, process.env.VITE_PLACES_BASE_URL ?? TEST_STORE];
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_');
  return [env.VITE_API_URL, env.VITE_PLACES_BASE_URL];
}

export default defineConfig(({ command, mode }) => ({
  base: './',
  plugins: [vue(), content(mode), devVersion(), pageTitle({ serve: command === 'serve', mode, channel: appChannel }), treeSets(), missingFiles(), renderReload(), devPerf(), devStatePlugin(repoRoot), crashReports(), securityHeaders(mode, ...builtUrls(mode)), publishedVersion(mode)],
  define: {
    __OWN_TILES__: JSON.stringify(ownTiles(packedTiles)),
    __APP_VERSION__: command === 'serve' ? 'globalThis.__appVersion' : JSON.stringify(currentVersion()),
    // Keep preview traffic on the local Worker even with a release API in the environment, and
    // the places and world layers (taxiways, buildings) on the local geodata server, as in dev.
    ...(mode === 'preview' && {
      'import.meta.env.VITE_API_URL': JSON.stringify('/api'),
      'import.meta.env.VITE_PLACES_BASE_URL': JSON.stringify('places-dev'),
      ...devFeatureDefines(process.env.F_LIGHT_DEV_FEATURES),
    }),
    // The hosted test site's game (pnpm test-site deploy-web).
    ...(mode === 'test' && {
      'import.meta.env.VITE_API_URL': JSON.stringify(builtUrls(mode)[0]),
      'import.meta.env.VITE_PLACES_BASE_URL': JSON.stringify(builtUrls(mode)[1]),
      ...devFeatureDefines(TEST_FEATURES),
      'import.meta.env.NO_ACCOUNTS': String(!TEST_ACCOUNTS),
    }),
    // pnpm bench --serve: a build opened to be played (e2e/bench.ts, PLAYED).
    ...(mode === 'bench' && devFeatureDefines(process.env.F_LIGHT_DEV_FEATURES)),
    ...((mode === 'offline' || mode === 'android') && {
      'import.meta.env.VITE_API_URL': JSON.stringify(appApi),
      'import.meta.env.APP_BUILD': JSON.stringify(appChannel),
      'import.meta.env.NO_ACCOUNTS': String(appChannel === 'test' && !TEST_ACCOUNTS),
      'import.meta.env.APP_UPDATES': JSON.stringify(appUpdates),
      'import.meta.env.APP_ADDRESSES': JSON.stringify(appAddresses),
      'import.meta.env.VITE_PLACES_BASE_URL': JSON.stringify(appStore),
      // Never in the players' own, whatever the environment has.
      ...devFeatureDefines(appChannel && process.env.F_LIGHT_DEV_FEATURES),
    }),
  },
  // Babylon is plain ES modules and loads its shaders by dynamic import. Pre-bundled, the
  // shader chunks get new names whenever Vite bundles again (a new Babylon import), and a
  // page still open (a phone on the LAN) then fetches the old names and gets index.html
  // as shader code: "'<' : syntax error". Served as they are, the URLs never change.
  optimizeDeps: { exclude: ['@babylonjs/core', '@babylonjs/loaders'] },
  ...(command === 'serve' && useLocalI18n && {
    resolve: { alias: { 'simple-i18n-ts': `${i18nLib}/src/i18n.ts` } },
  }),
  server: {
    // The console names the line that logged, not the one that keeps it for bug reports.
    sourcemapIgnoreList: (path) => path.includes('node_modules') || path.endsWith('/platform/bugLog.ts'),
    // The repo root covers packages/core; listing fs.allow replaces Vite's default.
    ...(useLocalI18n && { fs: { allow: [repoRoot, i18nLib] } }),
    // Same-origin API in dev and preview (Vite's preview.proxy defaults to this; also from a phone
    // on the LAN): /api/* -> local Worker, the one shared by every copy of the repo unless
    // API_PORT names another (apps/server/scripts/dev.ts).
    proxy: {
      // Provider redirects use the public auth path directly, without the dev-only /api prefix.
      '/v1/auth/': { target: `http://127.0.0.1:${process.env.API_PORT ?? 8787}` },
      '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 8787}`, rewrite: (path) => path.replace(/^\/api/, '') },
      // The newest build number, for the web preview's settings (apps/tools/app-updates).
      '/app-updates': { target: 'http://127.0.0.1:4320', rewrite: (path) => path.replace(/^\/app-updates/, '') },
      // Local geodata draft places for zero-copy testing in dev and preview (apps/tools/geodata on :8790).
      ...openPlaces(),
    },
  },
}));
