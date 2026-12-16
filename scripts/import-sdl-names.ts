// Writes packages/core/src/data/controllers/sdl-names.json: controller names by USB vendor:product,
// taken from SDL_GameControllerDB (https://github.com/mdqinc/SDL_GameControllerDB, zlib licence).
//
// Only the names are taken. The button and axis maps in that file are for SDL's own drivers on each
// OS, not for the browser's Gamepad API, so they are not used (docs/CONTROLLER_DB.md, "Names from SDL").
//
//   node scripts/import-sdl-names.ts            downloads the pinned commit below
//   node scripts/import-sdl-names.ts <commit>   downloads another commit (then update COMMIT)
//   node scripts/import-sdl-names.ts --file <path to gamecontrollerdb.txt> --commit <sha>
import { readFileSync, writeFileSync } from 'node:fs';
import { help } from './help.ts';
import { namesFromDb, type SdlNames } from '../packages/core/src/controllers/sdlDb.ts';

help(import.meta.url);

const REPO = 'https://github.com/mdqinc/SDL_GameControllerDB';
const COMMIT = 'f0e9ec465dd6b976c34ce20bde27a149a1815926';
const OUT = new URL('../packages/core/src/data/controllers/sdl-names.json', import.meta.url);

async function main() {
  const args = process.argv.slice(2);
  const fileAt = args.indexOf('--file');
  const commitAt = args.indexOf('--commit');
  const commit = commitAt >= 0 ? args[commitAt + 1] : (fileAt < 0 && args[0]) || COMMIT;
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`not a commit: ${commit}`);
  const text = fileAt >= 0
    ? readFileSync(args[fileAt + 1], 'utf8')
    : await (await fetch(`https://raw.githubusercontent.com/mdqinc/SDL_GameControllerDB/${commit}/gamecontrollerdb.txt`)).text();
  const names = namesFromDb(text);
  const data: SdlNames = {
    source: { url: `${REPO}/blob/${commit}/gamecontrollerdb.txt`, commit, license: 'zlib', at: new Date().toISOString().slice(0, 10) },
    names,
  };
  writeFileSync(OUT, `${JSON.stringify(data, null, 1)}\n`);
  console.log(`${Object.keys(names).length} names written to ${OUT.pathname}`);
}

await main();
