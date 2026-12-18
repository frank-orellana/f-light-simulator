const { app, BrowserWindow, net, protocol, session } = require('electron');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const root = join(__dirname, 'dist');
const port = Number(process.env.API_PORT ?? 8787);
const geodataPort = Number(process.env.GEODATA_PORT ?? 8790);
const origin = 'flight://game';
protocol.registerSchemesAsPrivileged([{
  scheme: 'flight',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

async function serve(request) {
  const url = new URL(request.url);
  if (url.host !== 'game') return new Response(null, { status: 403 });
  if (url.pathname.startsWith('/api/v1/')) {
    if (app.isPackaged) return new Response(null, { status: 404 });
    // Only the local Worker. Keep the renderer on the game origin.
    const target = 'http://127.0.0.1:' + port + url.pathname.slice(4) + url.search;
    return net.fetch(target, {
      method: request.method, headers: request.headers, body: request.body, redirect: 'manual',
    });
  }
  if (url.pathname.startsWith('/places-dev/')) {
    if (app.isPackaged) return new Response(null, { status: 404 });
    // The local geodata server's places and world layers, as Vite's proxy gives the preview build.
    return net.fetch('http://127.0.0.1:' + geodataPort + '/places/' + url.pathname.slice('/places-dev/'.length) + url.search);
  }

  // Reject encoded separators, dot segments and Windows drive/stream names.
  const parts = url.pathname === '/' ? ['index.html'] : url.pathname.slice(1).split('/').map(decodeURIComponent);
  if (parts.some(part => !part || /[\\/:\0]|[. ]$/.test(part))) return new Response(null, { status: 400 });
  const file = join(root, ...parts);
  if (!existsSync(file)) return new Response(null, { status: 404 });
  return net.fetch(pathToFileURL(file).href);
}

app.whenReady().then(async () => {
  if (!existsSync(join(root, 'index.html'))) throw new Error('Run pnpm desktop:build first.');
  protocol.handle('flight', serve);
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['flight://game/*'] }, (details, done) => {
    done({ responseHeaders: {
      ...details.responseHeaders,
      'Content-Security-Policy': [
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
        "worker-src 'self' blob:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'",
      ],
    } });
  });

  const window = new BrowserWindow({
    width: 1280, height: 800, autoHideMenuBar: true,
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
    },
  });
  // With background throttling off for controllers, document.hidden stays false.
  const syncAudio = () => window.webContents.setAudioMuted(!window.isVisible() || window.isMinimized());
  for (const event of ['hide', 'show', 'minimize', 'restore']) window.on(event, syncAudio);
  session.defaultSession.setPermissionRequestHandler((page, permission, answer, details) => {
    answer(permission === 'fullscreen' && details.isMainFrame && page === window.webContents &&
      details.requestingUrl.startsWith(origin + '/'));
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  await window.loadURL(origin + '/');
}).catch(error => {
  console.error(error);
  app.exit(1);
});
app.on('window-all-closed', () => app.quit());
