// Which built maps a command looks at: this computer's live ones, a trial's (pnpm places trial), or a folder's.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { COMPUTER_SETTINGS, DATA, PLACES_DIR } from './paths.ts';
import { placesOf } from './place/trial.ts';

const settings = (): { places?: string; placeWork?: string } => (existsSync(COMPUTER_SETTINGS) ? JSON.parse(readFileSync(COMPUTER_SETTINGS, 'utf8')) : {});
export const livePlaces = () => (process.env.F_LIGHT_PLACES ? PLACES_DIR : resolve(settings().places ?? PLACES_DIR));

/** which: the name of a trial, or a folder. */
export function placesIn(which?: string): string {
  const trial = which && /^[\w-]+$/.test(which) ? placesOf(join(settings().placeWork ?? join(DATA, 'place-work'), 'trials', which)) : undefined;
  return trial && existsSync(trial) ? trial : which ? resolve(which) : livePlaces();
}
