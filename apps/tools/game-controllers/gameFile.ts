// The dev server's /game-file: the controllers built into the game (packages/core/src/data/controllers/
// shipped.json). GET reads them; POST { modelId } puts that controller in as it is shipped on the local
// server, or takes it out, and leaves the others alone. `pnpm controllers export` writes them all.
import { readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { validateDb, type ControllerDb } from '@f-light/core/controllers/db';
import { withShippedModel } from '@f-light/core/controllers/edit';
import { withDevToken } from '../../../scripts/devAdminToken.ts';

const FILE = fileURLToPath(new URL('../../../packages/core/src/data/controllers/shipped.json', import.meta.url));

function checked(v: unknown, what: string): ControllerDb {
  const r = validateDb(v);
  if (!r.ok) throw new Error(`${what}: ${r.error}`);
  return r.value;
}

async function shipModel(req: IncomingMessage, api: string): Promise<ControllerDb> {
  let text = '';
  for await (const part of req) if ((text += part).length > 1000) throw new Error('too long');
  const { modelId } = JSON.parse(text) as { modelId?: unknown };
  if (typeof modelId !== 'string' || !modelId) throw new Error('no modelId');
  const res = await fetch(`${api}/v1/controllers/shipped`, { headers: withDevToken(), signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`the local server answered ${res.status}`);
  const next = checked(withShippedModel(JSON.parse(readFileSync(FILE, 'utf8')) as ControllerDb, checked(await res.json(), 'the local server'), modelId), 'the result');
  writeFileSync(FILE, `${JSON.stringify(next, null, 1)}\n`);
  return next;
}

export async function gameFile(req: IncomingMessage, res: ServerResponse, api: string) {
  const send = (status: number, body: string) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(body); };
  try {
    if (req.method === 'GET') send(200, readFileSync(FILE, 'utf8'));
    // JSON only: a page of another site cannot send that without asking first.
    else if (req.method === 'POST' && req.headers['content-type']?.startsWith('application/json')) send(200, JSON.stringify(await shipModel(req, api)));
    else send(405, '{"error":"method"}');
  } catch (e) { send(500, JSON.stringify({ error: 'game_file', detail: (e as Error).message })); }
}
