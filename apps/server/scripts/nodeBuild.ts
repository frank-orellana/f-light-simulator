// pnpm --filter @f-light/server node:build: the API as one file for a server of our own (node/server.ts), with the
// migrations beside it, in dist-node/. That machine needs Node 24 and nothing else.
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
rmSync('dist-node', { recursive: true, force: true });
await build({
  entryPoints: ['node/server.ts'], outfile: 'dist-node/server.mjs', bundle: true, platform: 'node', target: 'node24', format: 'esm', sourcemap: true, logLevel: 'info',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }, // for what is still CommonJS
});
cpSync('migrations', 'dist-node/migrations', { recursive: true });
