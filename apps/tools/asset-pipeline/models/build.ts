// Builds the 3D models from their model files (docs/MODELS.md), with core's mesh builder.
//
//   node apps/tools/asset-pipeline/models/build.ts [ids] [--files]
//
// ids: the models to build; none: all. --files: without the start menu's pictures of the aircraft,
// which Blender takes. Writes apps/web/public/models/aircraft/<id>.glb for those that fly, and
// models/props/<id>.glb, <id>-low.glb and so on, one a level of detail, for those with pieces from outside (the game draws the
// others from the file itself). Set BLENDER to Blender's executable if it is not on the PATH or in
// its default Windows folder.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { help } from '../../../../scripts/help.ts';
import { MODELS } from '../../../../packages/core/src/model/models.ts';
import { findBlender, markerLine, parseBuildArgs } from './blender.ts';
import { writeGlbs } from './modelFiles.ts';

help(import.meta.url);

const models = join(import.meta.dirname, '../../../../apps/web/public/models/aircraft');
const { ids, filesOnly } = parseBuildArgs(process.argv.slice(2));

/** A Blender run that failed; its log is already printed. */
class BlenderFailed extends Error {}

/** Takes an aircraft's picture for the start menu; stops the build if Blender fails or prints no marker line. */
function picture(id: string) {
  const run = spawnSync(findBlender(), [
    '--background', '--factory-startup', '--python', join(import.meta.dirname, 'thumb.py'),
    '--', join(models, `${id}.glb`), join(models, `${id}-thumb.png`),
  ], { encoding: 'utf8' });
  const log = `${run.stdout}${run.stderr}`;
  const line = markerLine(log, 'THUMB');
  if (run.status !== 0 || !line) {
    console.error(log);
    throw new BlenderFailed(id);
  }
  console.log(line);
}

for (const model of MODELS) if (!ids.length || ids.includes(model.id)) for (const line of writeGlbs(model)) console.log(line);
try {
  if (!filesOnly) for (const { id } of MODELS.filter((m) => m.aircraft && (!ids.length || ids.includes(m.id)))) picture(id);
} catch (e) {
  if (!(e instanceof BlenderFailed)) throw e;
  process.exitCode = 1;
}
