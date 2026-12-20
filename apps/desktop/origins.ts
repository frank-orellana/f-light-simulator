// Writes origins.json beside a built game for the desktop app's content security policy:
// the API and remote places origins of that build mode (policy.cjs, buildOrigins).
//   node apps/desktop/origins.ts <mode> <built game folder>
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import policy from './policy.cjs';

const [mode, folder] = process.argv.slice(2);
if (!mode || !folder) throw new Error('Usage: node apps/desktop/origins.ts <mode> <built game folder>');
const web = join(import.meta.dirname, '../web');
const vite = createRequire(join(web, 'package.json')).resolve('vite');
// Vite is the web game's, found from there; its one function used here, typed by hand.
const { loadEnv } = await import(pathToFileURL(vite).href) as {
  loadEnv: (mode: string, envDir: string, prefixes: string) => Record<string, string>;
};
const connect = policy.buildOrigins(loadEnv(mode, web, 'VITE_'));
writeFileSync(join(resolve(folder), 'origins.json'), JSON.stringify({ connect }) + '\n');
