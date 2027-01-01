const { app, BrowserWindow, Menu, net, powerSaveBlocker, protocol, screen, session, shell } = require('electron');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const policy = require('./policy.cjs');

const root = join(__dirname, 'dist');
const tool = policy.toolOrigin({ packaged: app.isPackaged, args: process.argv });
const origin = tool ?? 'flight://game';
protocol.registerSchemesAsPrivileged([{
  scheme: 'flight',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

/** @type {import('./servers.ts').Forwarder | undefined} */
let server;
/** One of our .ts files, which build.ts puts in one .cjs each. */
const ownModule = (/** @type {string} */ name) => require(join(__dirname, name + (app.isPackaged ? '.cjs' : '.ts')));

/** Packaged: the servers written into the build (build.ts). Not packaged: this computer's API and geodata, as Vite's proxy gives the preview. */
function connect() {
  const servers = app.isPackaged ? policy.readServers(readText(join(__dirname, 'servers.json'))) : {
    look: false,
    servers: [{ api: 'http://127.0.0.1:' + (process.env.API_PORT ?? 8787), places: 'http://127.0.0.1:' + (process.env.GEODATA_PORT ?? 8790) + '/places' }],
  };
  if (!servers) return;
  const { forwarder } = ownModule('servers');
  server = forwarder(servers);
}

/** @param {Request} request */
async function serve(request) {
  const url = new URL(request.url);
  if (url.host !== 'game') return new Response(null, { status: 403 });
  // Only the servers this build was made for; the players' own has none.
  if (policy.isForwarded(url.pathname)) return server ? server.forward(request) : new Response(null, { status: 404 });

  // Reject encoded separators, dot segments and Windows drive/stream names.
  const parts = url.pathname === '/' ? ['index.html'] : url.pathname.slice(1).split('/').map(decodeURIComponent);
  if (parts.some(part => !part || /[\\/:\0]|[. ]$/.test(part))) return new Response(null, { status: 400 });
  const file = join(root, ...parts);
  if (!existsSync(file)) return new Response(null, { status: 404 });
  return net.fetch(pathToFileURL(file).href);
}

const readText = (/** @type {string} */ path) => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };

// Lift the browser autoplay gesture gate so gamepad-only players hear sound right away.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Windows' taskbar groups windows by this: the installer's shortcut has the same (build.ts, appId).
const id = app.isPackaged ? JSON.parse(readText(join(__dirname, 'package.json'))).appId : 'com.flightsimulator.flight.unpackaged';
app.setAppUserModelId(id);

/** @type {ReturnType<typeof import('./signIn.ts').startSignIn>} */
const signIn = ownModule('signIn').startSignIn({ id, page: 'flight://game', api: async () => server?.api() });
if (!signIn) app.quit();
else app.whenReady().then(async () => {
  if (!tool && !existsSync(join(root, 'index.html'))) throw new Error('No built game: run pnpm desktop.');
  // The packaged game has no menu: its shortcuts reload, open developer tools and close the window.
  if (app.isPackaged) Menu.setApplicationMenu(null);
  connect();
  protocol.handle('flight', serve);
  // Besides its own origin, the page may reach only its build's API and remote places (origins.json).
  const csp = policy.contentSecurityPolicy(policy.readOrigins(readText(join(root, 'origins.json'))));
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['flight://game/*'] }, (details, done) => {
    done({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } });
  });

  // The window's own full screen (F11) is kept across launches.
  const stateFile = join(app.getPath('userData'), 'window.json');
  const state = policy.readWindowState(readText(stateFile));
  // --aside, for tests: on the screen chosen for tests (policy.cjs, testScreen) and without taking the keyboard from what is in use.
  // On Windows a tool window: window managers (PowerToys' FancyZones) would bring any other back to the screen in use. On Linux one of those cannot be minimised.
  const aside = app.commandLine.hasSwitch('aside');
  const other = aside ? policy.testScreen(screen.getAllDisplays(), screen.getPrimaryDisplay().id,
    readText(join(app.getPath('home'), '.f-light', 'test-screen')))?.workArea : undefined;
  const window = new BrowserWindow({
    ...(other && { x: other.x + 40, y: other.y + 40 }), ...(aside && { show: false, ...(process.platform === 'win32' && { type: 'toolbar' }) }),
    width: 1280, height: 800, autoHideMenuBar: true, fullscreen: state.fullScreen,
    // The packaged exe has its own, where the system reads it from there (not Linux); Electron's shows its own logo.
    ...(process.platform === 'linux' ? { icon: join(root, 'icon-512.png') } : app.isPackaged ? {} : { icon: join(__dirname, 'icon.ico') }),
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      devTools: !app.isPackaged, preload: join(__dirname, 'preload.cjs'),
      additionalArguments: policy.isSteamLaunch(process.env) ? ['--f-light-steam'] : [],
    },
  });
  signIn.attach(window);
  if (aside) window.showInactive();
  // The dev and test apps say so in the taskbar, and not the page's title.
  if (app.isPackaged) window.setTitle(app.name);
  window.on('page-title-updated', (event) => { if (app.isPackaged) event.preventDefault(); });
  // Only F11 is kept: the page's own Full screen button (the HTML API) is for this launch.
  let fromKey = false;
  const saveState = () => {
    if (!fromKey) return;
    fromKey = false;
    try { writeFileSync(stateFile, JSON.stringify({ fullScreen: window.isFullScreen() })); } catch { /* not kept */ }
  };
  window.on('enter-full-screen', saveState);
  window.on('leave-full-screen', saveState);
  window.webContents.on('before-input-event', (event, input) => {
    if (!policy.isFullScreenKey(input)) return;
    event.preventDefault();
    fromKey = true;
    window.setFullScreen(!window.isFullScreen());
  });
  // Controllers don't count as input to the system: keep the display awake while the game has focus.
  /** @type {number | undefined} */
  let awake;
  const syncAwake = () => {
    const want = window.isFocused() && window.isVisible() && !window.isMinimized();
    if (want && awake === undefined) awake = powerSaveBlocker.start('prevent-display-sleep');
    if (!want && awake !== undefined) { powerSaveBlocker.stop(awake); awake = undefined; }
  };
  for (const event of ['focus', 'blur', 'hide', 'show', 'minimize', 'restore']) window.on(/** @type {any} */ (event), syncAwake);
  // With background throttling off for controllers, document.hidden stays false: the page is told (platform/desktop.ts).
  const isHidden = () => !window.isVisible() || window.isMinimized();
  const syncHidden = () => {
    window.webContents.setAudioMuted(isHidden());
    window.webContents.send('window:hidden', isHidden());
  };
  for (const event of ['hide', 'show', 'minimize', 'restore']) window.on(/** @type {any} */ (event), syncHidden);
  window.webContents.on('did-finish-load', () => { if (isHidden()) syncHidden(); }); // loaded again meanwhile
  session.defaultSession.setPermissionRequestHandler((page, permission, answer, details) => {
    answer(permission === 'fullscreen' && details.isMainFrame && page === window.webContents &&
      details.requestingUrl.startsWith(origin + '/'));
  });
  // The page never leaves the game (or the tool, which its dev server also reloads); https links open in the system browser instead.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (policy.opensExternally(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (tool && URL.parse(url)?.origin === tool) return;
    event.preventDefault();
    if (policy.opensExternally(url)) shell.openExternal(url).catch(() => {});
  });
  await window.loadURL(origin + '/');
  // The installed direct download keeps itself up to date (update.cjs); unpackaged, Steam and builds
  // with no feed (no app-update.yml beside the app) don't check.
  const feed = existsSync(join(process.resourcesPath, 'app-update.yml'));
  if (policy.checksForUpdates({ packaged: app.isPackaged, steam: policy.isSteamLaunch(process.env), feed }))
    require('./update.cjs').checkForUpdates();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
app.on('window-all-closed', () => app.quit());
