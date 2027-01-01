// The few lines that matter of what a step of `pnpm job` wrote: our own commands' results, else its last lines.

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
export const linesWritten = (output: string) => output.replace(ANSI, '').split(/\r?\n|\r/).map((line) => line.trimEnd()).filter(Boolean);
export const cut = (line: string, most = 180) => (line.length > most ? `${line.slice(0, most - 1)}…` : line);

const tail = (lines: string[], most: number) => lines.slice(-most);

function check(lines: string[], failed: boolean, most: number): string[] {
  if (!failed) {
    const steps = lines.filter((l) => /^ok {3}\S/.test(l)), tests = lines.reduce((sum, l) => sum + Number(/^ok .*?(\d+) pass\b/.exec(l)?.[1] ?? 0), 0);
    return steps.length ? [`all ${steps.length} steps passed${tests ? `, ${tests} tests` : ''}`] : tail(lines, 1);
  }
  const names = lines.flatMap((l) => /^FAIL (.+?)\s+\d+ s\b/.exec(l)?.[1] ?? []);
  // Failed tests, type errors, lint errors; a test's ✖ stands twice.
  const errors = [...new Set(lines.filter((l) => /^\s*✖ (?!failing tests)|error TS\d+|^\s+\d+:\d+\s+(error|warning)\s|^\s*(\w*Error)\b.*:/.test(l)).map((l) => l.trim()))];
  if (!names.length && !errors.length) return tail(lines, most);
  return [...(names.length ? [`failed: ${names.join(', ')}`] : []), ...(errors.length ? errors : tail(lines, most))].slice(0, most);
}

function github(lines: string[], failed: boolean, most: number): string[] {
  const end = lines.filter((l) => /^(All passed|Not all passed):/.test(l)).slice(-1);
  if (!end.length) return tail(lines, most);
  const jobs = lines.filter((l) => l.startsWith('FAIL '));
  const url = failed ? lines.filter((l) => /^https:\/\/github\.com\//.test(l)).slice(-1) : [];
  return [...end, ...jobs.slice(0, most - 1 - url.length), ...url];
}

function bench(lines: string[], most: number): string[] {
  const end = lines.filter((l) => /^(No change from the baseline|Meant to cost more|Cheaper than the baseline|Not checked against|Saved .*baseline)/.test(l)).slice(-1);
  const worse = lines.filter((l) => l.startsWith('WORSE '));
  if (!end.length && !worse.length) return tail(lines, most);
  const shown = worse.length > most - 1 ? [...worse.slice(0, most - 2), `and ${worse.length - most + 2} more WORSE`] : worse;
  return [...shown, ...end];
}

function place(lines: string[], failed: boolean, most: number): string[] {
  const built = lines.filter((l) => l.startsWith('place.json: version'));
  if (!failed && built.length) return built.length > 1 ? [`${built.length} places built`, ...tail(built, most - 1)] : built;
  const error = lines.find((l) => /^\s*(\w*Error)\b|^\s*✖/.test(l)), step = lines.filter((l) => /^\[step \d+\/\d+\]/.test(l)).slice(-1);
  return error ? [...step, error.trim()] : tail(lines, most);
}

export function verdict(command: string, code: number, output: string, most = 3): string[] {
  const lines = linesWritten(output), failed = code !== 0;
  const of = /\bpnpm (run )?check\b/.test(command) ? (command.includes('--github') ? github : check)
    : /\bpnpm (run )?bench\b/.test(command) ? (all: string[], _failed: boolean, n: number) => bench(all, n)
      : /\bplaces (build|rebuild)\b/.test(command) ? place : undefined;
  return (of ? of(lines, failed, most) : tail(lines, most)).map((line) => cut(line));
}
