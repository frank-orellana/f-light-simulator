import { globSync } from 'node:fs';
import tseslint from 'typescript-eslint';
import vue from 'eslint-plugin-vue';
import vueParser from 'vue-eslint-parser';

const typesFrom = (project, files) => ({ files, languageOptions: { parserOptions: { project: [project] } } });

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
      // Code nobody uses; a leading _ marks one kept on purpose (a skipped argument or array slot).
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_',
        caughtErrors: 'none', ignoreRestSiblings: true, enableAutofixRemoval: { imports: true },
      }],
      // Mistakes that break at run time: a thrown or rejected non-Error (a caught one may pass on),
      // delete on an array, for-in over an array, a string run as code, minus on a non-number, an
      // enum compared with a plain value.
      '@typescript-eslint/only-throw-error': 'error',
      '@typescript-eslint/prefer-promise-reject-errors': ['error', { allowThrowingUnknown: true }],
      '@typescript-eslint/no-array-delete': 'error',
      '@typescript-eslint/no-for-in-array': 'error',
      '@typescript-eslint/no-implied-eval': 'error',
      '@typescript-eslint/no-unsafe-unary-minus': 'error',
      '@typescript-eslint/no-unsafe-enum-comparison': 'error',
      // Types that say less than they seem to.
      '@typescript-eslint/no-duplicate-type-constituents': 'error',
      '@typescript-eslint/no-wrapper-object-types': 'error',
      '@typescript-eslint/no-unsafe-function-type': 'error',
      '@typescript-eslint/no-unnecessary-type-constraint': 'error',
      '@typescript-eslint/return-await': ['error', 'in-try-catch'],
      // Kept from one strict pass (typescript-eslint strict and stylistic type-checked, Dec 2026), each
      // a quarter of a second or less on the whole lint: a template with an object, an array or an
      // unknown in it; a catch callback's error as unknown; an expression that does nothing.
      '@typescript-eslint/restrict-template-expressions': 'error',
      '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',
      '@typescript-eslint/no-unused-expressions': 'error',
      // One way to write the same thing, fixed by `pnpm tidy`: interface for an object type, T[] for
      // an array, Record for an index type, no default type argument, no template around one string,
      // includes and startsWith/endsWith over a regex or indexOf.
      '@typescript-eslint/consistent-type-definitions': 'error',
      '@typescript-eslint/array-type': 'error',
      '@typescript-eslint/consistent-indexed-object-style': 'error',
      '@typescript-eslint/no-unnecessary-type-arguments': 'error',
      '@typescript-eslint/no-unnecessary-template-expression': 'error',
      '@typescript-eslint/prefer-includes': 'error',
      '@typescript-eslint/prefer-string-starts-ends-with': 'error',
    },
  },
  // The controllers app is to be rewritten: the rules kept from the strict pass leave it alone.
  {
    files: ['apps/tools/game-controllers/**'],
    rules: Object.fromEntries([
      'restrict-template-expressions', 'use-unknown-in-catch-callback-variable', 'no-unused-expressions',
      'consistent-type-definitions', 'array-type', 'consistent-indexed-object-style', 'no-unnecessary-type-arguments',
      'no-unnecessary-template-expression', 'prefer-includes', 'prefer-string-starts-ends-with',
    ].map((rule) => [`@typescript-eslint/${rule}`, 'off'])),
  },
  // Each project's files with its own types only: given all the tsconfigs, the linter loads one project
  // after another until it finds the file.
  ...[...globSync(['apps/*/tsconfig.json', 'apps/tools/*/tsconfig.json'], { cwd: import.meta.dirname }), 'packages/core/tsconfig.json']
    .map((project) => project.replaceAll('\\', '/'))
    .map((project) => typesFrom(project, [`${project.replace('tsconfig.json', '')}src/**/*.{ts,vue}`])),
  // Geodata's DOM-only UI has its own tsconfig, separate from its Node server.
  typesFrom('apps/tools/geodata/tsconfig.ui.json', ['apps/tools/geodata/src/{ui,i18n}/**/*.{ts,vue}']),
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
