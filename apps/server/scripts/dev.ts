// pnpm dev for the API: one local server for every copy of the repo on this machine, so all
// telemetry lands in one database. If an f-light server already answers on the port (another
// copy's pnpm dev), this copy uses it and starts none; else it applies the migrations and
// starts wrangler dev. A server of this copy's own: pick another port with API_PORT (the web
// app's proxy reads it too), e.g. `API_PORT=8788 pnpm dev` (PowerShell: `$env:API_PORT=8788;
// pnpm dev`).
// The owner's calls (controller changes, bug reports) need the admin token here too: each server
// it starts gets a new one, kept for the tools in ~/.f-light/dev-admin-token (scripts/devAdminToken.ts).
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newDevToken } from '../../../scripts/devAdminToken.ts';
import { help } from '../../../scripts/help.ts';

help(import.meta.url);

const port = Number(process.env.API_PORT ?? 8787);

async function answering() {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/v1/health`, { signal: AbortSignal.timeout(2000) });
    return r.ok && (await r.json() as { ok?: boolean }).ok === true;
  } catch {
    return false; // nothing there, or not ours
  }
}

if (await answering()) {
  console.log(`API: using the f-light server already on :${port} (another copy's pnpm dev); its database gets this copy's data.`);
  console.log(`     For a server of this copy's own, set API_PORT to another port, e.g. API_PORT=8788.`);
} else {
  // The places players search; without Geodata it says so, and the rest works.
  spawnSync(process.execPath, [fileURLToPath(new URL('loadPlaces.ts', import.meta.url))], { stdio: 'inherit' });
  const token = newDevToken();
  const run = spawn(`wrangler d1 migrations apply f-light --local && wrangler dev --port ${port} --var DEV_WRITES:1 --var ADMIN_TOKEN:${token}`, { shell: true, stdio: 'inherit' });
  run.on('exit', (code) => process.exit(code ?? 1));
}
