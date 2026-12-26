// What this page logged, for a bug report (platform/bugReport.ts): every console line, kept in memory, and the game's own
// notes (logLine) that the console does not show. The dev server tells browsers to skip this file (vite.config.ts,
// sourcemapIgnoreList), so the console still names the line that logged.
import { LogRing } from '@f-light/core/logRing';
import { describeError } from './errors';

export const pageLog = new LogRing();

const LEVELS = ['error', 'warn', 'info', 'log', 'debug'] as const;

function textOf(args: unknown[]): string {
  const [first, ...rest] = args;
  // "%c[f-light]", then a style: the console's formatting, not a message.
  if (typeof first === 'string' && first.includes('%c')) {
    const styles = first.split('%c').length - 1;
    return [first.replaceAll('%c', ''), ...rest.slice(styles).map(describeError)].join(' ');
  }
  return args.map(describeError).join(' ');
}

export function logLine(level: string, ...args: unknown[]) {
  try { pageLog.add(performance.now(), level, textOf(args)); } catch { /* a log must never break what it logs */ }
}

export function keepConsole() {
  for (const level of LEVELS) {
    const shown = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      logLine(level, ...args);
      shown(...args);
    };
  }
}
