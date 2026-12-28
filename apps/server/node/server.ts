// The API as a plain Node program with a SQLite file: for a server of our own, to test on (README, On a server of our own).
// It listens on this machine only: a tunnel or proxy in front of it gives it its address, HTTPS and cf-connecting-ip.
//   PORT (8787), DATA_DIR (./data: f-light.sqlite, places/ and bugs/), ALLOWED_ORIGINS and APP_ORIGINS (comma-separated), ADMIN_TOKEN;
//   sign-in, off without the first two: AUTH_SECRET, AUTH_BASE_URL, and the rest of src/authConfig.ts
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from '../src/app.ts';
import { authConfigFrom } from '../src/authConfig.ts';
import { d1Stores } from '../src/d1/index.ts';
import { cleanUp } from '../src/cleanUp.ts';
import { folderFiles, folderPrivateFiles } from './folderFiles.ts';
import { perMinute } from './limiter.ts';
import { sqliteD1 } from './sqliteD1.ts';

const { PORT = '8787', DATA_DIR = 'data', ALLOWED_ORIGINS = '', APP_ORIGINS = 'https://localhost,flight://game', ADMIN_TOKEN } = process.env;
const listOf = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean);
// The address can't be guessed from a request: the proxy in front asks for 127.0.0.1.
const auth = process.env.AUTH_BASE_URL ? authConfigFrom(process.env, false) : undefined;
const data = resolve(DATA_DIR);
mkdirSync(data, { recursive: true });
// Beside the bundle (pnpm node:build), or in the repo.
const migrations = fileURLToPath(new URL(import.meta.url.endsWith('.mjs') ? 'migrations/' : '../migrations/', import.meta.url));
const db = sqliteD1(join(data, 'f-light.sqlite'), migrations);
const stores = d1Stores(db, folderFiles(join(data, 'places')), folderPrivateFiles(join(data, 'bugs')));

const app = createApp({
  stores,
  allowedOrigins: listOf(ALLOWED_ORIGINS),
  appOrigins: listOf(APP_ORIGINS),
  ownerAccess: { adminToken: ADMIN_TOKEN || undefined },
  auth,
  // The limits are wrangler.jsonc's.
  allowRequest: perMinute(30),
  allowAuthRequest: perMinute(15),
  allowSearch: perMinute(60),
  allowBugs: perMinute(5),
});
const server = serve({ fetch: app.fetch, port: Number(PORT), hostname: '127.0.0.1' }, ({ port }) => console.log(`API on http://127.0.0.1:${port}, data in ${data}, sign-in ${auth ? 'on' : 'off'}`));

void stores.places.search(['a']).catch((err: unknown) => console.error('places to search', err)); // read now, not at the first search
const clean = () => cleanUp(stores, Date.now()).catch((err: unknown) => console.error('clean-up failed', err));
void clean();
setInterval(clean, 24 * 60 * 60 * 1000).unref();

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => server.close(() => { db.raw.close(); process.exit(0); }));
}
