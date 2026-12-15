// Builds the game's trees with Blender (trees.py): five kinds, their leaf clusters, crossed
// billboards and impostor views. See docs/TREES.md.
//
//   node tools/models/trees.ts
//
// Writes apps/web/public/trees/, and what of each kind is solid to packages/core/src/data/trees.json. Set BLENDER to Blender's executable if it is not on the PATH
// or in its default Windows folder.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');

function blender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const base = 'C:/Program Files/Blender Foundation';
  if (existsSync(base)) {
    for (const v of ['5.3', '5.2', '5.1', '5.0', '4.5', '4.4', '4.3', '4.2']) {
      const exe = `${base}/Blender ${v}/blender.exe`;
      if (existsSync(exe)) return exe;
    }
  }
  return 'blender';
}

const out = join(root, 'apps/web/public/trees');
mkdirSync(out, { recursive: true });
const run = spawnSync(blender(), [
  '--background', '--factory-startup', '--python', join(root, 'tools/models/trees.py'), '--', out,
], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const log = `${run.stdout}${run.stderr}`;
const line = log.split('\n').find((l) => l.startsWith('TREES'));
if (run.status !== 0 || !line) {
  console.error(log);
  process.exit(1);
}
renameSync(join(out, 'solids.json'), join(root, 'packages/core/src/data/trees.json'));
console.log(line);
