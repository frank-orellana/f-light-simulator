// Our test server, as the scripts here reach it. Which machine: ~/.f-light/test-server.json, never in the repo:
//   host     user@address
//   key      the path of its SSH key
//   origins  pages the API lets in besides our test site (TEST_SITE): addresses with commas between them (optional)
import { spawnSync, type StdioOptions } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { TEST_SITE } from '../../web/testServers.ts';

const FILE = join(homedir(), '.f-light', 'test-server.json');

export function testMachine(file = FILE): { host: string; key: string; origins: string[] } {
  if (!existsSync(file)) throw new Error(`${file} is missing: it names the test server (see the top of apps/server/scripts/testMachine.ts)`);
  const { host, key, origins = '' } = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string | undefined>;
  if (!host || !key) throw new Error(`${file} needs "host" and "key"`);
  if (/[^\w:/.,*-]/.test(origins)) throw new Error(`"origins" in ${file}: addresses with commas between them`);
  return { host, key, origins: [...new Set([TEST_SITE, ...origins.split(',').filter(Boolean)])] };
}

interface RunOptions { input?: string | Uint8Array; /** A file's descriptor: what it prints goes there. */ out?: number }
/** Runs it and gives what it printed. Its errors are shown. */
export function run(program: string, what: string[], { input, out }: RunOptions = {}): string {
  const stdio: StdioOptions = [input === undefined ? 'ignore' : 'pipe', out ?? 'pipe', 'inherit'];
  const { status, stdout, error } = spawnSync(program, what, { encoding: 'utf8', input, stdio });
  if (status !== 0) throw error ?? new Error(`${program} failed${stdout ? `:\n${stdout}` : ''}`);
  return stdout ?? '';
}

export function connection({ host, key } = testMachine()) {
  const login = ['-i', key, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15'];
  return {
    ssh: (command: string, options?: RunOptions) => run('ssh', [...login, host, command], options),
    /** Copies a file or folder to a path in the home folder there. */
    send: (from: string, to: string) => run('scp', [...login, '-Cqr', from, `${host}:${to}`]),
  };
}
