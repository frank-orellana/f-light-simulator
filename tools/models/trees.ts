// Builds the tree models with Blender (trees.py): levels of detail, their atlas and the
// impostor views. See docs/TREES.md, Step 3.
//
//   node tools/models/trees.ts [species | lab] [--previews <dir>]
//
// Writes apps/web/public/trees/<species>.glb, .json and its PNGs. Set BLENDER to Blender's
// executable if it is not on the PATH or in its default Windows folder.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SPECIES = ['oak'];

const root = new URL('../../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const args = process.argv.slice(2);
const previews = args.includes('--previews') ? args[args.indexOf('--previews') + 1] : undefined;
const asked = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--previews');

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
if (asked.includes('lab')) {
  // The tree lab (treeLab.py): one tree by several techniques, using the oak's atlas.
  const run = spawnSync(blender(), [
    '--background', '--factory-startup', '--python', join(root, 'tools/models/treeLab.py'), '--',
    join(out, 'lab'), join(out, 'oak-atlas.png'), ...(previews ? [previews] : []),
  ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const log = `${run.stdout}${run.stderr}`;
  const line = log.split('\n').find((l) => l.startsWith('TREELAB'));
  if (run.status !== 0 || !line) {
    console.error(log);
    process.exit(1);
  }
  console.log(line);
  process.exit(0);
}
for (const species of SPECIES) {
  if (asked.length && !asked.includes(species)) continue;
  const run = spawnSync(blender(), [
    '--background', '--factory-startup', '--python', join(root, 'tools/models/trees.py'), '--',
    species, out, ...(previews ? [previews] : []),
  ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const log = `${run.stdout}${run.stderr}`;
  const line = log.split('\n').find((l) => l.startsWith('TREES'));
  if (run.status !== 0 || !line) {
    console.error(log);
    process.exit(1);
  }
  console.log(line);
}
