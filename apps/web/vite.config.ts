import { existsSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// pnpm dev uses the sibling simple-i18n-ts source when present; builds use the npm package.
const i18nLib = fileURLToPath(new URL('../simple-i18n-ts', import.meta.url));
const useLocalI18n = existsSync(`${i18nLib}/src/i18n.ts`);

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [vue()],
  ...(command === 'serve' && useLocalI18n && {
    resolve: { alias: { 'simple-i18n-ts': `${i18nLib}/src/i18n.ts` } },
    server: { fs: { allow: ['.', i18nLib] } },
  }),
}));
