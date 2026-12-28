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

const alive = (pid: number) => {
  try { process.kill(pid, 0); return true; } catch (err) { return (err as NodeJS.ErrnoException).code === 'EPERM'; }
};

/** Waits until no other heavy run is on, then takes the turn until this program ends, or until what it returns is called. */
export async function takeTurn(what: string, file = FILE, lookMs = 2000): Promise<() => void> {
  mkdirSync(dirname(file), { recursive: true });
  for (let said = false; ; ) {
    try {
      writeFileSync(file, JSON.stringify({ pid: process.pid, what, at: Date.now() } satisfies Turn), { flag: 'wx' });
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
    if (other && !said) {
      console.log(`Waiting for its turn: ${other.what} is on (one heavy run at a time).`);
      said = true;
    }
    await wait(lookMs);
  }
  const over = () => { process.off('exit', over); rmSync(file, { force: true }); };
  process.on('exit', over);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1));
  return over;
}
