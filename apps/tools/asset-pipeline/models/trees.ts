// Builds the game's trees with Blender (trees.py): five kinds, their leaf clusters, crossed
// billboards and impostor views. See docs/TREES.md.
//
//   node apps/tools/asset-pipeline/models/trees.ts
//
// Writes apps/web/public/trees/, and what of each kind is solid to packages/core/src/data/trees.json. Set BLENDER to Blender's executable if it is not on the PATH
// or in its default Windows folder.
import { spawnSync } from 'node:child_process';
import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { help } from '../../../../scripts/help.ts';
import { findBlender, markerLine } from './blender.ts';
import { addOutlines } from './treeOutlines.ts';

help(import.meta.url);

const root = join(import.meta.dirname, '../../../..');

const out = join(root, 'apps/web/public/trees');
mkdirSync(out, { recursive: true });
const run = spawnSync(findBlender(), [
  '--background', '--factory-startup', '--python', join(import.meta.dirname, 'trees.py'), '--', out,
], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const log = `${run.stdout}${run.stderr}`;
const line = markerLine(log, 'TREES');
if (run.status !== 0 || !line) {
  console.error(log);
  process.exit(1);
}
renameSync(join(out, 'solids.json'), join(root, 'packages/core/src/data/trees.json'));
await addOutlines(out);
console.log(line);
