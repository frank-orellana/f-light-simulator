import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const { version: release } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));
// The version in reports: the release, the commit, and .dirty with changes not committed
// (as when the dev server started), so a report says which code a device ran.
const git = (args: string) => execSync(`git ${args}`, { cwd: repoRoot, encoding: 'utf8' }).trim();
let version = release;
try {
  version = `${release}+${git('rev-parse --short HEAD')}${git('status --porcelain') ? '.dirty' : ''}`;
} catch { /* no git: the release alone */ }

// pnpm dev uses the sibling simple-i18n-ts source when present; builds use the npm package.
const i18nLib = fileURLToPath(new URL('../../../simple-i18n-ts', import.meta.url));
const useLocalI18n = existsSync(`${i18nLib}/src/i18n.ts`);

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [vue()],
  define: { __APP_VERSION__: JSON.stringify(version) },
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
    // Same-origin API in dev (also from a phone on the LAN): /api/* -> local Worker.
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', rewrite: (path) => path.replace(/^\/api/, '') },
    },
  },
}));
