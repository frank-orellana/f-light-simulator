import tseslint from 'typescript-eslint';
import vue from 'eslint-plugin-vue';
import vueParser from 'vue-eslint-parser';

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/dist-android/**', '**/.perf/**', '**/android/**', '**/public/**', '**/.wrangler/**'] },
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
      // A new mode, phase or kind handled everywhere it is told apart.
      '@typescript-eslint/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: true }],
    },
  },
  {
    files: ['**/*.vue'],
    languageOptions: { parser: vueParser, parserOptions: { parser: tseslint.parser } },
    // Two parts that must agree: an event nobody declares or sends, a ref to nothing in the template.
    rules: {
      'vue/require-explicit-emits': 'error',
      'vue/no-unused-emit-declarations': 'error',
      'vue/no-unused-refs': 'error',
      'vue/no-watch-after-await': 'error',
      'vue/no-lifecycle-after-await': 'error',
    },
  },
];
