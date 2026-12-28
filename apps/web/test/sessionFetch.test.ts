import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionFetch, type TokenStore } from '../src/platform/sessionFetch.ts';

const API = 'https://api.example/v1';
const asked: { url: string; init: RequestInit; token: string | null }[] = [];
let answer: (url: string) => Response | Promise<Response> = () => Response.json({});
globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
  asked.push({ url, init, token: new Headers(init.headers).get('authorization') });
  return answer(url);
}) as typeof fetch;
const last = () => asked.at(-1)!;

/** What a phone keeps, from one start of the app to the next. */
function phone(kept: string | null = null) {
  const it: TokenStore & { kept: string | null; broken: boolean } = {
    kept, broken: false,
    async load() { if (it.broken) throw new Error('Not read'); return it.kept; },
    async save(token: string) { if (it.broken) throw new Error('Not saved'); it.kept = token; },
    async clear() { it.kept = null; },
  };
  return it;
}
const signedIn = (token: string) => () => Response.json({ user: {} }, { headers: { 'set-auth-token': token } });

test('the website sends its cookie, and never keeps or sends a token', async () => {
  const ask = sessionFetch();
  answer = signedIn('T1');
  await ask(`${API}/auth/sign-in/email-otp`, { method: 'POST' });
  await ask(`${API}/profile`);
  assert.equal(last().init.credentials, 'include');
  assert.equal(last().token, null);
});

test('the app keeps the token it is given, and sends it after a restart, with no cookies', async () => {
  const store = phone();
  answer = signedIn('T1.sig%3D');
  const ask = sessionFetch(store);
  await ask(`${API}/auth/sign-in/email-otp`, { method: 'POST' });
  assert.equal(last().token, null);
  assert.equal(store.kept, 'T1.sig%3D');

  answer = () => Response.json({ user: {} });
  const restarted = sessionFetch(store);
  await restarted(`${API}/profile`, { method: 'PUT', headers: { 'content-type': 'application/json' } });
  assert.equal(last().token, 'Bearer T1.sig%3D');
  assert.equal(last().init.credentials, 'omit');
  assert.equal(new Headers(last().init.headers).get('content-type'), 'application/json');
});

test('sign-out removes the token once the server has ended the session, not before', async () => {
  const store = phone('T1');
  const ask = sessionFetch(store);
  answer = () => { throw new TypeError('offline'); };
  await assert.rejects(ask(`${API}/auth/sign-out`, { method: 'POST' }));
  answer = () => new Response(null, { status: 500 });
  await ask(`${API}/auth/sign-out`, { method: 'POST' });
  assert.equal(store.kept, 'T1');
  answer = () => Response.json({ success: true });
  await ask(`${API}/auth/sign-out`, { method: 'POST' });
  assert.equal(store.kept, null);
  await ask(`${API}/profile`);
  assert.equal(last().token, null);
});

test('a refused token goes; being offline, a wrong password or a server in trouble keep it', async () => {
  const store = phone('T1');
  const ask = sessionFetch(store);
  answer = () => { throw new TypeError('offline'); };
  await assert.rejects(ask(`${API}/auth/get-session`));
  answer = () => new Response('null', { status: 503 });
  await ask(`${API}/auth/get-session`);
  answer = () => new Response('{}', { status: 401 });
  await ask(`${API}/auth/change-password`, { method: 'POST' });
  assert.equal(store.kept, 'T1');

  answer = () => new Response('null');
  assert.equal(await (await ask(`${API}/auth/get-session`)).json(), null, 'the caller still reads the answer');
  assert.equal(store.kept, null);
});

test('a late answer to an old token does not undo a newer sign-in or sign-out', async () => {
  const store = phone('OLD');
  const ask = sessionFetch(store);
  let late!: (res: Response) => void;
  answer = (url) => url.endsWith('get-session') ? new Promise((done) => { late = done; }) : signedIn('NEW')();
  const check = ask(`${API}/auth/get-session`);
  await ask(`${API}/auth/sign-in/email`, { method: 'POST' });
  late(new Response('null'));
  await check;
  assert.equal(store.kept, 'NEW');

  answer = (url) => url.endsWith('get-session') ? new Promise((done) => { late = done; }) : Response.json({ success: true });
  const again = ask(`${API}/auth/get-session`);
  await ask(`${API}/auth/sign-out`, { method: 'POST' });
  late(signedIn('NEW2')());
  await again;
  assert.equal(store.kept, null);
});

test('a phone that cannot keep it: signed in until the app closes, and the failure is told without the token', async () => {
  const store = phone();
  store.broken = true;
  const failures: unknown[] = [];
  const ask = sessionFetch(store, (err) => failures.push(err));
  answer = signedIn('SECRET');
  await ask(`${API}/auth/sign-in/email`, { method: 'POST' });
  await ask(`${API}/profile`);
  assert.equal(last().token, 'Bearer SECRET');
  assert.equal(failures.length, 2);
  assert.doesNotMatch(failures.map(String).join(), /SECRET/);
});

test("the desktop app's API is at an address of the page's own", async () => {
  const store = phone('T1');
  const ask = sessionFetch(store);
  answer = () => Response.json({ success: true });
  await ask('/api/v1/auth/sign-out', { method: 'POST' });
  assert.equal(last().token, 'Bearer T1');
  assert.equal(store.kept, null);
});
