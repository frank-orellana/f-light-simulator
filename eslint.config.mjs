import tseslint from 'typescript-eslint';
import vue from 'eslint-plugin-vue';
import vueParser from 'vue-eslint-parser';

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/.perf/**', '**/android/**', '**/public/**', '**/.wrangler/**'] },
  ...vue.configs['flat/essential'],
  // Component names are conventions; this configuration enforces correctness.
  { rules: { 'vue/multi-word-component-names': 'off' } },
  {
    files: ['apps/**/src/**/*.{ts,vue}', 'packages/core/src/**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        // Geodata's DOM-only UI has its own tsconfig, separate from its Node server.
        project: ['apps/*/tsconfig.json', 'apps/tools/*/tsconfig.json', 'apps/tools/*/tsconfig.ui.json', 'packages/core/tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: ['.vue'],
      },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: false }],
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
    },
  },
  {
    files: ['**/*.vue'],
    languageOptions: { parser: vueParser, parserOptions: { parser: tseslint.parser } },
  },
];
