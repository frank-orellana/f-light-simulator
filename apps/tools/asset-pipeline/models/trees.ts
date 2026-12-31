// Builds the trees the game had before its set (treeSet.ts makes that) with Blender (trees.py): five kinds, their leaf
// clusters, crossed billboards and impostor views. Only to compare: ?tree_set=old-trees. See docs/TREES.md.
//
//   node apps/tools/asset-pipeline/models/trees.ts
//
// Writes ../data/trees/old-trees (F_LIGHT_DATA: another ../data), and nothing of the game's. Set BLENDER to Blender's
// executable if it is not on the PATH or in its default Windows folder.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { help } from '../../../../scripts/help.ts';
import { findBlender, markerLine } from './blender.ts';
import { addOutlines } from './treeOutlines.ts';

help(import.meta.url);

const out = join(process.env.F_LIGHT_DATA || join(import.meta.dirname, '../../../../../data'), 'trees/old-trees');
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
await addOutlines(out);
console.log(line);
