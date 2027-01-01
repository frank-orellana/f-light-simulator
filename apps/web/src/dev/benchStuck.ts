// A benchmark that gives up says where it stopped: in the result kept and in the terminal (benchRunner.ts, bench.ts).

/** A scene is measured as it is once its loading took this long, twice: before its work is measured, and after. */
export const SETTLE_MS = 90_000;
/** No news from the frame for this long while on screen: that preset is given up. Longer than a scene may take by its own limits. */
export const STUCK_MS = 2 * SETTLE_MS + 60_000;

/** What the benchmark waits for, asked from outside once it says nothing (globalThis.__bench.where). */
export interface Where {
  /** What it does, and for how long, s. */
  doing: string; seconds: number;
  /** What is still loading or being built. */
  lacks: string[];
  /** Frames drawn since the page was opened, and how long ago the last one was, s. */
  frames: number; sinceFrame: number;
  errors: string[];
}

/** where: undefined if the benchmark never began (or is of a build from before it could say). errors: those the page round it heard. */
export function stuckError(last: string, where: Where | undefined, errors: readonly string[]): string {
  const said = [...new Set([...where?.errors ?? [], ...errors])].map((error) => error.slice(0, 300));
  return [
    `stuck: no news for ${STUCK_MS / 1000} s, last "${last}"`,
    where ? `${where.doing} for ${where.seconds} s` : 'the benchmark in it had not begun, or cannot say where it is',
    ...where ? [
      where.lacks.length ? `waited for: ${where.lacks.join(', ')}` : 'nothing left to load',
      `${where.frames} frames drawn, the last ${where.sinceFrame} s ago`,
    ] : [],
    said.length ? `errors: ${said.slice(0, 5).join(' | ')}${said.length > 5 ? ` and ${said.length - 5} more` : ''}` : 'no errors',
  ].join('; ');
}
