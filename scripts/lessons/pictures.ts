// The storyboard pictures of the lessons, from the runs `pnpm storyboard` kept. A picture belongs to a
// lesson's step: its board names the lesson (apps/web/e2e/storyboardLessons.ts, also recorded on each
// board of a run) and the frame names the step. Each board (screen or VR) takes its newest run that has
// it without an error, so a picture is never from an older run than another of the same board. The
// folder rule is that of apps/web/e2e/storyboard.ts.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOARD_LESSON } from '../../apps/web/e2e/storyboardLessons.ts';

export interface Picture {
  /** Relative to the storyboard folder, which is where the lessons page is written. */
  src: string;
  caption: string;
  /** A flat screen's board, or the headset's ("-vr"). */
  board: 'screen' | 'VR';
  run: string;
}

interface Frame { file: string; step?: string; caption?: string }
interface Board { name: string; lesson?: string; error?: string; frames?: Frame[] }
interface Run { id: string; at?: string; boards?: Board[] }

const repo = fileURLToPath(new URL('../../', import.meta.url));

/** The folder the storyboard tool writes to: STORYBOARD_DIR, else the shared drive's, else apps/web/.perf. */
export function storyboardDir(): string {
  const shared = 'D:\\dev\\flight-simulator';
  return resolve(process.env.STORYBOARD_DIR
    ?? (process.platform === 'win32' && existsSync(shared) ? join(shared, 'storyboards') : join(repo, 'apps/web/.perf/storyboards')));
}

/** The pictures of each lesson step, by `${lesson}/${step}`, flat and VR both where both exist. */
export function pictures(dir: string): Map<string, Picture[]> {
  const found = new Map<string, Picture[]>();
  const runsDir = join(dir, 'runs');
  if (!existsSync(runsDir)) return found;
  const runs: Run[] = readdirSync(runsDir)
    .filter((id) => existsSync(join(runsDir, id, 'run.json')))
    .map((id) => JSON.parse(readFileSync(join(runsDir, id, 'run.json'), 'utf8')) as Run)
    .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
  const taken = new Set<string>();
  for (const run of runs) {
    for (const board of run.boards ?? []) {
      const lesson = board.lesson ?? BOARD_LESSON[board.name];
      if (!lesson || board.error || taken.has(board.name)) continue;
      taken.add(board.name);
      const screen = board.name.endsWith('-vr') ? 'VR' : 'screen';
      for (const frame of board.frames ?? []) {
        if (!frame.step) continue;
        const key = `${lesson}/${frame.step}`;
        found.set(key, [...(found.get(key) ?? []), { src: `runs/${run.id}/${frame.file}`, caption: frame.caption ?? '', board: screen, run: run.id }]);
      }
    }
  }
  return found;
}
