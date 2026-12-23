import { deliveryPlan, readSource, writeContent } from '../tools/delivery.ts';
import { join, resolve } from 'node:path';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { placesDevPath } from './placesProxy.ts';
import { contentSecurityPolicy, headersFile, hostedHeaders, readHeadersFile } from './securityHeaders.ts';


const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const { version: release } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));
// The version in reports, so a report says which code a device ran: the release, the commit,
// and with changes not committed, .dirty and a fingerprint of them. A build is stamped once;
// the dev server stamps each page as it loads (devVersion), so hot edits show too.
const git = (args: string) => execSync(`git ${args}`, { cwd: repoRoot, encoding: 'utf8' }).trim();
function currentVersion() {
  try {
    if (!git('status --porcelain')) return `${release}+${git('rev-parse --short HEAD')}`;
    const changes = createHash('sha1').update(git('diff HEAD')).digest('hex').slice(0, 6);
    return `${release}+${git('rev-parse --short HEAD')}.dirty.${changes}`;
  } catch {
    return release; // no git: the release alone
  }
}

/** Dev only: the tree set to compare the game's with (src/dev/treeSet.ts), from the shared data folder. */
const treeSet = (): Plugin => ({
  name: 'tree-set', apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/tree-set', (req, res) => {
      const [, name, type] = /^\/((?:billboards|impostor|impostor-normal)\.(png)|trees\.json)(?:\?|$)/.exec(req.url ?? '') ?? [];
      if (!name) return void res.writeHead(404).end();
      res.setHeader('Content-Type', type ? 'image/png' : 'application/json');
      createReadStream(join(process.env.F_LIGHT_DATA || join(repoRoot, '../data'), 'trees/blender', name))
        .on('error', () => res.writeHead(404).end()).pipe(res);
    });
  },
});

/** Dev only: each page load gets the version as of then (__APP_VERSION__ reads it). */
const devVersion = (): Plugin => ({
  name: 'dev-version',
  apply: 'serve',
  transformIndexHtml: () => [{ tag: 'script', children: `globalThis.__appVersion = ${JSON.stringify(currentVersion())};`, injectTo: 'head-prepend' }],
});

/**
 * Dev only: a missing file (tiles/terrain/... not baked in this copy) is a 404, not index.html.
 * Each index.html runs git (devVersion) and holds up the whole server meanwhile: dozens of
 * missing tiles held up the shaders and models behind them for 10 to 30 s.
 */
const missingFiles = (): Plugin => ({
  name: 'missing-files',
  apply: 'serve',
  configureServer: (server) => () => {
    // After Vite's own middlewares: the HTML fallback has turned a missing file into index.html.
    server.middlewares.use((req, res, next) => {
      const path = (req.originalUrl ?? '').split('?')[0];
      if (req.url !== '/index.html' || !/\.\w+$/.test(path) || path.endsWith('.html')) return next();
      res.statusCode = 404;
      res.end();
    });
  },
});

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
 * Dev and bench builds only: keeps what devices measured (src/dev/sendPerf.ts) in .perf, not in
 * git: each benchmark in a file, the long frames as lines of hitches.jsonl.
 */
const devPerf = (): Plugin => {
  const take: Connect.NextHandleFunction = (req, res, next) => {
    const [path, query] = (req.url ?? '').split('?');
    if (path === '/b') { // short to type on a phone or a headset
      res.writeHead(302, { location: `/?bench=all${query ? `&${query}` : ''}` }).end();
      return;
    }
    if (req.method !== 'POST' || path !== '/dev-perf') return next();
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (part: string) => { if (body.length < 5_000_000) body += part; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const dir = fileURLToPath(new URL('.perf', import.meta.url)), now = new Date().toISOString();
        mkdirSync(dir, { recursive: true });
        if (data.kind === 'bench') {
          const name = `${now.slice(0, 19)} ${data.name} ${data.browser} ${data.screen} ${data.preset}`.replace(/[^\w-]+/g, '-');
          writeFileSync(`${dir}/${name}.json`, `${JSON.stringify(data, null, 1)}\n`);
        } else if (data.kind === 'hitches') appendFileSync(`${dir}/hitches.jsonl`, `${JSON.stringify({ received: now, ...data })}\n`);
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
    const headers = readHeadersFile(readFileSync(file, 'utf8'));
    server.middlewares.use((_req, res, next) => {
      for (const [name, value] of headers) res.setHeader(name, value);
      next();
    });
  },
  transformIndexHtml() {
    if (mode !== 'android') return;
    return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy([], { inlineScripts: true }) }, injectTo: 'head-prepend' }];
  },
  generateBundle() {
    if (!hostedMode(mode)) return;
    this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(hostedHeaders(api, places)) });
  },
});
/** A build for the hosted site: not the desktop app's, the Android app's or the benchmark's. */
const hostedMode = (mode: string) => !['preview', 'offline', 'android', 'bench'].includes(mode);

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
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_');
  return [env.VITE_API_URL, env.VITE_PLACES_BASE_URL];
}

export default defineConfig(({ command, mode }) => ({
  base: './',
  plugins: [vue(), content(mode), devVersion(), treeSet(), missingFiles(), renderReload(), devPerf(), crashReports(), securityHeaders(mode, ...builtUrls(mode))],
  define: {
    __APP_VERSION__: command === 'serve' ? 'globalThis.__appVersion' : JSON.stringify(currentVersion()),
    // Keep preview traffic on the local Worker even with a release API in the environment, and
    // the places and world layers (taxiways, buildings) on the local geodata server, as in dev.
    ...(mode === 'preview' && {
      'import.meta.env.VITE_API_URL': JSON.stringify('/api'),
      'import.meta.env.VITE_PLACES_BASE_URL': JSON.stringify('places-dev'),
    }),
    ...((mode === 'offline' || mode === 'android') && {
      'import.meta.env.VITE_API_URL': '""',
      'import.meta.env.VITE_PLACES_BASE_URL': '""',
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
    // The repo root covers packages/core; listing fs.allow replaces Vite's default.
    ...(useLocalI18n && { fs: { allow: [repoRoot, i18nLib] } }),
    // Same-origin API in dev and preview (Vite's preview.proxy defaults to this; also from a phone
    // on the LAN): /api/* -> local Worker, the one shared by every copy of the repo unless
    // API_PORT names another (apps/server/scripts/dev.ts).
    proxy: {
      // Provider redirects use the public auth path directly, without the dev-only /api prefix.
      '/v1/auth/': { target: `http://127.0.0.1:${process.env.API_PORT ?? 8787}` },
      '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 8787}`, rewrite: (path) => path.replace(/^\/api/, '') },
      // Local geodata draft places for zero-copy testing in dev and preview (apps/tools/geodata on :8790).
      '/places-dev': {
        target: `http://127.0.0.1:${process.env.GEODATA_PORT ?? 8790}`,
        rewrite: placesDevPath,
      },
    },
  },
}));
