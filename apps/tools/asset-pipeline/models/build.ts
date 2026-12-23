// Builds the 3D models: the model files (docs/MODELS.md) with core's mesh builder, and the
// aircraft with Blender, from the same specs the physics uses: airplanes with airplane.py, the
// whoop with quad.py, open-prop quads with racer.py.
//
//   node apps/tools/asset-pipeline/models/build.ts [ids] [--files] [--previews <dir>]
//
// ids: aircraft or model files; none: all. --files: the model files only (no Blender).
// Writes apps/web/public/models/<id>.glb (high detail) and <id>-low.glb for aircraft, and the
// same under models/props for model files with pieces from outside (the game draws the others from the
// file itself); those that fly go under models/aircraft. Set BLENDER to
// Blender's executable if it is not on the PATH or in its default Windows folder.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { help } from '../../../../scripts/help.ts';
import { AIRCRAFT, createFlightModel } from '../../../../packages/core/src/aircraft.ts';
import { MODELS } from '../../../../packages/core/src/model/models.ts';
import { builderScript, findBlender, markerLine, parseBuildArgs, withTempDir } from './blender.ts';
import { writeGlbs } from './modelFiles.ts';

help(import.meta.url);

const root = join(import.meta.dirname, '../../../..');
const { ids, previews, filesOnly } = parseBuildArgs(process.argv.slice(2));

/** A Blender run that failed; its log is already printed. */
class BlenderFailed extends Error {}

/** Runs one of the Blender scripts here; stops the build if it fails or prints no marker line. */
function blenderRun(name: string, args: string[], marker: string) {
  const run = spawnSync(findBlender(), [
    '--background', '--factory-startup', '--python', join(import.meta.dirname, `${name}.py`), '--', ...args,
  ], { encoding: 'utf8' });
  const log = `${run.stdout}${run.stderr}`;
  const line = markerLine(log, marker);
  if (run.status !== 0 || !line) {
    console.error(log);
    throw new BlenderFailed(name);
  }
  console.log(line);
}

const models = join(root, 'apps/web/public/models');

/** Builds every aircraft asked for, writing their specs to temp; removed after, even when a run fails. */
function buildAll(temp: string) {
  for (const aircraft of AIRCRAFT) {
    const flight = aircraft.flight;
    if (!flight || flight.look.model?.startsWith('aircraft/') || (ids.length && !ids.includes(aircraft.id))) continue;
    const script = builderScript(flight);
    if (!script) {
      console.log(`SKIPPED ${aircraft.id}: no Blender script for a ${flight.model}`);
      continue;
    }
    for (const detail of ['high', 'low'] as const) {
      const specFile = join(temp, `${aircraft.id}-${detail}.json`);
      // Parked, the springs have settled: the wheels go where they then touch the ground.
      const model = createFlightModel(flight);
      model.reset([0, 0, 0]);
      const restHeight = model.state.position[1];
      writeFileSync(specFile, JSON.stringify({ spec: flight.spec, look: flight.look, detail, restHeight }));
      const out = join(models, `${aircraft.id}${detail === 'low' ? '-low' : ''}.glb`);
      blenderRun(script, [specFile, out, ...(previews ? [join(previews, aircraft.id)] : [])], 'MODEL');
    }
    // The start menu's picture of it, beside the turntable: models/<id>-thumb.png.
    blenderRun('thumb', [join(models, `${aircraft.id}.glb`), join(models, `${aircraft.id}-thumb.png`)], 'THUMB');
  }
}

for (const model of MODELS) if (!ids.length || ids.includes(model.id)) for (const line of writeGlbs(model)) console.log(line);
try {
  // Aircraft from model files: Blender only takes their picture for the start menu.
  if (!filesOnly) {
    for (const { id } of MODELS.filter((m) => m.aircraft && (!ids.length || ids.includes(m.id)))) {
      blenderRun('thumb', [join(models, `aircraft/${id}.glb`), join(models, `aircraft/${id}-thumb.png`)], 'THUMB');
    }
    withTempDir('f-light-models-', buildAll);
  }
} catch (e) {
  if (!(e instanceof BlenderFailed)) throw e;
  process.exitCode = 1;
}
