// The servers a desktop build was made for: the page asks its own origin (/api/v1/..., /places-dev/...), and the main
// process (main.cjs) sends that on to the one server written into the build, and nowhere else (policy.cjs, forwardTarget).
// The page never sees an address, so nothing in it, nor in the servers, is opened up for that. The dev app's is this
// computer's, by any of its addresses (core serverChoice.ts). build.ts puts this in one file for the packaged app.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { app, net, session } from 'electron';
import { askServer, serverChoice } from '../../packages/core/src/serverChoice.ts';
import policy, { type Server, type Servers } from './policy.cjs';

/** Whether it is our own API that answers there, and not a router or another program. */
async function isOurs({ api }: Server) {
  const res = await net.fetch(`${api}/v1/health`, { cache: 'no-store', credentials: 'omit' });
  return res.ok && ((await res.json()) as { ok?: unknown }).ok === true;
}

/** Sign-in is a cookie, which belongs to one address: with another in use, it goes along. */
function cookieKeeper(folder: string) {
  const file = join(folder, 'server.json');
  let last: string | undefined;
  try { last = (JSON.parse(readFileSync(file, 'utf8')) as { last?: string }).last; } catch { /* the first launch */ }
  let moving = Promise.resolve();
  const move = async (from: string | undefined, to: string) => {
    const { cookies } = session.defaultSession;
    if (from) {
      for (const old of await cookies.get({ url: to })) await cookies.remove(to, old.name);
      for (const { name, value, path, httpOnly, secure, sameSite, expirationDate } of await cookies.get({ url: from })) {
        await cookies.set({ url: to, name, value, path, httpOnly, secure, sameSite, expirationDate });
      }
    }
    writeFileSync(file, JSON.stringify({ last: to }));
  };
  return (to: string) => {
    if (to === last) return moving;
    const from = last;
    last = to;
    return moving = move(from, to).catch((error: unknown) => { console.warn('Sign-in could not go along:', error); });
  };
}

/** Sends the page's requests on to the build's servers; 502: none answers. */
export function forwarder({ servers, look }: Servers): (request: Request) => Promise<Response> {
  const at = new Map(servers.map((server) => [new URL(server.api).origin, server]));
  const choice = serverChoice([...at.keys()], (origin) => isOurs(at.get(origin)!), { now: Date.now, wait: (ms) => wait(ms) });
  const keepSignIn = cookieKeeper(app.getPath('userData'));

  return async (request) => {
    const url = new URL(request.url), reads = request.method === 'GET' || request.method === 'HEAD';
    const body = reads ? undefined : await request.arrayBuffer();
    const send = async (server: Server, signal?: AbortSignal) => {
      const target = policy.forwardTarget(url, server);
      if (!target) return new Response(null, { status: 404 });
      const headers = new Headers(request.headers);
      // To the API, this is its own page: it refuses writes that say another site, or (sign-in) nothing, as Electron's do.
      if (!reads) headers.set('origin', new URL(target).origin);
      return net.fetch(target, { method: request.method, headers, body, redirect: 'manual', credentials: 'include', signal });
    };
    try {
      if (!look) return await send(servers[0]);
      const answer = await askServer(choice, (origin) => {
        const stop = new AbortController();
        return { answer: keepSignIn(origin).then(() => send(at.get(origin)!, stop.signal)), stop: () => { stop.abort(); } };
      }, reads, (ms) => wait(ms));
      return answer ?? new Response(null, { status: 502 });
    } catch (error) {
      console.warn('No answer:', url.pathname, error instanceof Error ? error.message : error);
      return new Response(null, { status: 502 });
    }
  };
}
