// Builds the game in preview mode into apps/desktop/dist and opens it in Electron, not packaged: with developer
// tools, the local API if it runs, and a saved profile of its own.
//   pnpm desktop              build it, then open it
//   pnpm desktop --no-build   open the last one built
//   pnpm desktop --controllers   open the controller manager in it instead, to check controllers in the desktop app; the
//                             game is not built, and its dev server must run on this computer
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import electronModule from 'electron';
import { help } from '../../scripts/help.ts';
import policy from './policy.cjs';
import { buildWeb } from './web.ts';

help(import.meta.url);
const dist = join(import.meta.dirname, 'dist');
const tool = policy.toolOrigin({ packaged: false, args: process.argv });
if (tool) {
  const answers = await fetch(tool, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
  if (!answers) {
    console.error(`The controller manager does not answer at ${tool}. Start it from the developer dashboard, or with pnpm --filter game-controllers dev.`);
    process.exit(1);
  }
} else if (!process.argv.includes('--no-build')) await buildWeb('preview', dist);
else if (!existsSync(join(dist, 'index.html'))) throw new Error('Nothing built yet: run pnpm desktop without --no-build.');
// Outside Electron, the electron package's export is the path to its executable.
process.exitCode = spawnSync(electronModule as unknown as string, [import.meta.dirname, ...(tool ? ['--controllers'] : [])], { stdio: 'inherit' }).status ?? 1;
