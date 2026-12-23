// /v1/controllers: the controller database (docs/CONTROLLER_DB.md).
// Public: what shipped, and model images. Everything else (reading the whole database,
// writing, the seed, the telemetry view) only in local dev or with the admin token.
import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { validateDb, validateModel, validateInput, validateConnection, validateLayout, validateIssue } from '@f-light/core/controllers/db';
import { layoutNames } from '@f-light/core/controllers/match';
import { putRecord, removeRecord, RECORD_KINDS, seedImport, seedOfModel, shippedDb, type Entry, type RecordKind } from '@f-light/core/controllers/edit';
import { SEED_DB } from '@f-light/core/controllers/seed';
import type { AppDeps } from '../app.ts';
import { viewReport } from '../stores/events.ts';
import { apiError, readJson } from '../http.ts';

/** Who may change the database: anyone on a local dev server, or whoever has the admin token. */
export interface ControllerAccess {
  devWrites?: boolean;
  adminToken?: string;
}

const RECORD_BYTES = 256 * 1024;
export const IMAGE_BYTES = 512 * 1024;
/** Seconds a browser may keep the shipped layouts (GET /v1/controllers/shipped). */
export const SHIPPED_MAX_AGE = 300;
const IMAGE_TYPES = ['image/webp', 'image/jpeg', 'image/png'];

const VALIDATE = {
  model: validateModel, input: validateInput, connection: validateConnection, layout: validateLayout, issue: validateIssue,
} as const;

/** Compares without stopping at the first difference, so timing does not leak the token. */
function sameToken(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function ownerOnly(access: ControllerAccess = {}): MiddlewareHandler {
  return async (c, next) => {
    const auth = c.req.header('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const ok = access.devWrites || (!!access.adminToken && !!token && sameToken(token, access.adminToken));
    if (!ok) return apiError(c, 403, 'forbidden');
    await next();
  };
}

const isKind = (k: string): k is RecordKind => (RECORD_KINDS as readonly string[]).includes(k);

function toBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64: string) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function controllerRoutes({ stores, now, controllerAccess }: AppDeps) {
  const store = stores.controllers;
  const owner = ownerOnly(controllerAccess);
  const app = new Hono();

  // What the game may use; also what `pnpm controllers:export` writes into core.
  // Cached for a few minutes, so every game start doesn't read the whole database; a layout
  // shipped reaches players within that time. pnpm controllers:export fetches from Node, which
  // keeps no HTTP cache, so it always gets fresh data.
  app.get('/shipped', async (c) => {
    c.header('Cache-Control', `public, max-age=${SHIPPED_MAX_AGE}`);
    return c.json(shippedDb(await store.all()));
  });

  app.get('/images/:model', async (c) => {
    const img = await store.image(c.req.param('model'));
    if (!img) return apiError(c, 404, 'not_found');
    return c.body(fromBase64(img.data), 200, { 'content-type': img.mime, 'cache-control': 'no-cache' });
  });

  app.use('*', owner);

  app.use('/reports/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'private, no-store');
  });
  app.get('/reports/performance', async (c) => c.json(viewReport(await stores.events.recentPerformance())));
  app.get('/reports/flights', async (c) => {
    const rows = await stores.events.flightCounts();
    return c.json(rows.map((r) => [r.aircraft, r.assist, r.total]));
  });
  app.get('/reports/errors', async (c) => {
    const rows = await stores.events.errorCounts();
    return c.json(rows.map((r) => [r.code, r.version, r.total]));
  });
  // Types of events sent by clients newer than this server, not stored.
  app.get('/reports/skipped', async (c) => c.json(await stores.events.skipped()));
  app.get('/reports/controllers', async (c) => {
    const rows = await stores.events.controllers();
    return c.json(rows.map((r) => [r.key, r.installs, r.saved.length]));
  });

  app.get('/', async (c) => c.json(await store.all()));

  // Who can write: lets the dev screen say why it is read-only.
  app.get('/access', (c) => c.json({ write: true }));

  // Controllers players connected, by model key, and the database model each matches (if any).
  app.get('/seen', async (c) => {
    const [seen, db] = await Promise.all([stores.events.controllers(), store.all()]);
    const byKey = new Map<string, string>();
    for (const l of db.layouts) {
      const conn = db.connections.find((x) => x.id === l.connectionId);
      if (conn) for (const name of layoutNames(l.match)) if (!byKey.has(name)) byKey.set(name, conn.modelId);
    }
    return c.json(seen.map((s) => ({ ...s, modelId: byKey.get(s.key) ?? null })));
  });

  // Adds the looked-up seed: new records, and seed records nobody has changed since.
  // ?model=<id>: only that controller's (its model, inputs, connections and layouts).
  app.post('/seed', async (c) => {
    const seed = validateDb(SEED_DB, { seed: true });
    if (!seed.ok) return c.json({ error: 'invalid_seed', detail: seed.error }, 500);
    const model = c.req.query('model');
    const { db, written, kept } = seedImport(await store.all(), model ? seedOfModel(seed.value, model) : seed.value);
    const check = validateDb(db);
    if (!check.ok) return c.json({ error: 'conflict', detail: check.error }, 409);
    await store.put(written);
    return c.json({ written: written.length, kept });
  });

  // One record, added or replaced by the owner. The id is in the body.
  app.put('/records/:kind',
    bodyLimit({ maxSize: RECORD_BYTES, onError: (c) => apiError(c, 413, 'too_large') }),
    async (c) => {
      const kind = c.req.param('kind');
      if (!isKind(kind)) return apiError(c, 404, 'not_found');
      const json = await readJson(c);
      if (json === undefined || typeof json !== 'object' || json === null) return apiError(c, 400, 'bad_json');
      const r = VALIDATE[kind]({ ...json, editedBy: 'owner', updatedAt: now() });
      if (!r.ok) return c.json({ error: 'invalid', detail: r.error }, 400);
      // A model's image is set by the image routes only.
      const current = await store.all();
      if (kind === 'model') {
        const before = current.models.find((m) => m.id === r.value.id);
        const value = r.value as typeof current.models[number];
        if (before?.image) value.image = before.image; else delete value.image;
      }
      const entry = { kind, value: r.value } as Entry;
      const next = putRecord(current, entry);
      if (!next.ok) return c.json({ error: 'invalid', detail: next.error }, 400);
      await store.put([entry]);
      return c.json(r.value);
    });

  // Removes a record and what depends on it (a model's inputs, connections and layouts...).
  app.delete('/records/:kind', async (c) => {
    const kind = c.req.param('kind');
    const id = c.req.query('id');
    if (!isKind(kind) || !id) return apiError(c, 404, 'not_found');
    const current = await store.all();
    const list = current[({ model: 'models', input: 'inputs', connection: 'connections', layout: 'layouts', issue: 'issues' } as const)[kind]];
    if (!list.some((r) => r.id === id)) return apiError(c, 404, 'not_found');
    const { removed, updated } = removeRecord(current, kind, id);
    const t = now();
    await store.apply({
      remove: removed.map((e) => ({ kind: e.kind, id: e.value.id })),
      put: updated.map((e) => ({ kind: e.kind, value: { ...e.value, editedBy: 'owner', updatedAt: t } } as Entry)),
      removeImage: kind === 'model' ? id : undefined,
    });
    return c.json({ removed: removed.length, updated: updated.length });
  });

  // The model's reference image: raw bytes (webp, jpeg or png), resized by the browser.
  app.put('/images/:model',
    bodyLimit({ maxSize: IMAGE_BYTES, onError: (c) => apiError(c, 413, 'too_large') }),
    async (c) => {
      const id = c.req.param('model');
      const mime = (c.req.header('content-type') ?? '').split(';')[0].trim();
      if (!IMAGE_TYPES.includes(mime)) return apiError(c, 415, 'unsupported_type');
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (!bytes.length) return apiError(c, 400, 'empty');
      const current = await store.all();
      const model = current.models.find((m) => m.id === id);
      if (!model) return apiError(c, 404, 'not_found');
      const t = now();
      await store.putImage(id, { mime, data: toBase64(bytes), updatedAt: t });
      const value = { ...model, image: { mime, updatedAt: t }, editedBy: 'owner' as const, updatedAt: t };
      await store.put([{ kind: 'model', value }]);
      return c.json(value);
    });

  app.delete('/images/:model', async (c) => {
    const id = c.req.param('model');
    const current = await store.all();
    const model = current.models.find((m) => m.id === id);
    if (!model) return apiError(c, 404, 'not_found');
    const { image: _, ...rest } = model;
    const value = { ...rest, editedBy: 'owner' as const, updatedAt: now() };
    await store.apply({ put: [{ kind: 'model', value }], removeImage: id });
    return c.json(value);
  });

  return app;
}
