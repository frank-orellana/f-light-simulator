// How far apart the chunks of a built place's own ground are where they meet (place/terrainSeams.ts), as the game draws and
// flies them. Since their edges are joined only rounding is left, 1 to 3 cm; more is a place built before that, or a fault.
//   pnpm check-seams               all built places
//   pnpm check-seams kbos lszh     these
// It warns and fails nothing.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLACES_DIR } from './paths.ts';
import { decodeTerrain } from './place/simCore.ts';
import { seamSteps } from './place/terrainSeams.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

/** Steps shown one by one, for each place. */
const SHOWN = 3;
const asked = process.argv.slice(2), file = (slug: string) => join(PLACES_DIR, slug, 'terrain.bin');
for (const slug of asked.length ? asked.map((name) => name.toLowerCase()) : readdirSync(PLACES_DIR).filter((name) => existsSync(file(name)))) {
  const bytes = readFileSync(file(slug)), steps = seamSteps(decodeTerrain(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)));
  const length = steps.reduce((sum, s) => sum + s.length, 0);
  console.log(`${slug.padEnd(16)} ${(length / 1000).toFixed(1).padStart(6)} km of seam with a step over 2 cm, the highest ${(steps[0]?.worst ?? 0).toFixed(3)} m`);
  for (const { along, at, from, length: m, worst } of steps.slice(0, SHOWN)) if (worst > 0.05) {
    console.log(`  ${worst.toFixed(2).padStart(6)} m  ${along === 'z' ? `x ${at}, z ${from} to ${from + 512}` : `z ${at}, x ${from} to ${from + 512}`}: ${Math.round(m)} m of it`);
  }
}
