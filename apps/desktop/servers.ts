// The servers a desktop build was made for: the page asks its own origin (/api/v1/..., /places-dev/...), and the main
// process (main.cjs) sends that on to the one server written into the build, and nowhere else (policy.cjs, forwardTarget).
// The page never sees an address, so nothing in it, nor in the servers, is opened up for that. The dev app's is this
// computer's, by any of its addresses (core serverChoice.ts). build.ts puts this in one file for the packaged app.
import { setTimeout as wait } from 'node:timers/promises';
import { net } from 'electron';
import { askServer, serverChoice } from '../../packages/core/src/serverChoice.ts';
import policy, { type Server, type Servers } from './policy.cjs';

/** Whether it is our own API that answers there, and not a router or another program. */
async function isOurs({ api }: Server) {
  const res = await net.fetch(`${api}/v1/health`, { cache: 'no-store', credentials: 'omit' });
  return res.ok && ((await res.json()) as { ok?: unknown }).ok === true;
}

export interface Forwarder {
  /** Sends the page's request on to the build's servers; 502: none answers. */
  forward(request: Request): Promise<Response>;
  /** The API in use, for what the system's browser opens. */
  api(): Promise<string | undefined>;
}

export function forwarder({ servers, look }: Servers): Forwarder {
  const at = new Map(servers.map((server) => [new URL(server.api).origin, server]));
  const choice = serverChoice([...at.keys()], (origin) => isOurs(at.get(origin)!), { now: Date.now, wait: (ms) => wait(ms) });

  const forward = async (request: Request) => {
    const url = new URL(request.url), reads = request.method === 'GET' || request.method === 'HEAD';
    const body = reads ? undefined : await request.arrayBuffer();
    const send = async (server: Server, signal?: AbortSignal) => {
      const target = policy.forwardTarget(url, server);
      if (!target) return new Response(null, { status: 404 });
      const headers = new Headers(request.headers);
      // The desktop app's name to the API (its APP_ORIGINS). The session is the token that the page sends, never a cookie.
      // The maps' server gets none: a developer's refuses every origin it doesn't know.
      if (url.pathname.startsWith('/api/')) headers.set('origin', 'flight://game');
      else headers.delete('origin');
      return net.fetch(target, { method: request.method, headers, body, redirect: 'manual', credentials: 'omit', signal });
    };
    try {
      if (!look) return await send(servers[0]);
      const answer = await askServer(choice, (origin) => {
        const stop = new AbortController();
        return { answer: send(at.get(origin)!, stop.signal), stop: () => { stop.abort(); } };
      }, reads, (ms) => wait(ms));
      return answer ?? new Response(null, { status: 502 });
    } catch (error) {
      console.warn('No answer:', url.pathname, error instanceof Error ? error.message : error);
      return new Response(null, { status: 502 });
    }
  };
  return {
    forward,
    api: async () => (look ? at.get((await choice.current()) ?? '')?.api : servers[0].api),
  };
}
