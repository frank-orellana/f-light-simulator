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

test('the content security policy lets the page connect to its own origin and those origins only', () => {
  const plain = policy.contentSecurityPolicy();
  assert.match(plain, /connect-src 'self' blob: data:;/);
  assert.match(plain, /default-src 'self'/);
  assert.match(plain, /object-src 'none'; base-uri 'none'$/);
  assert.match(policy.contentSecurityPolicy(['https://api.example.com/v1']), /connect-src 'self' blob: data: https:\/\/api\.example\.com;/);
});

test('origins.json: its connect list, or nothing when missing or broken', () => {
  assert.deepEqual(policy.readOrigins('{"connect":["https://api.example.com"]}'), ['https://api.example.com']);
  assert.deepEqual(policy.readOrigins(''), []);
  assert.deepEqual(policy.readOrigins('{"connect":"https://api.example.com"}'), []);
  assert.deepEqual(policy.readOrigins('not json'), []);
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
