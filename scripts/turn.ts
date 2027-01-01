// One heavy run at a time on this computer, whichever copy of the repo starts it: several at once left it without
// memory (2026-12). Whose turn it is stands in a file outside the copies (~/.f-light).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const FILE = join(homedir(), '.f-light', 'heavy-run.json');
/** Longer than any run: past it, the program of that number is another one. */
const LONGEST_MS = 60 * 60_000;

interface Turn { pid: number; what: string; at: number }

/** In what a run starts while it holds the turn (pnpm job --heavy): its number, so that a check in it does not wait for it. */
export const HELD_BY = 'F_LIGHT_TURN';
/** A turn held longer than this says it is still there. */
const SAY_MS = 5 * 60_000;

const alive = (pid: number) => {
  try { process.kill(pid, 0); return true; } catch (err) { return (err as NodeJS.ErrnoException).code === 'EPERM'; }
};

/** Waits until no other heavy run is on, then takes the turn until this program ends, or until what it returns is called. */
export async function takeTurn(what: string, file?: string, lookMs?: number, say?: (waiting: string) => void): Promise<() => void>;
/** Waits at most so long, ms: undefined when the other still runs then. */
export async function takeTurn(what: string, file: string | undefined, lookMs: number | undefined, say: ((waiting: string) => void) | undefined, mostMs: number): Promise<(() => void) | undefined>;
export async function takeTurn(what: string, file = FILE, lookMs = 2000, say: (waiting: string) => void = console.log, mostMs = Infinity): Promise<(() => void) | undefined> {
  const since = Date.now();
  mkdirSync(dirname(file), { recursive: true });
  const write = (flag: string) => writeFileSync(file, JSON.stringify({ pid: process.pid, what, at: Date.now() } satisfies Turn), { flag });
  for (let said = false; ; ) {
    try {
      write('wx');
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
    let other: Turn | undefined;
    try { other = JSON.parse(readFileSync(file, 'utf8')) as Turn; } catch { /* over, or being written, just now */ }
    if (other && (!alive(other.pid) || Date.now() - other.at > LONGEST_MS)) {
      rmSync(file, { force: true });
      continue;
    }
    if (other && other.pid === Number(process.env[HELD_BY])) return () => {};
    if (other && !said) {
      say(`Waiting for its turn: ${other.what} is on (one heavy run at a time).`);
      said = true;
    }
    if (Date.now() - since > mostMs) return undefined;
    await wait(lookMs);
  }
  const still = setInterval(() => write('w'), SAY_MS);
  still.unref();
  const over = () => { clearInterval(still); process.off('exit', over); rmSync(file, { force: true }); };
  process.on('exit', over);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1));
  return over;
}
