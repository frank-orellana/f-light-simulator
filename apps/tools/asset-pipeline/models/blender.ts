// What the model builds (build.ts, trees.ts) share: finding Blender, reading build.ts's
// arguments and reading a run's marker line.
import { existsSync } from 'node:fs';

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

/** build.ts's arguments: ids to build (none: all), and --files: model files only. */
export function parseBuildArgs(args: readonly string[]) {
  const filesOnly = args.includes('--files');
  return { ids: args.filter((a) => !a.startsWith('--')), filesOnly };
}

/** The line a Blender script prints when it has done its work (MODEL ..., TREES ...); undefined if none. */
export const markerLine = (log: string, marker: string) => log.split('\n').find((l) => l.startsWith(marker));
