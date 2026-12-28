// The API as its owner, for the tools that read or change what is the owner's (bugs.ts, accounts.ts).
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readDevToken } from '../../../scripts/devAdminToken.ts';

export function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function serverOf(name: string): { url: string; token?: string } {
  // The local server's own token, made by pnpm dev (scripts/devAdminToken.ts).
  if (name === 'local') return { url: `http://127.0.0.1:${process.env.API_PORT ?? 8787}`, token: readDevToken() };
  const file = join(homedir(), '.f-light', 'bug-servers.json');
  const known = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Record<string, { url: string; token?: string }> : {};
  return known[name] ?? fail(`${file} names no "${name}": { "${name}": { "url": "https://...", "token": "its ADMIN_TOKEN" } }`);
}

/** The server `--from` names. A call ends the program when no API answers, or it refuses the token; other answers are the caller's. */
export function ownerApi(from: string) {
  const { url, token } = serverOf(from);
  return {
    url,
    async call(path: string, init: { method?: string; body?: string } = {}): Promise<Response> {
      const res = await fetch(`${url}${path}`, { ...init, headers: token ? { authorization: `Bearer ${token}` } : {} })
        .catch(() => fail(`No API answers at ${url}${from === 'local' ? ': run pnpm dev' : ''}`));
      if (res.status === 403) fail(`${url} does not let you in: ${token ? 'the token is not its ADMIN_TOKEN' : 'a token is needed'}`);
      return res;
    },
  };
}
