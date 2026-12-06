import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));

// pnpm dev uses the sibling simple-i18n-ts source when present; builds use the npm package.
const i18nLib = fileURLToPath(new URL('../../../simple-i18n-ts', import.meta.url));
const useLocalI18n = existsSync(`${i18nLib}/src/i18n.ts`);

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [vue()],
  define: { __APP_VERSION__: JSON.stringify(version) },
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
