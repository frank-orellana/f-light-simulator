// The benchmark station (pnpm bench --station): one address a laptop keeps open, in full screen.
// Its page (src/dev/benchStation.ts) asks here for work; pnpm bench --on NAME, in any copy of the
// repo on this computer, gives it. The page opens each job's build through /job/<id>/, passed on to
// the server that run opened: the same origin, so the page stays as it is, whatever is measured.
// Only Node here, and jobs only from this computer: the address is open to the network.
import { request, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Answer, Beat, StationJob } from '../src/dev/stationMessages.ts';

/** Not among the ports --serve uses (4320 and up). */
export const STATION_PORT = 4310;
/** A page not heard of for this long is gone (its job: lose()); so is a job nobody asks about. */
const GONE_MS = 60_000;
/** A run gives its job to a station started again within this. */
const AGAIN_MS = 15_000;

/** port: of the build's own server, on this computer. */
export type Job = StationJob & { port: number };
export interface JobState { state: 'waiting' | 'running' | 'done'; page?: string; text?: string; failed?: string[] }
export type WaitingPage = Pick<Beat, 'name' | 'browser' | 'ready' | 'noGraphics'> & { busy: boolean };

type Kept = Job & JobState & { asked: number; lost: number };

export function createStation(version: string, now = Date.now, log: (line: string) => void = console.log) {
  const pages = new Map<string, Beat & { seen: number }>(), jobs = new Map<string, Kept>(), since = now();

  function tidy() {
    for (const [id, page] of pages) {
      if (now() - page.seen <= GONE_MS) continue;
      pages.delete(id);
      for (const job of jobs.values()) if (job.state === 'running' && job.page === id) lose(job, page);
    }
    for (const [id, job] of jobs) if (now() - job.asked > GONE_MS) jobs.delete(id);
  }
  /** Its page went away in the middle of it. Once may be a closed tab or lost Wi-Fi; twice, the job likely crashes the browser. */
  function lose(job: Kept, { name, browser }: Beat) {
    const what = `(${name}, ${browser || 'browser unknown'}; last heard: ${job.text ?? 'nothing'})`;
    const again = ++job.lost < 2;
    const why = `the browser was lost ${again ? 'once' : 'twice'} during this job ${what}`;
    log(`Job ${job.id} of ${job.from.copy}: ${why}. ${again ? 'Given once more.' : 'Failed, not given again.'}`);
    Object.assign(job, again ? { state: 'waiting', page: undefined } : { state: 'done', page: undefined, failed: [why] });
  }
  const runningOn = (name: string) => [...jobs.values()].some((job) => job.state === 'running' && pages.get(job.page!)?.name === name);

  function beat(said: Beat): Answer {
    pages.set(said.page, { ...said, seen: now() });
    tidy();
    if (said.job) {
      const job = jobs.get(said.job);
      // The station was started again meanwhile: the job goes on, once its run has given it again.
      if (!job && now() - since < AGAIN_MS) return { version };
      if (job?.state === 'waiting') Object.assign(job, { state: 'running', page: said.page });
      if (job?.state !== 'running' || job.page !== said.page) return { version, stop: true };
      if (said.text) job.text = said.text; // kept: should the page be lost, it says where
      if (said.done) Object.assign(job, { state: 'done', failed: said.failed });
      return { version };
    }
    // It has nothing, so what it had (its answer was lost on the way) is given again.
    let job = [...jobs.values()].find((one) => one.state === 'running' && one.page === said.page);
    if (!job && said.ready && !runningOn(said.name)) {
      job = [...jobs.values()].find((one) => one.state === 'waiting' && said.name.toLowerCase().includes(one.device.toLowerCase()));
    }
    if (!job) return { version };
    Object.assign(job, { state: 'running', page: said.page });
    const { id, device, presets, query, from } = job;
    return { version, job: { id, device, presets, query, from } };
  }

  /** A job seen before (its run asks again) stays as it is. */
  function add(job: Job) {
    if (!jobs.has(job.id)) jobs.set(job.id, { ...job, state: 'waiting', asked: now(), lost: 0 });
  }
  function look(id: string): JobState | undefined {
    tidy();
    const job = jobs.get(id);
    if (!job) return undefined;
    job.asked = now();
    return { state: job.state, page: job.page && pages.get(job.page)?.browser, text: job.text, failed: job.failed };
  }
  const waiting = (): WaitingPage[] => {
    tidy();
    return [...pages.values()].map(({ name, browser, ready, noGraphics, page }) => ({ name, browser, ready, noGraphics, busy: [...jobs.values()].some((job) => job.state === 'running' && job.page === page) }));
  };

  /** Its requests; next() for the station's own page and files. */
  function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const [path, query] = (req.url ?? '').split('?');
    const inJob = /^\/job\/([\w-]+)(\/.*)$/.exec(path);
    if (inJob) {
      const job = jobs.get(inJob[1]);
      if (job) passOn(req, res, job.port, inJob[2] + (query ? `?${query}` : ''));
      else res.writeHead(404).end();
      return;
    }
    if (path === '/' && !query) return void res.writeHead(302, { location: '/?bench=station' }).end();
    if (!path.startsWith('/station/')) return next();
    const answer = (body: unknown) => body === undefined ? void res.writeHead(404).end()
      : void res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));
    if (path === '/station/beat' && req.method === 'POST') return void readBody<Beat>(req).then((said) => answer(beat(said)), () => res.writeHead(400).end());
    // The rest is for pnpm bench on this computer: not for the network, nor a web page open here.
    if (!isLocal(req)) return void res.writeHead(403).end();
    if (path === '/station/pages') return answer(waiting());
    if (path === '/station/job' && req.method === 'POST') {
      return void readBody<Job>(req).then((job) => {
        if (!/^[\w-]+$/.test(job.id) || !Number.isInteger(job.port)) throw new Error('job');
        add(job);
        answer({});
      }).catch(() => res.writeHead(400).end());
    }
    answer(look(path.slice('/station/job/'.length)));
  }
  return { beat, add, look, waiting, handle };
}

const isLocal = (req: IncomingMessage) => /^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress ?? '') && !req.headers.origin;

async function readBody<T>(req: IncomingMessage): Promise<T> {
  let body = '';
  for await (const part of req.setEncoding('utf8')) {
    body += part as string;
    if (body.length > 100_000) throw new Error('too long');
  }
  return JSON.parse(body) as T;
}

/** To the job's own server; without the origin, as that server sees another host. */
function passOn(req: IncomingMessage, res: ServerResponse, port: number, path: string) {
  const { origin: _, ...headers } = req.headers;
  const to = request({ host: '127.0.0.1', port, path, method: req.method, headers: { ...headers, host: `127.0.0.1:${port}` } }, (from) => {
    res.writeHead(from.statusCode ?? 502, from.headers);
    from.pipe(res);
    from.on('error', () => res.destroy());
  });
  to.on('error', () => { if (res.headersSent) res.destroy(); else res.writeHead(502).end(); });
  res.on('close', () => to.destroy());
  req.pipe(to);
}

const local = `http://127.0.0.1:${STATION_PORT}/station`;
/** undefined: no station runs. */
export const waitingPages = () => fetch(`${local}/pages`).then((res) => res.json() as Promise<WaitingPage[]>, () => undefined);

/** Gives the station a job and waits until its device has done it; says how it goes. Returns the presets that failed. */
export async function runOnStation(job: Job, say: (text: string) => void): Promise<string[]> {
  let last = '';
  const tell = (text: string) => { if (text !== last) say(last = text); };
  for (;; await new Promise((resolve) => setTimeout(resolve, 2000))) {
    try {
      const res = await fetch(`${local}/job/${job.id}`);
      if (res.status === 404) { // new, or the station was started again
        const given = await fetch(`${local}/job`, { method: 'POST', body: JSON.stringify(job) });
        if (!given.ok) throw new Error(`The station refused the job: ${given.status}`);
        continue;
      }
      const { state, page, text, failed } = await res.json() as JobState;
      if (state === 'done') return failed ?? [];
      tell(state === 'waiting' ? `waiting for ${job.device}: its page must be open, in full screen and free` : `${page ?? ''}: ${text ?? 'starting'}`);
    } catch (err) {
      if (!(err instanceof TypeError)) throw err;
      tell('the station does not answer; still trying');
    }
  }
}
