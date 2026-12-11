// Everything a new computer needs before `pnpm dev`, safe to run again (each step skips what
// is done): packages, the local database, the world's terrain tiles around each real map
// (not in git), then the tests. Plain JavaScript, so it runs before anything is installed.
//   pnpm bootstrap
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(`Node ${process.versions.node} is too old: 22.18 or newer runs TypeScript directly.`);
  process.exit(1);
}

const step = (title, command) => {
  console.log(`\n== ${title}\n$ ${command}`);
  execSync(command, { stdio: 'inherit' });
};

step('Packages', 'pnpm install');
step('Local database (the API\'s, in apps/server/.wrangler)',
  'pnpm --filter @f-light/server exec wrangler d1 migrations apply f-light --local');
// Baked by f-light-geodata, checked out beside this repo: it downloads elevation tiles (cached
// in its data/cache/build) on the first run, a few minutes.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const geodata = join(root, '..', 'f-light-geodata');
if (existsSync(join(geodata, 'package.json'))) {
  step('World terrain around the maps',
    `pnpm --dir "${geodata}" install && pnpm --dir "${geodata}" world-terrain KGHG --out="${join(root, 'apps', 'web', 'public', 'tiles', 'terrain')}"`);
} else {
  console.log(`\n== World terrain around the maps: skipped, no f-light-geodata at ${geodata}.`
    + '\nCheck it out there and run this again; until then the ground ends at each map\'s own terrain.');
}
step('Tests', 'pnpm test');
console.log('\nReady: pnpm dev');
