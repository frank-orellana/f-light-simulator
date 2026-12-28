// The local API's admin token in dev (docs/todo done file, security audit of 2026-12-25): the
// owner's calls (the controller database, bug reports, accounts) need it there too, as on a deployed
// server, so a device on the Wi-Fi cannot change them by reaching the server's address.
// apps/server/scripts/dev.ts makes a new one each time it starts a server; the controllers
// app's dev server, pnpm bug-reports and pnpm accounts read it. One file per port for the user on this PC, outside
// every copy of the repository (so git never sees it): one local server serves every copy, and a
// second one on another port (API_PORT) must not take the first one's token away.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** Where the token of the server on API_PORT (8787) is kept: F_LIGHT_DEV_TOKEN_FILE, else ~/.f-light/dev-admin-token-PORT. */
export const devTokenFile = () => process.env.F_LIGHT_DEV_TOKEN_FILE
  || join(homedir(), '.f-light', `dev-admin-token-${process.env.API_PORT ?? 8787}`);

/** A new random token, written to the file (readable by this user only), replacing the last. */
export function newDevToken(): string {
  const token = randomBytes(32).toString('base64url');
  const file = devTokenFile();
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${token}\n`, { mode: 0o600 });
  return token;
}

/** The token of the local server started last on this port; undefined when there is none. */
export function readDevToken(): string | undefined {
  try {
    return readFileSync(devTokenFile(), 'utf8').trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Headers with the local token as the Authorization, when there is one; the others kept. */
export function withDevToken(headers: Record<string, string> = {}): Record<string, string> {
  const token = readDevToken();
  return token ? { ...headers, authorization: `Bearer ${token}` } : headers;
}
