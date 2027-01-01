// Every route of the API, by anyone, a player and the owner, with what no client of ours sends: wrong types, cut and huge bodies, missing and
// odd headers, the same thing many times at once. Each is answered, never with a 500; no answer holds another player's data,
// and nothing that is kept holds an IP address or a user agent.
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { mock, test } from 'node:test';
import { serve } from '@hono/node-server';
import { SEED_DB } from '@f-light/core/controllers/seed';
import { defaultProfile } from '@f-light/core/profile';
import { createApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';
import { filePlaceStore, memoryPlaceFiles } from '../src/stores/places.ts';
import { mailbox, register } from './register.ts';
import { testStores } from './stores.ts';

const ORIGIN = 'https://fly.example', BASE = 'https://api.fly.example', ADMIN = 'the-admin-token';
/** Sent with each request; neither may be found in what is kept. */
const IP = '203.0.113.77', AGENT = 'Mozilla/5.0 (Marked; for this test)';
const FROM = { 'cf-connecting-ip': IP, 'x-forwarded-for': `${IP}, 10.0.0.1`, 'x-real-ip': IP, 'true-client-ip': IP, forwarded: `for=${IP}`, 'user-agent': AGENT };

const { sent, sendEmail } = mailbox();
const secret = 'test-auth-secret-with-at-least-32-characters-0123456789';
async function server() {
  const places = filePlaceStore(memoryPlaceFiles({ version: 'one', airports: [{ codes: ['KBOS', 'BOS'], airport: { code: 'KBOS', slug: 'kbos', name: 'Boston Logan', city: 'Boston', lat: 1, lon: 2, elevation_m: 3, runways: [] } }] }));
  const stores = { ...testStores(), places }, auth = { secret, baseURL: BASE, emailPassword: true, sendEmail };
  const app = createApp({ stores, allowedOrigins: [ORIGIN], appOrigins: ['https://localhost'], ownerAccess: { adminToken: ADMIN }, auth });
  const signUp = async (name: string, email: string) => {
    const res = await register(app, sent, { name, email, password: 'correct-horse-battery-staple', headers: FROM });
    return { cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; '), id: ((await res.json()) as { user: { id: string } }).user.id, email };
  };
  const ask = async (method: string, path: string, { headers = {}, body }: { headers?: Record<string, string>; body?: BodyInit } = {}) => {
    const res = await app.request(BASE + path, { method, headers: { ...FROM, ...headers }, ...(method !== 'GET' && method !== 'HEAD' && { body }) });
    return { status: res.status, text: await res.text() };
  };
  // Better Auth's own, which the app hands on whole.
  const ready = createAuth(stores.auth, auth).api as unknown as Record<string, { path?: string; options?: { method?: string | string[] } }>;
  const routes = new Map<string, [method: string, path: string]>();
  for (const { method, path } of app.routes) if (method !== 'ALL' && !path.endsWith('*')) routes.set(`${method} ${path}`, [method, path]);
  for (const { path, options } of Object.values(ready)) if (path) for (const method of [options?.method ?? 'GET'].flat()) routes.set(`${method} /v1/auth${path}`, [method, `/v1/auth${path}`]);
  return { app, stores, ask, signUp, routes: [...routes.values()] };
}

const LONG = 'x'.repeat(5000), WRONG: unknown[] = [null, 5, -1e308, '', LONG, '\u0000', '\ud800', "' OR 1=1 --", '%', [], {}, [[null]], { $ne: 1 }, true];
/** Every name that any route reads. */
const NAMES = ['profile', 'expectedUpdatedAt', 'displayName', 'handle', 'newPassword', 'currentPassword', 'password', 'action', 'userId', 'account', 'accountId', 'status', 'note', 'id', 'kind', 'name', 'email', 'newEmail', 'otp', 'type', 'token', 'provider', 'providerId', 'callbackURL', 'redirectTo', 'code', 'state', 'idToken', 'rememberMe', 'events', 'installId', 'appVersion', 'v', 'report'];
const BODIES: (string | Uint8Array<ArrayBuffer>)[] = [
  '', 'null', '5', '"x"', '[]', '{}', '{"a":', '\u0000', '['.repeat(20_000), '{"a":'.repeat(20_000), new Uint8Array([0xff, 0xfe, 0, 0xc3]),
  ...WRONG.map((wrong) => JSON.stringify(Object.fromEntries(NAMES.map((name) => [name, wrong])))),
  JSON.stringify({ email: 'nobody@example.com', otp: '123456', type: 'sign-in', password: LONG, callbackURL: 'https://evil.example', profile: { ...defaultProfile(), version: 2, controllers: { __proto__x: 5 } } }),
  '{"__proto__":{"admin":true},"constructor":{"prototype":5},"email":"a@example.com"}',
];
const TYPES: (string | undefined)[] = ['application/json', 'text/plain', undefined, 'multipart/form-data', 'multipart/form-data; boundary=x', 'application/x-www-form-urlencoded', 'image/png', '\u00ff/;;'];
const PARAMS = ['x', 'model', LONG, '%00', '%E0%A4%A', '..%2f..%2fetc', "'%20OR%201=1", '%F0%9F%9B%A9', '__proto__'];
const QUERIES = ['', '?', '?q=%', `?q=${LONG}`, '?q=%E0%A4%A&q=b', '?id=x&model=x&owner=x&handle=x&status=x', `?id=${LONG}&handle=${LONG}&owner=${LONG}&token=${LONG}`, '?handle=%00&token=%00&state=%00&code=%00&error=%00', '?callbackURL=https://evil.example&token=x&provider=google&q=__proto__'];
const filled = (path: string, n: number) => path.replace(/:\w+(\{[^}]*\})?/g, () => PARAMS[n++ % PARAMS.length]);

/** Everything in every table, as text. */
function kept({ stores }: Pick<Awaited<ReturnType<typeof server>>, 'stores'>): string {
  const { raw } = stores.db, tables = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
  return tables.map(({ name }) => `${name}: ${JSON.stringify(raw.prepare(`SELECT * FROM "${name}"`).all())}`).join('\n');
}

test('no route breaks, tells of another player or keeps an address, whatever it is sent', async () => {
  mock.method(console, 'error', () => {}); // what it refuses, it logs
  const all = await server(), { ask, signUp, routes, stores } = all;
  const ann = await signUp('Ann', 'ann.private@example.com'), bob = await signUp('Bob', 'bob.private@example.com');
  for (const { cookie } of [ann, bob]) assert.equal((await ask('PUT', '/v1/profile', { headers: { cookie, origin: ORIGIN }, body: JSON.stringify({ profile: defaultProfile() }) })).status, 200);
  assert.equal((await ask('PATCH', '/v1/account/identity', { headers: { cookie: bob.cookie, origin: ORIGIN }, body: JSON.stringify({ handle: 'bob_secret' }) })).status, 200);
  const broken = new Map<string, string>(), leaks = new Set<string>();
  let asked = 0, n = 0;
  async function tryIt(route: [string, string], path: string, who: string, headers: Record<string, string>, body?: BodyInit) {
    const { status, text } = await ask(route[0], path, { headers, body });
    asked++;
    const key = `${route.join(' ')} by ${who}`;
    if (status >= 500 && !/not_configured|no_places|no_storage/.test(text)) broken.set(key, `${status} ${text.slice(0, 80)} to ${typeof body === 'string' ? body.slice(0, 60) : body?.constructor.name} as ${headers['content-type']} at ${path.slice(0, 80)}`);
    if (who !== 'the owner' && [bob.email, bob.id, 'bob_secret'].some((secretOf) => text.includes(secretOf))) leaks.add(key);
    if (text.includes(IP) || text.includes(AGENT)) leaks.add(`${key}: where it came from`);
  }
  const PEOPLE: [string, Record<string, string>][] = [['anyone', {}], ['Ann', { cookie: ann.cookie }], ['the owner', { authorization: `Bearer ${ADMIN}` }]];
  // Not Ann's own goodbye: the tries after it would be nobody's.
  const ends = /sign-out|revoke|delete-user|\/deletion/;
  for (const route of routes) for (const [who, mine] of PEOPLE) {
    if (who === 'Ann' && ends.test(route[1])) continue;
    if (route[1].includes(':')) for (const i of PARAMS.keys()) await tryIt(route, filled(route[1], i), who, { ...mine, origin: ORIGIN });
    for (const query of QUERIES) await tryIt(route, filled(route[1], n++) + query, who, { ...mine, origin: ORIGIN });
    if (route[0] === 'GET') continue;
    for (const body of BODIES) await tryIt(route, filled(route[1], n++), who, { ...mine, ...(n % 3 && { origin: ORIGIN }), ...(TYPES[n % 5 ? 0 : n % TYPES.length] && { 'content-type': TYPES[n % 5 ? 0 : n % TYPES.length]! }) }, body);
    for (const type of TYPES) await tryIt(route, filled(route[1], n++), who, { ...mine, origin: ORIGIN, ...(type && { 'content-type': type }) }, '{"a":1}');
  }
  const ODD: [name: string, value: string][] = [
    ['origin', 'null'], ['origin', 'https://evil.example'], ['cookie', 'a'], ['cookie', `better-auth.session_token=${LONG}`], ['cookie', '__Secure-better-auth.session_token=%E0%A4%A.x'],
    ['authorization', 'Bearer'], ['authorization', `Bearer ${LONG}`], ['authorization', 'Basic \u00ff'], ['accept-language', LONG], ['content-length', '5'], ['content-encoding', 'gzip'],
  ];
  for (const [name, value] of ODD) for (const route of routes) await tryIt(route, filled(route[1], 0), `one with ${name}`, { [name]: value }, '{}');
  assert.deepEqual([...broken].map(([key, how]) => `${key}: ${how}`), []);
  assert.deepEqual([...leaks], []);
  assert.ok(asked > 8000, `${asked} asked`);
  const text = kept(all);
  assert.ok(!text.includes(IP) && !text.includes('Marked; for this test'), 'what is kept says where it came from');
  assert.equal(stores.count('user'), 2);
});

const report = { v: 1, id: '0101-K7FQ2', kind: 'bug', at: 5, description: 'The wing is gone', appVersion: '0.2.0', stage: 'dev', runtime: 'web', browser: 'Firefox 146 Windows', info: { map: 'kbos' } };
const batch = { v: 1, installId: '3f2c1a9e-8b7d-4c6e-9f10-112233445566', appVersion: '0.2.0', events: [
  { type: 'controller_seen', at: 1, key: '1209:4f54', id: '1209-4f54-Radiomaster', vendorId: '1209', productId: '4f54', detectedType: 'radio' }, { type: 'error', at: 2, level: 'error', code: 'x', message: 'y' },
] };
const crash = [{ type: 'crash', age: 5, url: 'https://fly.example/', user_agent: AGENT, body: { reason: 'oom', stack: 'a' } }];
const formOf = (json: unknown, file?: Blob) => { const form = new FormData(); form.set('report', JSON.stringify(json)); if (file) form.set('log', file); return form; };
/** A whole thing with each value in it, at every depth, in turn swapped for each of the wrong ones, left out, or there with a name nobody knows. */
function* mutants(whole: unknown): Generator<unknown> {
  const paths: string[][] = [];
  const find = (node: unknown, path: string[]) => { if (path.length) paths.push(path); if (node && typeof node === 'object') for (const key of Object.keys(node)) find((node as Record<string, unknown>)[key], [...path, key]); };
  find(whole, []);
  for (const path of paths) for (const wrong of [...WRONG, undefined]) {
    const copy = structuredClone(whole), last = path.at(-1)!, at = path.slice(0, -1).reduce((o, key) => o[key] as Record<string, unknown>, copy as Record<string, unknown>);
    if (wrong === undefined) { delete at[last]; at[`${last}2`] = 1; } else at[last] = wrong;
    yield copy;
  }
}

test('a whole request with any one thing in it wrong is taken or refused, and what was taken can be read again', async () => {
  const errors = mock.method(console, 'error', () => {});
  const all = await server(), { ask, signUp } = all, { cookie } = await signUp('Ann', 'ann.private@example.com');
  const json = { 'content-type': 'application/json', origin: ORIGIN }, owner = { ...json, authorization: `Bearer ${ADMIN}` }, mine = { ...json, cookie };
  const statuses = new Map<string, Set<number>>();
  const see = (what: string, { status, text }: { status: number; text: string }, sentIt: unknown) => {
    assert.ok(status < 500, `${what}: ${status} ${text.slice(0, 100)} to ${JSON.stringify(sentIt).slice(0, 300)}`);
    if (!statuses.has(what)) statuses.set(what, new Set());
    statuses.get(what)!.add(status);
  };
  assert.equal((await ask('POST', '/v1/controllers/seed', { headers: owner })).status, 200);
  // Changes as few things at once as the store lets through: one install may send only so much.
  let n = 0;
  for (const one of mutants(batch)) see('events', await ask('POST', '/v1/events', { headers: json, body: JSON.stringify({ ...(one as object), ...((one as typeof batch).installId === batch.installId && { installId: `3f2c1a9e-8b7d-4c6e-9f10-${String(n++).padStart(12, '0')}` }) }) }), one);
  for (const one of mutants(crash)) see('reports', await ask('POST', '/v1/reports', { headers: json, body: JSON.stringify(one) }), one);
  for (const one of mutants(report)) see('bugs', await ask('POST', '/v1/bugs', { body: formOf(one) }), one);
  for (const one of mutants({ profile: { ...defaultProfile(), setups: { cadet: { cameraTilt: 5 } }, controllers: { a: { type: 'radio', mapping: {} } } }, expectedUpdatedAt: 0 })) {
    see('profile', await ask('PUT', '/v1/profile', { headers: mine, body: JSON.stringify(one) }), one);
  }
  for (const one of mutants({ displayName: 'Ann', handle: 'ann_flies' })) see('identity', await ask('PATCH', '/v1/account/identity', { headers: mine, body: JSON.stringify(one) }), one);
  for (const [kind, list] of [['model', SEED_DB.models], ['input', SEED_DB.inputs], ['layout', SEED_DB.layouts], ['mapping', SEED_DB.mappings]] as const) {
    for (const one of mutants(list[0])) see(kind, await ask('PUT', `/v1/controllers/records/${kind}`, { headers: owner, body: JSON.stringify(one) }), one);
  }
  for (const [what, seen] of statuses) if (what !== 'reports') assert.ok(seen.size > 1, `${what}: all answered ${[...seen].join()}`); // some taken, some refused; a browser's own are never told
  for (const path of ['', '/shipped', '/seen', '/checks', '/reports/errors', '/reports/controllers', '/reports/performance', '/reports/skipped', '/reports/flights']) assert.equal((await ask('GET', `/v1/controllers${path}`, { headers: owner })).status, 200, path);
  for (const path of ['/v1/bugs', '/v1/bugs/0101-K7FQ2']) assert.equal((await ask('GET', path, { headers: owner })).status, 200);
  for (const path of ['/v1/profile', '/v1/account/export']) assert.equal((await ask('GET', path, { headers: mine })).status, 200);
  const text = kept(all);
  assert.ok(!text.includes(IP) && !text.includes('Marked; for this test'), 'what is kept says where it came from');
  assert.equal(errors.mock.callCount(), 0);
});

test('a picture of a controller is only ever a picture', async () => {
  mock.method(console, 'error', () => {});
  const { ask } = await server(), owner = { authorization: `Bearer ${ADMIN}`, origin: ORIGIN };
  assert.equal((await ask('POST', '/v1/controllers/seed', { headers: owner })).status, 200);
  const path = `/v1/controllers/images/${SEED_DB.models[0].id}`;
  for (const [type, body, status] of [
    ['image/webp', new Uint8Array([1, 2, 255]), 200], ['image/webp', '', 400], ['image/webp', new Uint8Array(20_000_000), 413], ['image/svg+xml', '<svg onload="x"/>', 415], ['text/html', '<script>', 415], ['', 'x', 415],
  ] as const) {
    assert.equal((await ask('PUT', path, { headers: { ...owner, 'content-type': type }, body })).status, status, `${type} ${body.length}`);
    assert.equal((await ask('GET', path)).status, 200, 'the first is still there');
  }
});

test('a player who names another in every request reads and changes nothing of theirs', async () => {
  mock.method(console, 'error', () => {});
  const all = await server(), { ask, signUp, routes, stores } = all, { raw } = stores.db;
  const ann = await signUp('Ann', 'ann.private@example.com'), bob = await signUp('Robert Secretname', 'bob.private@example.com');
  const own = { cookie: bob.cookie, origin: ORIGIN };
  assert.equal((await ask('PUT', '/v1/profile', { headers: own, body: JSON.stringify({ profile: { ...defaultProfile(), callsign: 'Hidden1' } }) })).status, 200);
  assert.equal((await ask('PATCH', '/v1/account/identity', { headers: own, body: JSON.stringify({ handle: 'bob_secret' }) })).status, 200);
  const rows = (table: string, id: string, key = 'userId') => JSON.stringify(raw.prepare(`SELECT * FROM "${table}" WHERE "${key}" = ?`).all(id));
  const his = () => [rows('user', bob.id, 'id'), rows('account', bob.id), rows('session', bob.id), rows('user_profiles', bob.id, 'user_id')];
  const before = his();
  const session = (raw.prepare('SELECT token, id FROM session WHERE userId = ?').get(bob.id) as { token: string; id: string });
  const secrets = ['Secretname', 'Hidden1', session.token, session.id];
  const named = { userId: bob.id, id: bob.id, accountId: bob.id, account: bob.id, email: bob.email, handle: 'bob_secret', profile: defaultProfile(), expectedUpdatedAt: 0, token: 'x', otp: '123456', code: '123456', password: 'correct-horse-battery-staple2', newPassword: 'correct-horse-battery-staple2', newEmail: bob.email, currentPassword: 'wrong-wrong-wrong-wrong', action: 'delete', displayName: 'Ann', type: 'sign-in', provider: 'google', providerId: 'credential', callbackURL: ORIGIN };
  const query = `?${new URLSearchParams({ userId: bob.id, id: bob.id, accountId: bob.id, email: bob.email, handle: 'bob_secret', token: 'x' }).toString()}`;
  for (const [method, path] of routes) {
    if (/sign-out|revoke|delete-user|\/deletion/.test(path)) continue; // would end Ann's own session
    const at = path.replace(/:\w+(\{[^}]*\})?/g, bob.id);
    for (const type of ['sign-in', 'email-verification', 'change-email', 'forget-password']) {
      const { text } = await ask(method, at + query, { headers: { cookie: ann.cookie, origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ ...named, type }) });
      for (const secretOf of secrets) assert.ok(!text.includes(secretOf), `${method} ${path} tells of him: ${text.slice(0, 200)}`);
    }
  }
  assert.deepEqual(his(), before);
});

test('the same request many times at once is done once, and breaks nothing', async () => {
  mock.method(console, 'error', () => {});
  const { ask, signUp, stores } = await server(), ann = await signUp('Ann', 'ann.private@example.com'), bob = await signUp('Bob', 'bob.private@example.com');
  const json = (cookie = '') => ({ 'content-type': 'application/json', origin: ORIGIN, cookie });
  const many = async (n: number, one: (i: number) => ReturnType<typeof ask>) => (await Promise.all(Array.from({ length: n }, (_, i) => one(i)))).map(({ status }) => status).sort((a, b) => a - b);
  const counted = (list: number[]) => Object.fromEntries([...new Set(list)].map((status) => [status, list.filter((s) => s === status).length]));
  const bugs = await many(20, () => ask('POST', '/v1/bugs', { body: formOf(report, new Blob(['the log'], { type: 'text/plain' })) }));
  assert.ok(bugs.every((status) => status === 200 || status === 201), bugs.join());
  assert.equal(stores.count('bug_reports'), 1);
  assert.deepEqual(counted(await many(20, () => ask('PUT', '/v1/profile', { headers: json(ann.cookie), body: JSON.stringify({ profile: defaultProfile(), expectedUpdatedAt: 0 }) }))), { 200: 1, 409: 19 });
  assert.deepEqual(counted(await many(20, (i) => ask('PATCH', '/v1/account/identity', { headers: json(i % 2 ? ann.cookie : bob.cookie), body: JSON.stringify({ handle: 'the_only_one' }) }))), { 200: 10, 409: 10 });
  assert.ok((await many(20, () => ask('POST', '/v1/auth/email-otp/send-verification-otp', { headers: json(), body: JSON.stringify({ email: 'new.one@example.com', type: 'sign-in' }) }))).every((status) => status < 500));
  const code = sent.filter((mail) => mail.to === 'new.one@example.com').at(-1)!.otp;
  const signIns = await many(10, () => ask('POST', '/v1/auth/sign-in/email-otp', { headers: json(), body: JSON.stringify({ email: 'new.one@example.com', otp: code }) }));
  assert.deepEqual(counted(signIns), { 200: 1, 400: 9 }); // a code is good once
  assert.equal(stores.count('user'), 3);
});

test('over a real connection: no headers at all, a body that never ends, one shorter than it says, and no HTTP', async () => {
  const errors = mock.method(console, 'error', () => {});
  const { app } = await server();
  const listening = await new Promise<{ port: number; close: () => void }>((ready) => { const s = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, ({ port }) => { ready({ port, close: () => { s.close(); } }); }); });
  /** What the server says to these bytes, until it closes or is quiet. */
  const say = (...parts: string[]) => new Promise<string>((done) => {
    let heard = '';
    const socket = connect(listening.port, '127.0.0.1', () => { for (const part of parts) socket.write(part); });
    socket.setTimeout(400, () => { socket.destroy(); });
    socket.on('data', (d) => { heard += String(d); });
    socket.on('error', () => {});
    socket.on('close', () => { done(heard); });
  });
  const line = async (...parts: string[]) => (await say(...parts)).split('\r\n')[0];
  try {
    assert.match(await line('GET /v1/health HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n'), / 200 /);
    await Promise.all([
      ['GET /v1/health HTTP/1.0\r\n\r\n'], ['POST /v1/events HTTP/1.1\r\nHost: a\r\n\r\n'], ['POST /v1/events HTTP/1.1\r\nHost: a\r\nContent-Length: 5\r\n\r\n', '{}'],
      ['GET /v1/health HTTP/1.1\r\nHost: \x01\r\n\r\n'], ['GET http://[ HTTP/1.1\r\nHost: a\r\n\r\n'], ['GET //// HTTP/1.1\r\nHost: a\r\n\r\n'], ['hello\r\n\r\n'],
      [`GET /v1/health HTTP/1.1\r\nHost: a\r\nX: ${'x'.repeat(50_000)}\r\n\r\n`],
      ['POST /v1/events HTTP/1.1\r\nHost: a\r\nTransfer-Encoding: chunked\r\n\r\n', ...Array.from({ length: 40 }, () => `4000\r\n${'x'.repeat(0x4000)}\r\n`)],
      ['POST /v1/bugs HTTP/1.1\r\nHost: a\r\nContent-Type: multipart/form-data; boundary=x\r\nContent-Length: 999999999\r\n\r\n', '--x\r\n'],
    ].map(async (parts) => { assert.doesNotMatch(await line(...parts), / 5\d\d /, parts[0].slice(0, 60)); }));
    assert.match(await line('GET /v1/health HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n'), / 200 /, 'still there');
  } finally {
    listening.close();
  }
  assert.equal(errors.mock.callCount(), 0, String(errors.mock.calls[0]?.arguments[0]));
});
