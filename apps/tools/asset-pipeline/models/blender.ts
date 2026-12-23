// What the model builds (build.ts, trees.ts) share: finding Blender, reading build.ts's
// arguments, picking each aircraft's Blender script and reading a run's marker line.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AircraftSpec } from '../../../../packages/core/src/aircraft.ts';

/** Blender's default Windows folder, newest version first. */
const WINDOWS_BASE = 'C:/Program Files/Blender Foundation';
const VERSIONS = ['5.3', '5.2', '5.1', '5.0', '4.5', '4.4', '4.3', '4.2'];

/** Blender's executable: BLENDER if set, else the newest in its default Windows folder, else on the PATH. */
export function findBlender(env: NodeJS.ProcessEnv = process.env, exists: (path: string) => boolean = existsSync) {
  if (env.BLENDER) return env.BLENDER;
  if (exists(WINDOWS_BASE)) {
    for (const v of VERSIONS) {
      const exe = `${WINDOWS_BASE}/Blender ${v}/blender.exe`;
      if (exists(exe)) return exe;
    }
  }
  return 'blender';
}

/** build.ts's arguments: ids to build (none: all), where to write previews, and --files: model files only. */
export function parseBuildArgs(args: readonly string[]) {
  const filesOnly = args.includes('--files');
  const previews = args.includes('--previews') ? args[args.indexOf('--previews') + 1] : undefined;
  const ids = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--previews');
  return { ids, previews, filesOnly };
}

/**
 * Ducted quads (whoops), open-prop quads and airplanes each have their own builder. Helicopters
 * have none (undefined): the game draws them from their flight data.
 */
export function builderScript(flight: NonNullable<AircraftSpec['flight']>) {
  if (flight.look.model?.startsWith('aircraft/')) return undefined; // built from its model file
  if (flight.model === 'airplane') return 'airplane';
  if (flight.model === 'heli') return undefined;
  return flight.look.quad?.duct ? 'quad' : 'racer';
}

/** The line a Blender script prints when it has done its work (MODEL ..., TREES ...); undefined if none. */
export const markerLine = (log: string, marker: string) => log.split('\n').find((l) => l.startsWith(marker));

/** Runs work with a fresh folder under the system's temp folder, removed after, whether it worked or threw. */
export function withTempDir<T>(prefix: string, work: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
