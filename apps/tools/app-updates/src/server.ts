// The Android dev and test apps for phones on the home network, without a cable or adb: `pnpm --filter app-updates dev`, or
// App updates in the developer dashboard.
//   GET  /              the page (page.ts)
//   GET  /apps.json     what is here, and the newest main: the dev app asks (web/src/platform/appUpdates.ts)
//   GET  /<channel>.apk the newest dev or test app
//   POST /build/<channel>  builds the newest main; for paired devices only, as all that changes something here
import { createReadStream } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { allowDevice } from 'web-dev-dashboard/guard';
import { newestMain, startBuild, state } from './builder.ts';
import { CHANNELS, fileOf, isChannel, keptApp, PORT } from './kept.ts';
import { fromHome } from './network.ts';
import { page, type Status } from './page.ts';

const send = (res: ServerResponse, code: number, type: string, body: string, headers = {}) =>
  void res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers }).end(body);
const json = (res: ServerResponse, code: number, value: unknown) =>
  send(res, code, 'application/json', JSON.stringify(value), { 'Access-Control-Allow-Origin': '*' }); // the dev app's page is of another address

async function status(): Promise<Status> {
  return { apps: Object.fromEntries(CHANNELS.map((c) => [c, keptApp(c)])), main: await newestMain(), ...state() };
}

export async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!fromHome(req.socket.remoteAddress)) return void res.writeHead(403).end();
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  const build = /^\/build\/(\w+)$/.exec(pathname)?.[1];
  if (req.method === 'POST' && isChannel(build)) {
    if (!allowDevice(req, res)) return;
    return json(res, startBuild(build) ? 202 : 409, {});
  }
  if (req.method !== 'GET') return void res.writeHead(405).end();
  if (pathname === '/pair') { // sends a device that is not paired to the dashboard
    if (allowDevice(req, res)) res.writeHead(302, { Location: '/' }).end();
    return;
  }
  if (pathname === '/') return send(res, 200, 'text/html; charset=utf-8', page(await status(), req.headers['accept-language']));
  if (pathname === '/apps.json') return json(res, 200, await status());
  const channel = /^\/(\w+)\.apk$/.exec(pathname)?.[1], app = isChannel(channel) && keptApp(channel);
  if (!app) return void res.writeHead(404).end();
  res.writeHead(200, {
    'Content-Type': 'application/vnd.android.package-archive', 'Content-Length': app.bytes, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="f-light-${channel}-${app.build}.apk"`,
  });
  await pipeline(createReadStream(fileOf(app)), res).catch(() => res.destroy()); // the phone went away
}

if (import.meta.main) {
  createServer((req, res) => {
    answer(req, res).catch((err: unknown) => { console.error(err); if (!res.headersSent) res.writeHead(500); res.end(); });
  }).listen(PORT, '0.0.0.0', () => console.log(`App updates: http://localhost:${PORT}/`));
}
