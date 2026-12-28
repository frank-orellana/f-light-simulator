// Builds the game in preview mode into apps/desktop/dist and opens it in Electron, not packaged: with developer
// tools, the local API if it runs, and a saved profile of its own.
//   pnpm desktop              build it, then open it
//   pnpm desktop --no-build   open the last one built
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import electronModule from 'electron';
import { help } from '../../scripts/help.ts';
import { buildWeb } from './web.ts';

help(import.meta.url);
const dist = join(import.meta.dirname, 'dist');
if (!process.argv.includes('--no-build')) await buildWeb('preview', dist);
else if (!existsSync(join(dist, 'index.html'))) throw new Error('Nothing built yet: run pnpm desktop without --no-build.');
// Outside Electron, the electron package's export is the path to its executable.
process.exitCode = spawnSync(electronModule as unknown as string, [import.meta.dirname], { stdio: 'inherit' }).status ?? 1;
