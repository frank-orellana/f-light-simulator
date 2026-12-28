import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScope, fromGit, pathsIn } from './scope.ts';

const small = (sources: Record<string, string>) => createScope({
  files: new Map(Object.entries(sources).map(([file, text]) => [file, text])), read: (file) => sources[file],
});
const repo = {
  'packages/core/package.json': '{}', 'packages/core/src/a.ts': 'export const a = 1;', 'packages/core/test/a.test.ts': "import '../src/a.ts';",
  'apps/web/package.json': '{}', 'apps/web/AGENTS.md': '', 'apps/web/src/main.ts': "import { b } from './b';", 'apps/web/src/b.ts': "import { a } from '@f-light/core/a';",
  'apps/web/src/alone.vue': '<template />', 'apps/web/public/trees/oak.glb': '',
  'apps/tools/x/package.json': '{}', 'apps/tools/x/src/main.ts': "import { b } from '@web/b';",
  'apps/tools/y/package.json': '{}', 'apps/tools/y/read.ts': "join(import.meta.dirname, '../../web/public/trees')", 'apps/tools/y/gone.ts': "import '../x/src/gone.ts';",
  'apps/tools/z/package.json': '{}', 'apps/tools/z/loose.ts': "import '../shared.ts';", 'apps/tools/shared.ts': "const at = `apps/web/src/${name}`;",
};
const affected = (changed: string[]) => { const s = small(repo); return s.projects.filter((p) => s.affected(p, changed)); };

test('a file reaches its own project and those that use that very file', () => {
  assert.deepEqual(affected(['apps/web/src/b.ts']), ['apps/web', 'apps/tools/x', 'apps/tools/z']);
  assert.deepEqual(affected(['apps/web/public/trees/oak.glb']), ['apps/web', 'apps/tools/y']);
  assert.deepEqual(affected(['apps/tools/shared.ts']), ['apps/tools/z']);
  assert.deepEqual(affected(['packages/core/test/a.test.ts']), ['packages/core']);
});
test('a deleted file still reaches who names it', () => {
  assert.deepEqual(affected(['apps/tools/x/src/gone.ts']), ['apps/tools/x', 'apps/tools/y']);
});
test('notes reach nothing', () => assert.deepEqual(affected(['apps/web/AGENTS.md', 'README.md']), []));
test('everything: core, the lockfile, a tsconfig, the lint rules, ambient types', () => {
  const s = small({ ...repo, 'apps/web/src/shims.d.ts': '', 'apps/web/src/global.ts': 'declare global { var x: 1 }' });
  for (const file of ['packages/core/src/a.ts', 'pnpm-lock.yaml', 'apps/web/tsconfig.json', 'eslint.config.mjs', 'apps/web/src/shims.d.ts', 'apps/web/src/global.ts']) {
    assert.ok(s.everything([file]), file);
  }
  assert.ok(!s.everything(['apps/web/src/b.ts', 'packages/core/test/a.test.ts', 'docs/TOOLS.md']));
});
test('lint takes the changed files and all whose types come from them', () => {
  assert.deepEqual(small(repo).toLint(['apps/web/src/b.ts']), ['apps/tools/x/src/main.ts', 'apps/web/src/b.ts', 'apps/web/src/main.ts']);
  assert.deepEqual(small(repo).toLint(['apps/web/src/alone.vue']), ['apps/web/src/alone.vue']);
});
test('a mark changes with the files a project reads, and only with them', () => {
  const was = small(repo), now = small({ ...repo, 'apps/web/src/b.ts': `${repo['apps/web/src/b.ts']} //` });
  assert.notEqual(was.mark('apps/tools/x'), now.mark('apps/tools/x'));
  assert.equal(was.mark('apps/tools/y'), now.mark('apps/tools/y'));
});
test('a pattern names its folder', () => {
  assert.ok(pathsIn('apps/web/src/a.ts', "import.meta.glob('./data/*.json')", 'apps/web').includes('apps/web/src/data'));
});
test('this repository: known uses across projects are seen', () => {
  const s = createScope(fromGit(new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1').replace(/\/$/, '')));
  const uses = (project: string, file: string) => assert.ok(s.affected(project, [file]), `${project}: ${file}`);
  uses('apps/tools/geodata', 'apps/web/src/dev/renderGuard.ts');
  uses('apps/tools/geodata', 'apps/tools/delivery.ts');
  uses('apps/tools/asset-pipeline', 'apps/web/src/App.vue'); // the brand check reads every source
  uses('apps/web', 'apps/tools/delivery.ts');
  uses('apps/web', 'content/targets.json');
  uses('apps/tools/virtual-controller', 'apps/web/e2e/freeFlight.ts');
  assert.ok(!s.affected('apps/server', ['apps/web/src/App.vue']));
  assert.ok(!s.affected('apps/web', ['apps/tools/geodata/src/buildPlace.ts']));
});
