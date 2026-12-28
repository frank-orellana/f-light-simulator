// /v1/accounts: any player's account, for the owner (the admin token): pnpm accounts. A player's own is /v1/account.
// The body names the account: an address (URL) gets logged, and must hold no email or handle.
import { normalizeHandle } from '@f-light/core/account';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppDeps } from '../app.ts';
import { apiError, ownerOnly, readJson } from '../http.ts';

/** Each takes `{ account }`: an email address, or a handle with or without its @. */
export function accountsRoutes({ stores: { auth }, ownerAccess }: AppDeps) {
  const app = new Hono();
  app.use('*', ownerOnly(ownerAccess));
  app.use('*', async (c, next) => { await next(); c.header('Cache-Control', 'private, no-store'); });

  const find = async (body: unknown) => {
    const text = (body as { account?: unknown } | null | undefined)?.account;
    const name = typeof text === 'string' ? text.trim() : '';
    if (!name) return undefined;
    return auth.findAccount(name.lastIndexOf('@') > 0 ? { email: name.toLowerCase() } : { handle: normalizeHandle(name) });
  };
  const limit = bodyLimit({ maxSize: 2048, onError: (c) => apiError(c, 413, 'too_large') });

  app.post('/find', limit, async (c) => {
    const account = await find(await readJson(c));
    if (account === undefined) return apiError(c, 400, 'invalid');
    return account ? c.json({ account }) : apiError(c, 404, 'no_account');
  });
  // At once, with no week to change one's mind: what a player asks for themselves is /v1/account/deletion.
  app.post('/delete', limit, async (c) => {
    const account = await find(await readJson(c));
    if (account === undefined) return apiError(c, 400, 'invalid');
    if (!account) return apiError(c, 404, 'no_account');
    await auth.deleteUser(account.id);
    return c.json({ account });
  });
  return app;
}
