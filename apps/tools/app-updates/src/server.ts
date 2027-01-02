// The dev and test apps for the phones and computers of the home network, without a cable: `pnpm --filter app-updates dev`, or
// App updates in the developer dashboard.
//   GET  /              the page (page.ts)
//   GET  /apps.json     what is here, and the newest main: Android's dev app asks (web/src/platform/appUpdates.ts)
//   GET  /<channel>.apk the newest dev or test app for Android
//   GET  /windows-<channel>-setup.exe, -portable.exe   for Windows
//   POST /build/<system>-<channel>  builds the newest main; for paired devices only, as all that changes something here
import { createReadStream } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { allowDevice } from 'web-dev-dashboard/guard';
import { newestMain, startBuild, state } from './builder.ts';
import { CHANNELS, fileOf, isChannel, keptApp, keptWindows, PORT, SYSTEMS, type KeptFile } from './kept.ts';
import { fromHome } from './network.ts';
import { page, type Status } from './page.ts';

const send = (res: ServerResponse, code: number, type: string, body: string, headers = {}) =>
  void res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers }).end(body);
const json = (res: ServerResponse, code: number, value: unknown) =>
  send(res, code, 'application/json', JSON.stringify(value), { 'Access-Control-Allow-Origin': '*' }); // the dev app's page is of another address

async function status(): Promise<Status> {
  // apps: Android's, under that name since before there were others.
  return { apps: Object.fromEntries(CHANNELS.map((c) => [c, keptApp(c)])), windows: Object.fromEntries(CHANNELS.map((c) => [c, keptWindows(c)])), main: await newestMain(), ...state() };
}

/** The file a path asks for, and what a device saves it as. */
function download(pathname: string): { file: KeptFile; name: string; type: string } | undefined {
  const [, exe, part] = /^\/windows-(\w+)-(setup|portable)\.exe$/.exec(pathname) ?? [], apk = /^\/(\w+)\.apk$/.exec(pathname)?.[1];
  if (isChannel(exe) && (part === 'setup' || part === 'portable')) {
    const app = keptWindows(exe);
    return app && { file: app[part], name: `cadet-flight-${exe}-${part}-${app.build}.exe`, type: 'application/vnd.microsoft.portable-executable' };
  }
  const app = isChannel(apk) ? keptApp(apk) : undefined;
  return app && { file: app, name: `cadet-flight-${apk}-${app.build}.apk`, type: 'application/vnd.android.package-archive' };
}

export async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!fromHome(req.socket.remoteAddress)) return void res.writeHead(403).end();
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  const [, on, channel] = /^\/build\/(\w+)-(\w+)$/.exec(pathname) ?? [], system = SYSTEMS.find((s) => s === on);
  if (req.method === 'POST' && system && isChannel(channel)) {
    if (!allowDevice(req, res)) return;
    return json(res, startBuild({ system, channel }) ? 202 : 409, {});
  }
  if (req.method !== 'GET') return void res.writeHead(405).end();
  if (pathname === '/pair') { // sends a device that is not paired to the dashboard
    if (allowDevice(req, res)) res.writeHead(302, { Location: '/' }).end();
    return;
  }
  if (pathname === '/') return send(res, 200, 'text/html; charset=utf-8', page(await status(), req.headers['accept-language']));
  if (pathname === '/apps.json') return json(res, 200, await status());
  const asked = download(pathname);
  if (!asked) return void res.writeHead(404).end();
  res.writeHead(200, {
    'Content-Type': asked.type, 'Content-Length': asked.file.bytes, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `attachment; filename="${asked.name}"`,
  });
  await pipeline(createReadStream(fileOf(asked.file)), res).catch(() => res.destroy()); // the device went away
}

if (import.meta.main) {
  createServer((req, res) => {
    answer(req, res).catch((err: unknown) => { console.error(err); if (!res.headersSent) res.writeHead(500); res.end(); });
  }).listen(PORT, '0.0.0.0', () => console.log(`App updates: http://localhost:${PORT}/`));
}
