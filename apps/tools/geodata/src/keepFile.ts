// Files in the build cache, which every copy of the repo on a computer may share (paths.ts): two of them may
// want the same one at the same moment, so a file is there whole or not at all.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** What Windows says of a file that another program has open, or is replacing right now. */
const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
/** How often a busy file is asked for again, and how long after, ms. */
const AGAIN = 40, WAIT = 5;

/** Writes a file whole, under another name first. */
export function keepFile(file: string, data: NodeJS.ArrayBufferView | string): void {
  mkdirSync(dirname(file), { recursive: true });
  const mine = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    writeFileSync(mine, data);
    renameSync(mine, file);
  } catch (err) {
    rmSync(mine, { force: true });
    // Windows does not replace a file that someone is reading: they have the same one.
    if (!existsSync(file) || !BUSY.includes((err as NodeJS.ErrnoException).code ?? '')) throw err;
  }
}

/** A kept file, or nothing: also when another copy has just taken it away. */
export function keptFile(file: string): Buffer | undefined {
  for (let left = AGAIN; ; left--) {
    try { return readFileSync(file); } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      if (code === 'ENOENT') return undefined;
      if (!left || !BUSY.includes(code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, WAIT);
    }
  }
}
