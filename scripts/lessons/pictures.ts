// The storyboard pictures of each lesson step, from the runs `pnpm storyboard` kept. A picture is
// matched by the step's id, and only when that id is unique across all lessons (a step id reused
// in another lesson would show the wrong picture). The folder rule is that of apps/web/e2e/storyboard.ts.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Picture {
  /** Relative to the storyboard folder, which is where the lessons page is written. */
  src: string;
  caption: string;
  run: string;
}

interface Frame { file: string; step?: string; caption?: string }
interface Run { id: string; at?: string; boards?: { frames?: Frame[] }[] }

const repo = fileURLToPath(new URL('../../', import.meta.url));

/** The folder the storyboard tool writes to: STORYBOARD_DIR, else the shared drive's, else apps/web/.perf. */
export function storyboardDir(): string {
  const shared = 'D:\\dev\\flight-simulator';
  return resolve(process.env.STORYBOARD_DIR
    ?? (process.platform === 'win32' && existsSync(shared) ? join(shared, 'storyboards') : join(repo, 'apps/web/.perf/storyboards')));
}

/** The newest picture of each step id that the runs hold, for the ids that are unique among the lessons. */
export function pictures(dir: string, uniqueStepIds: ReadonlySet<string>): Map<string, Picture> {
  const found = new Map<string, Picture>();
  const runsDir = join(dir, 'runs');
  if (!existsSync(runsDir)) return found;
  const runs: Run[] = readdirSync(runsDir)
    .filter((id) => existsSync(join(runsDir, id, 'run.json')))
    .map((id) => JSON.parse(readFileSync(join(runsDir, id, 'run.json'), 'utf8')) as Run)
    .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
  for (const run of runs) {
    for (const board of run.boards ?? []) {
      for (const frame of board.frames ?? []) {
        if (!frame.step || !uniqueStepIds.has(frame.step) || found.has(frame.step)) continue;
        found.set(frame.step, { src: `runs/${run.id}/${frame.file}`, caption: frame.caption ?? '', run: run.id });
      }
    }
  }
  return found;
}
