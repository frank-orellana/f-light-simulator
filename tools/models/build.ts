// Builds the aircraft models with Blender, from the same specs the physics uses: airplanes
// with airplane.py, the whoop with quad.py, open-prop quads with racer.py.
//
//   node tools/models/build.ts [aircraft id] [--previews <dir>]
//
// Writes apps/web/public/models/<id>.glb (high detail) and <id>-low.glb. Set BLENDER to
// Blender's executable if it is not on the PATH or in its default Windows folder.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AIRCRAFT, createFlightModel, type AircraftSpec } from '../../packages/core/src/aircraft.ts';

const root = new URL('../../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const args = process.argv.slice(2);
const previews = args.includes('--previews') ? args[args.indexOf('--previews') + 1] : undefined;
const ids = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--previews');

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

/** Ducted quads (whoops), open-prop quads and airplanes each have their own builder. */
function script(flight: NonNullable<AircraftSpec['flight']>) {
  if (flight.model === 'airplane') return 'airplane';
  return flight.look.quad?.duct ? 'quad' : 'racer';
}

/** Runs one of the Blender scripts here; stops the build if it fails or prints no marker line. */
function blenderRun(name: string, args: string[], marker: string) {
  const run = spawnSync(blender(), [
    '--background', '--factory-startup', '--python', join(root, 'tools/models', `${name}.py`), '--', ...args,
  ], { encoding: 'utf8' });
  const log = `${run.stdout}${run.stderr}`;
  const line = log.split('\n').find((l) => l.startsWith(marker));
  if (run.status !== 0 || !line) {
    console.error(log);
    process.exit(1);
  }
  console.log(line);
}

const temp = mkdtempSync(join(tmpdir(), 'f-light-models-'));
const models = join(root, 'apps/web/public/models');
for (const aircraft of AIRCRAFT) {
  const flight = aircraft.flight;
  if (!flight || (ids.length && !ids.includes(aircraft.id))) continue;
  for (const detail of ['high', 'low'] as const) {
    const specFile = join(temp, `${aircraft.id}-${detail}.json`);
    // Parked, the springs have settled: the wheels go where they then touch the ground.
    const model = createFlightModel(flight);
    model.reset([0, 0, 0]);
    const restHeight = model.state.position[1];
    writeFileSync(specFile, JSON.stringify({ spec: flight.spec, look: flight.look, detail, restHeight }));
    const out = join(models, `${aircraft.id}${detail === 'low' ? '-low' : ''}.glb`);
    blenderRun(script(flight), [specFile, out, ...(previews ? [join(previews, aircraft.id)] : [])], 'MODEL');
  }
  // The start menu's picture of it, beside the turntable: models/<id>-thumb.png.
  blenderRun('thumb', [join(models, `${aircraft.id}.glb`), join(models, `${aircraft.id}-thumb.png`)], 'THUMB');
}
