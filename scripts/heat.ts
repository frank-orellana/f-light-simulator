// How hot this computer is, and whether heavy work may start (Frank, 2027-01-01): at HOT start nothing heavy until it is
// back at COOL. `pnpm load` shows the temperatures; `pnpm job --heavy` waits by them.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const HOT = 80, COOL = 60;
/** It was hot: this file stands until a reading at COOL, as what is between may start or not by where it came from. */
const FILE = join(homedir(), '.f-light', 'hot');
/** Longer than it takes to cool: past this nobody has looked, and the reading alone decides. */
const FORGET_MS = 30 * 60_000;

/** °C: the board's sensor, which follows the processor's load, and the graphics card. Windows only; NaN without a sensor. */
export function readTemperatures(): { processor: number; card: number } {
  const run = (program: string, args: string[]) => {
    try { return Number(execFileSync(program, args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || NaN); } catch { return NaN; }
  };
  return {
    processor: run('powershell', ['-NoProfile', '-Command', "[math]::Round((Get-Counter '\\Thermal Zone Information(*)\\High Precision Temperature').CounterSamples[0].CookedValue / 10 - 273.15)"]),
    card: run('nvidia-smi', ['--query-gpu=temperature.gpu', '--format=csv,noheader']),
  };
}

/** Whether it counts as hot, by the hottest reading and whether it was hot before. */
export function stillHot(degrees: number[], wasHot: boolean): boolean {
  const most = Math.max(...degrees.filter((d) => !Number.isNaN(d)));
  return most >= HOT || (wasHot && most > COOL);
}

/** The temperatures now and whether heavy work must wait, remembered for every program on this computer. */
export function heat(file = FILE, read = readTemperatures) {
  const temperatures = read();
  let wasHot = false;
  try { wasHot = Date.now() - statSync(file).mtimeMs < FORGET_MS; } catch { /* it was not */ }
  const hot = stillHot([temperatures.processor, temperatures.card], wasHot);
  if (!hot) rmSync(file, { force: true });
  else if (!wasHot || Math.max(temperatures.processor || 0, temperatures.card || 0) >= HOT) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '');
  }
  return { ...temperatures, hot };
}
