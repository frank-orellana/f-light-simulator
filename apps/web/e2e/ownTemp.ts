// A temporary folder of our own for the browsers our tools start. Playwright removes a browser's profile as it closes; one
// that is stopped or crashes leaves it, some 30 a day on Frank's computer. In a folder of our own we know whose they are,
// so the next start removes those of more than a day ago.
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const NAME = 'f-light-browsers', DAY_MS = 86_400_000;
const LEFT = /^(playwright|f-light-first-|f-light-geodata-)/;

/** Removes what browsers left in `folder` more than a day ago; what is in use, or not a browser's, stays. Which went. */
export function clearLeft(folder: string, now = Date.now()): string[] {
  return readdirSync(folder).filter((name) => {
    const one = join(folder, name);
    try {
      if (!LEFT.test(name) || now - statSync(one).mtimeMs < DAY_MS) return false;
      rmSync(one, { recursive: true, force: true });
      return true;
    } catch { return false; } // another tool removes it too, or a browser still has it open
  });
}

/** From here on this process and the browsers it starts keep their temporary files in our folder. */
export function useOwnTemp(): void {
  const folder = basename(tmpdir()) === NAME ? tmpdir() : join(tmpdir(), NAME);
  mkdirSync(folder, { recursive: true });
  clearLeft(folder);
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) process.env[name] = folder;
}
