// pnpm dev: runs `server.ts --dev` and restarts it when a server source file changes; the UI
// (src/ui) reloads itself through Vite, so its edits don't restart anything. Not `node --watch`:
// on Windows a file that is only read fires a change too (its last access time), so it restarted
// forever on node_modules and on Vite's temp config. Here a change counts only if the file's
// modified time moved. A restart, or Ctrl+C, asks the server to stop over IPC, so it stops its
// builds first (server.ts shutdown): on Windows a kill would end it at once, and they would run on.
// start.bat runs this too.
import { spawn, type ChildProcess } from 'node:child_process';
import { readdirSync, statSync, watch } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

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
  child = spawn(process.execPath, [join(SRC, 'server.ts'), '--dev', ...process.argv.slice(2)], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
};
/** Stops the server and waits for it; killed if it has not stopped in 3 s. */
function stop(proc: ChildProcess): Promise<void> {
  return new Promise((done) => {
    if (proc.exitCode !== null || proc.signalCode !== null) return done();
    proc.once('exit', () => done());
    if (proc.connected) proc.send('shutdown');
    else proc.kill();
    setTimeout(() => proc.kill(), 3000).unref();
  });
}
/** One restart after another, never two servers at once. */
let restarting = Promise.resolve();
let timer: NodeJS.Timeout | undefined;
function restart(name: string): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(`Changed ${name}: restarting the server`);
    restarting = restarting.then(async () => {
      if (child) await stop(child);
      start();
    });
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
    (child ? stop(child) : Promise.resolve()).then(() => process.exit(0)).catch(() => process.exit(1));
  });
}
start();
