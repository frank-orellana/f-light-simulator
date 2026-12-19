// pnpm dev: runs `server.ts --dev` and restarts it when a server source file changes; the UI
// (src/ui) reloads itself through Vite, so its edits don't restart anything. Not `node --watch`:
// on Windows a file that is only read fires a change too (its last access time), so it restarted
// forever on node_modules and on Vite's temp config. Here a change counts only if the file's
// modified time moved.
import { spawn, type ChildProcess } from 'node:child_process';
import { readdirSync, statSync, watch } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('.', import.meta.url));
const isServerFile = (name: string) => /\.(ts|json)$/.test(name) && !/^ui[\\/]/.test(name);
const modifiedAt = (name: string) => {
  try {
    return statSync(join(SRC, name)).mtimeMs;
  } catch {
    return 0; // deleted
  }
};
const mtimes = new Map(readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(isServerFile).map((n) => [n, modifiedAt(n)]));

let child: ChildProcess | undefined;
const start = () => {
  child = spawn(process.execPath, [join(SRC, 'server.ts'), '--dev', ...process.argv.slice(2)], { stdio: 'inherit' });
};
let timer: NodeJS.Timeout | undefined;
function restart(name: string): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(`Changed ${name}: restarting the server`);
    if (!child || child.exitCode !== null || child.signalCode !== null) return start();
    child.once('exit', start);
    child.kill();
  }, 150);
}

watch(SRC, { recursive: true }, (_event, name) => {
  if (!name || !isServerFile(name)) return;
  const at = modifiedAt(name);
  if (mtimes.get(name) === at) return; // only read
  mtimes.set(name, at);
  restart(name);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    child?.kill();
    process.exit(0);
  });
}
start();
