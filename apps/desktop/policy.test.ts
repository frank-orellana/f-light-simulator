import { test } from 'node:test';
import assert from 'node:assert/strict';
import policy from './policy.cjs';

test('the build\'s API and places origins, without paths; relative addresses add none', () => {
  assert.deepEqual(policy.buildOrigins({
    VITE_API_URL: 'https://api.example.com/v1', VITE_PLACES_BASE_URL: 'https://cdn.example.com/places/',
  }), ['https://api.example.com', 'https://cdn.example.com']);
  assert.deepEqual(policy.buildOrigins({ VITE_API_URL: '/api', VITE_PLACES_BASE_URL: '/places-dev/' }), []);
  assert.deepEqual(policy.buildOrigins({}), []);
  assert.deepEqual(policy.originsOf(['https://a.test/x', 'https://a.test/y', 'ftp://b.test', 'javascript:alert(1)']), ['https://a.test']);
});

test('the content security policy lets the page connect to and show pictures from its own origin and those origins only', () => {
  const plain = policy.contentSecurityPolicy();
  assert.match(plain, /connect-src 'self' blob: data:;/);
  assert.match(plain, /default-src 'self'/);
  assert.match(plain, /object-src 'none'; base-uri 'none'$/);
  assert.match(policy.contentSecurityPolicy(['https://api.example.com/v1']), /connect-src 'self' blob: data: https:\/\/api\.example\.com;/);
  assert.match(policy.contentSecurityPolicy(['https://maps.example.com/v1']), /img-src 'self' blob: data: https:\/\/maps\.example\.com;/);
});

test('origins.json: its connect list, or nothing when missing or broken', () => {
  assert.deepEqual(policy.readOrigins('{"connect":["https://api.example.com"]}'), ['https://api.example.com']);
  assert.deepEqual(policy.readOrigins(''), []);
  assert.deepEqual(policy.readOrigins('{"connect":"https://api.example.com"}'), []);
  assert.deepEqual(policy.readOrigins('not json'), []);
});

test('requests go on only to the paths of the build\'s own server', () => {
  const server = { api: 'http://10.0.0.1:5173/api', places: 'http://10.0.0.1:5173/places-dev' };
  const target = (path: string) => policy.forwardTarget(new URL('flight://game' + path), server);
  assert.equal(target('/api/v1/health?a=1'), 'http://10.0.0.1:5173/api/v1/health?a=1');
  assert.equal(target('/places-dev/index.json?a=1'), 'http://10.0.0.1:5173/places-dev/index.json?a=1');
  assert.equal(target('/places-dev//elsewhere.example/x'), 'http://10.0.0.1:5173/places-dev//elsewhere.example/x');
  for (const path of ['/api/v2/x', '/api/', '/places/index.json', '/places-dev/%2e%2e/src/main.ts', '/api/v1/%2e%2e/%2e%2e/dev-state', '/places-dev/..%2f..'])
    assert.ok(!target(path) || target(path)!.startsWith('http://10.0.0.1:5173/places-dev/'), path);
  assert.equal(target('/api/v1/%2e%2e/%2e%2e/dev-state'), undefined);
  assert.equal(policy.forwardTarget(new URL('flight://game/api/v1/x'), { api: 'http://127.0.0.1:8787', places: 'http://127.0.0.1:8790/places' }), 'http://127.0.0.1:8787/v1/x');
});

test('servers.json: the servers of the dev and test apps; none in the players\' own', () => {
  const server = { api: 'https://api.example.com', places: 'https://maps.example.com' };
  assert.deepEqual(policy.readServers(JSON.stringify({ look: true, servers: [server] })), { look: true, servers: [server] });
  assert.deepEqual(policy.readServers(JSON.stringify({ servers: [server] })), { look: false, servers: [server] });
  for (const bad of ['', 'no', '{}', '{"servers":[]}', '{"servers":[{"api":"file:///c:/x","places":"https://a.example"}]}', '{"servers":[{"api":"https://a.example/","places":"https://a.example"}]}'])
    assert.equal(policy.readServers(bad), undefined, bad);
});

test('only plain https links open in the system browser', () => {
  assert.equal(policy.opensExternally('https://example.com/guide'), true);
  for (const url of ['http://example.com', 'file:///C:/Windows/notepad.exe', 'flight://game/', 'ms-settings:privacy',
    'https://user:pass@example.com', 'javascript:alert(1)', 'not a url']) assert.equal(policy.opensExternally(url), false, url);
});

test('Steam starts the Steam build: it sets SteamAppId or SteamGameId', () => {
  assert.equal(policy.isSteamLaunch({ SteamAppId: '480' }), true);
  assert.equal(policy.isSteamLaunch({ SteamGameId: '480' }), true);
  assert.equal(policy.isSteamLaunch({}), false);
});

test('the controller manager opens only when asked, and never in a packaged app', () => {
  assert.equal(policy.toolOrigin({ packaged: false, args: ['electron', '.', '--controllers'] }), 'http://localhost:5181');
  assert.equal(policy.toolOrigin({ packaged: false, args: ['electron', '.'] }), undefined);
  assert.equal(policy.toolOrigin({ packaged: true, args: ['cadet-flight.exe', '--controllers'] }), undefined);
});

test('the saved window state: full screen only when it says so', () => {
  assert.deepEqual(policy.readWindowState('{"fullScreen":true}'), { fullScreen: true });
  assert.deepEqual(policy.readWindowState('{"fullScreen":"yes"}'), { fullScreen: false });
  assert.deepEqual(policy.readWindowState(''), { fullScreen: false });
});

test('F11 alone toggles full screen; held down or with a modifier it does not', () => {
  assert.equal(policy.isFullScreenKey({ type: 'keyDown', key: 'F11' }), true);
  assert.equal(policy.isFullScreenKey({ type: 'keyUp', key: 'F11' }), false);
  assert.equal(policy.isFullScreenKey({ type: 'keyDown', key: 'F11', isAutoRepeat: true }), false);
  assert.equal(policy.isFullScreenKey({ type: 'keyDown', key: 'F11', control: true }), false);
  assert.equal(policy.isFullScreenKey({ type: 'keyDown', key: 'F10' }), false);
});

test('the update feed is a plain https folder, or none', () => {
  assert.equal(policy.updateFeed({}), undefined);
  assert.equal(policy.updateFeed({ FLIGHT_UPDATE_URL: ' ' }), undefined);
  assert.equal(policy.updateFeed({ FLIGHT_UPDATE_URL: 'https://cdn.example.com/desktop/windows' }), 'https://cdn.example.com/desktop/windows/');
  assert.equal(policy.updateFeed({ FLIGHT_UPDATE_URL: 'https://cdn.example.com/desktop/windows/' }), 'https://cdn.example.com/desktop/windows/');
  for (const bad of ['http://cdn.example.com/w/', 'https://cdn.example.com/w/?k=1', 'https://u:p@cdn.example.com/w/', 'not an address'])
    assert.throws(() => policy.updateFeed({ FLIGHT_UPDATE_URL: bad }), /FLIGHT_UPDATE_URL/);
});

test('only the installed direct download checks for updates, never a Steam launch', () => {
  assert.equal(policy.checksForUpdates({ packaged: true, steam: false, feed: true }), true);
  assert.equal(policy.checksForUpdates({ packaged: true, steam: true, feed: true }), false);
  assert.equal(policy.checksForUpdates({ packaged: true, steam: false, feed: false }), false);
  assert.equal(policy.checksForUpdates({ packaged: false, steam: false, feed: true }), false);
});

test('a test\'s window goes to the screen named for it, or to one that is not the main one', () => {
  const o34 = { id: 1, label: 'Sceptre O34' }, z27 = { id: 2, label: 'Sceptre Z27' };
  assert.equal(policy.testScreen([z27, o34], 1, 'o34\n'), o34);
  assert.equal(policy.testScreen([z27, o34], 1, ''), z27);
  assert.equal(policy.testScreen([z27, o34], 1, 'gone'), z27);
  assert.equal(policy.testScreen([o34], 1, ''), undefined);
});
