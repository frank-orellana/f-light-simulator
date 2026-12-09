// Everything a new computer needs before `pnpm dev`, safe to run again (each step skips what
// is done): packages, the local database, the world's terrain tiles around each real map
// (not in git), then the tests. Plain JavaScript, so it runs before anything is installed.
//   pnpm bootstrap
import { execSync } from 'node:child_process';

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
// Downloads elevation tiles (cached in tools/.cache) on the first run: a few minutes.
step('World terrain around the maps', 'pnpm world-terrain marshfield 3');
step('Tests', 'pnpm test');
console.log('\nReady: pnpm dev');
