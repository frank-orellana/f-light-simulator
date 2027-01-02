// How hot this computer is, and whether heavy work may start (Frank, 2027-01-01). `pnpm load --heat` (heatWatch.ts) reads
// the temperatures every 2 s and says by their averages when it is hot and when it is cool again; `pnpm job --heavy` and
// `pnpm load` ask here. The limits are in ~/.f-light/heat/settings.json, for every copy of the repo.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface HeatSettings {
  everySeconds: number;
  /** Hot when the average of any of these times reaches its limit, °C. */
  limits: { seconds: number; degrees: number }[];
  /** Cool again when the average of `resumeSeconds` is back at this, °C. */
  resumeAt: number;
  resumeSeconds: number;
  keepDays: number;
}
export const DEFAULTS: HeatSettings = {
  everySeconds: 2,
  limits: [{ seconds: 180, degrees: 95 }, { seconds: 600, degrees: 92 }, { seconds: 1200, degrees: 85 }],
  resumeAt: 75,
  resumeSeconds: 10,
  keepDays: 60,
};
/** °C; NaN without a sensor. */
export interface Temperatures { processor: number; card: number }
/** What is remembered for every program on this computer. */
export interface HeatState { at: number; processor: number | null; card: number | null; averages?: Record<string, (number | null)[]>; hot: boolean; why: string; watch?: number }

export const HEAT_FOLDER = join(homedir(), '.f-light', 'heat');
/** Without a look in this time, whether it was hot before no longer counts. */
export const FORGET_MS = 30 * 60_000;
/** The watch writes every 2 s: past this it does not run. */
const FRESH_MS = 15_000;

/** The settings, from the file where it says something else than the defaults. */
export function heatSettings(folder = HEAT_FOLDER): HeatSettings {
  let text: string;
  try { text = readFileSync(join(folder, 'settings.json'), 'utf8'); } catch { return DEFAULTS; }
  const settings = { ...DEFAULTS, ...(JSON.parse(text) as Partial<HeatSettings>) };
  const numbers = [settings.everySeconds, settings.resumeAt, settings.resumeSeconds, settings.keepDays, ...settings.limits.flatMap((l) => [l.seconds, l.degrees])];
  if (!settings.limits.length || numbers.some((n) => !(n > 0)) || settings.limits.some((l) => l.degrees <= settings.resumeAt)) {
    throw new Error(`${join(folder, 'settings.json')}: every number above 0, and every limit above resumeAt`);
  }
  return { ...settings, limits: [...settings.limits].sort((a, b) => a.seconds - b.seconds) };
}

export function readState(folder = HEAT_FOLDER): HeatState | undefined {
  try { return JSON.parse(readFileSync(join(folder, 'now.json'), 'utf8')) as HeatState; } catch { return undefined; }
}
export function writeState(state: HeatState, folder = HEAT_FOLDER) {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, 'now.json'), fresh = `${file}.${process.pid}`;
  writeFileSync(fresh, JSON.stringify(state));
  // Windows refuses while another program reads it; the next reading comes in 2 s.
  try { renameSync(fresh, file); } catch { /* next time */ }
}
const runs = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** The watch that runs now, if one does: not one stopped a moment ago, whose last state is still fresh. */
export const watchRunning = (state: HeatState | undefined, now = Date.now()) => (state?.watch && now - state.at < FRESH_MS && runs(state.watch) ? state.watch : undefined);
export const wasHot = (state: HeatState | undefined, now = Date.now()) => !!state?.hot && now - state.at < FORGET_MS;

/** One reading: the board's sensor, which follows the processor's load, and the graphics card. Windows only. */
export function readTemperatures(): Temperatures {
  const run = (program: string, args: string[]) => {
    try { return Number(execFileSync(program, args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || NaN); } catch { return NaN; }
  };
  return {
    processor: run('powershell', ['-NoProfile', '-Command', "[math]::Round((Get-Counter '\\Thermal Zone Information(*)\\High Precision Temperature').CounterSamples[0].CookedValue / 10 - 273.15)"]),
    card: run('nvidia-smi', ['--query-gpu=temperature.gpu', '--format=csv,noheader']),
  };
}

/** The temperatures now and whether heavy work must wait: as the watch says, or else by one reading, which the lowest
 * limit then judges, as nothing tells how long it has been so. */
export function heat(folder = HEAT_FOLDER, read = readTemperatures): Temperatures & { hot: boolean; why: string; resumeAt: number; watched: boolean } {
  const state = readState(folder), { limits, resumeAt } = heatSettings(folder);
  if (state && watchRunning(state)) return { processor: state.processor ?? NaN, card: state.card ?? NaN, hot: state.hot, why: state.why, resumeAt, watched: true };
  const now = read(), most = Math.max(now.processor || 0, now.card || 0), limit = Math.min(...limits.map((l) => l.degrees));
  const before = wasHot(state), hot = most >= limit || (before && most > resumeAt);
  const why = !hot ? '' : before && state ? state.why : `a reading of ${most} °C, limit ${limit}`;
  writeState({ at: Date.now(), ...now, hot, why }, folder);
  return { ...now, hot, why, resumeAt, watched: false };
}
