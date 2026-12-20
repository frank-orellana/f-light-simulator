import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1AuthStore } from '../src/d1/authStore.ts';
import { memoryAuthStore } from '../src/stores/auth.ts';
import { sqliteD1 } from './sqliteD1.ts';

const adapterCases = [
  ['memory', () => ({ store: memoryAuthStore(), db: undefined as ReturnType<typeof sqliteD1> | undefined })],
  ['D1', () => {
    const db = sqliteD1();
    return { store: d1AuthStore(db), db };
  }],
] as const;

for (const [name, make] of adapterCases) {
  test(`${name} auth store: CRUD, date/boolean roundtrips, joins, and consumeOne`, async () => {
    const { store } = make();
    const adapter = store.adapter({});
    const createdAt = new Date('2026-12-15T12:00:00.000Z');
    const expiresAt = new Date('2026-12-22T12:00:00.000Z');

    const user = await adapter.create<{
      id: string; name: string; email: string; emailVerified: boolean; image: string | null;
      createdAt: Date; updatedAt: Date;
    }>({
      model: 'user',
      data: {
        name: 'Pilot One',
        email: 'pilot@example.com',
        emailVerified: true,
        image: null,
        createdAt,
        updatedAt: createdAt,
      },
    });
    assert.ok(user.id);
    assert.equal(user.emailVerified, true);
    assert.ok(user.createdAt instanceof Date);
    assert.equal(user.createdAt.toISOString(), createdAt.toISOString());

    const foundByInsensitive = await adapter.findOne<typeof user>({
      model: 'user',
      where: [{ field: 'email', value: 'PILOT@EXAMPLE.COM', mode: 'insensitive' }],
    });
    assert.equal(foundByInsensitive?.id, user.id);

    const session = await adapter.create<{
      id: string; userId: string; token: string; expiresAt: Date;
      createdAt: Date; updatedAt: Date; ipAddress?: string | null; userAgent?: string | null;
    }>({
      model: 'session',
      data: {
        userId: user.id,
        token: 'tok-abc',
        expiresAt,
        createdAt,
        updatedAt: createdAt,
        ipAddress: '203.0.113.10',
        userAgent: 'Mozilla/5.0 Secret',
      },
    });
    assert.equal(session.token, 'tok-abc');

    const joined = await adapter.findOne<{ token: string; user: { email: string } }>({
      model: 'session',
      where: [{ field: 'token', value: 'tok-abc' }],
      join: { user: true },
    });
    assert.equal(joined?.user?.email, 'pilot@example.com');

    const updated = await adapter.update<typeof user>({
      model: 'user',
      where: [{ field: 'id', value: user.id }],
      update: { name: 'Captain One', emailVerified: false },
    });
    assert.equal(updated?.name, 'Captain One');
    assert.equal(updated?.emailVerified, false);

    // Verification + atomic consumeOne
    const verif = await adapter.create<{
      id: string; identifier: string; value: string; expiresAt: Date; createdAt: Date; updatedAt: Date;
    }>({
      model: 'verification',
      data: {
        identifier: 'otp:pilot@example.com',
        value: '123456',
        expiresAt,
        createdAt,
        updatedAt: createdAt,
      },
    });
    assert.equal(await adapter.count({ model: 'verification' }), 1);
    const consumed = await adapter.consumeOne<typeof verif>({
      model: 'verification',
      where: [{ field: 'identifier', value: 'otp:pilot@example.com' }],
    });
    assert.equal(consumed?.value, '123456');
    assert.equal(await adapter.consumeOne({
      model: 'verification',
      where: [{ field: 'identifier', value: 'otp:pilot@example.com' }],
    }), null);
    assert.equal(await adapter.count({ model: 'verification' }), 0);

    // Query operators: contains, starts_with, ends_with, in, sortBy, offset/limit
    await adapter.create({
      model: 'user',
      data: {
        name: 'Wingman',
        email: 'wingman@example.org',
        emailVerified: false,
        image: null,
        createdAt: new Date('2026-12-16T00:00:00.000Z'),
        updatedAt: new Date('2026-12-16T00:00:00.000Z'),
      },
    });
    const orgUsers = await adapter.findMany<typeof user>({
      model: 'user',
      where: [{ field: 'email', operator: 'ends_with', value: '.org' }],
    });
    assert.deepEqual(orgUsers.map((u) => u.name), ['Wingman']);

    const sorted = await adapter.findMany<typeof user>({
      model: 'user',
      sortBy: { field: 'name', direction: 'desc' },
      limit: 1,
      offset: 0,
    });
    assert.deepEqual(sorted.map((u) => u.name), ['Wingman']);

    const deletedCount = await adapter.deleteMany({
      model: 'session',
      where: [{ field: 'userId', value: user.id }],
    });
    assert.equal(deletedCount, 1);
  });
}

test('D1 auth store: strips IP and userAgent on session writes and cascades user deletion', async () => {
  const db = sqliteD1();
  const adapter = d1AuthStore(db).adapter({});
  const now = new Date('2026-12-15T12:00:00.000Z');
  const expiresAt = new Date('2026-12-22T12:00:00.000Z');

  const user = await adapter.create<{ id: string }>({
    model: 'user',
    data: { name: 'A', email: 'a@example.com', emailVerified: false, image: null, createdAt: now, updatedAt: now },
  });
  const session = await adapter.create<{ id: string }>({
    model: 'session',
    data: {
      userId: user.id,
      token: 'secret-tok',
      expiresAt,
      createdAt: now,
      updatedAt: now,
      ipAddress: '198.51.100.42',
      userAgent: 'SecretBrowser/99',
    },
  });
  await adapter.update({
    model: 'session',
    where: [{ field: 'id', value: session.id }],
    update: { ipAddress: '198.51.100.99', userAgent: 'UpdatedUA/2' },
  });

  const rawSession = db.raw.prepare('SELECT ipAddress, userAgent FROM "session" WHERE id = ?').get(session.id) as {
    ipAddress: string | null; userAgent: string | null;
  };
  assert.equal(rawSession.ipAddress, null);
  assert.equal(rawSession.userAgent, null);

  await adapter.create({
    model: 'account',
    data: {
      accountId: 'steam-123',
      providerId: 'steam',
      userId: user.id,
      createdAt: now,
      updatedAt: now,
    },
  });

  await adapter.delete({ model: 'user', where: [{ field: 'id', value: user.id }] });
  assert.equal((db.raw.prepare('SELECT COUNT(*) AS n FROM "session"').get() as { n: number }).n, 0);
  assert.equal((db.raw.prepare('SELECT COUNT(*) AS n FROM "account"').get() as { n: number }).n, 0);
});

for (const [name, make] of adapterCases) {
  test(`${name} auth store: pruneExpired removes expired sessions, verifications, and handle holds`, async () => {
    const { store, db } = make();
    const adapter = store.adapter({});
    const now = Date.parse('2026-12-19T12:00:00.000Z');
    const past = new Date(now - 60_000);
    const future = new Date(now + 60_000);

    const user = await adapter.create<{ id: string }>({
      model: 'user',
      data: { name: 'Pilot', email: 'prune@example.com', emailVerified: false, image: null, createdAt: past, updatedAt: past },
    });
    await adapter.create({
      model: 'session',
      data: { userId: user.id, token: 'expired-tok', expiresAt: past, createdAt: past, updatedAt: past },
    });
    await adapter.create({
      model: 'session',
      data: { userId: user.id, token: 'active-tok', expiresAt: future, createdAt: past, updatedAt: past },
    });
    await adapter.create({
      model: 'verification',
      data: { identifier: 'old', value: '1', expiresAt: past, createdAt: past, updatedAt: past },
    });
    await adapter.create({
      model: 'verification',
      data: { identifier: 'fresh', value: '2', expiresAt: future, createdAt: past, updatedAt: past },
    });

    if (db) {
      db.raw.prepare('INSERT INTO handle_holds (handle, expiresAt) VALUES (?, ?)').run('old_handle', past.toISOString());
      db.raw.prepare('INSERT INTO handle_holds (handle, expiresAt) VALUES (?, ?)').run('live_handle', future.toISOString());
    } else {
      const longAgo = now - 31 * 86_400_000;
      assert.equal(await store.updateIdentity(user.id, { handle: 'old_handle' }, longAgo), 'ok');
      assert.equal(await store.updateIdentity(user.id, { handle: 'temp_handle' }, longAgo + 1000), 'ok');
      const other = await adapter.create<{ id: string }>({
        model: 'user',
        data: { name: 'Other', email: 'prune2@example.com', emailVerified: false, image: null, createdAt: past, updatedAt: past },
      });
      assert.equal(await store.updateIdentity(other.id, { handle: 'live_handle' }, now - 1000), 'ok');
      assert.equal(await store.updateIdentity(other.id, { handle: 'new_handle' }, now - 500), 'ok');
    }

    await store.pruneExpired(now);
    assert.equal(await adapter.count({ model: 'session' }), 1);
    assert.equal((await adapter.findOne<{ token: string }>({ model: 'session', where: [{ field: 'token', value: 'active-tok' }] }))?.token, 'active-tok');
    assert.equal(await adapter.count({ model: 'verification' }), 1);
    assert.equal((await adapter.findOne<{ identifier: string }>({ model: 'verification', where: [{ field: 'identifier', value: 'fresh' }] }))?.identifier, 'fresh');
    assert.equal(await store.handleClaim('old_handle', now), null);
    assert.ok(await store.handleClaim('live_handle', now));

    if (db) {
      const holds = db.raw.prepare('SELECT handle FROM handle_holds ORDER BY handle').all() as { handle: string }[];
      assert.deepEqual(holds.map((h) => h.handle), ['live_handle']);
      const indexes = (db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map((r) => r.name);
      for (const idx of [
        'events_type_id',
        'idx_user_email_lower',
        'idx_session_expiresAt',
        'idx_verification_expiresAt',
        'idx_user_installs_user_linked',
      ]) {
        assert.ok(indexes.includes(idx), `missing index ${idx}`);
      }
    }
  });
}

test('D1 auth store: joins load in one query per joined model, keeping the per-parent limit', async () => {
  const db = sqliteD1();
  let queries = 0;
  const counted = { ...db, prepare: (sql: string) => { queries++; return db.prepare(sql); } };
  const adapter = d1AuthStore(counted).adapter({});
  const now = new Date('2026-12-20T12:00:00.000Z');
  const expiresAt = new Date('2026-12-27T12:00:00.000Z');
  const users: { id: string }[] = [];
  for (const email of ['a@example.com', 'b@example.com', 'c@example.com']) {
    users.push(await adapter.create<{ id: string }>({
      model: 'user',
      data: { name: 'P', email, emailVerified: false, image: null, createdAt: now, updatedAt: now },
    }));
  }
  const sessions: Record<string, string[]> = {};
  for (const [u, count] of [[0, 3], [1, 1]] as const) {
    for (let i = 0; i < count; i++) {
      const token = `tok-${u}-${i}`;
      await adapter.create({
        model: 'session',
        data: { userId: users[u].id, token, expiresAt, createdAt: now, updatedAt: now },
      });
      (sessions[users[u].id] ??= []).push(token);
    }
  }

  queries = 0;
  const listed = await adapter.findMany<{ token: string; userId: string; user: { id: string; email: string } | null }>({
    model: 'session',
    join: { user: true },
  });
  assert.equal(listed.length, 4);
  for (const s of listed) assert.equal(s.user?.id, s.userId);
  assert.equal(queries, 2); // the sessions, then every user they point to

  queries = 0;
  const withSessions = await adapter.findMany<{ id: string; session: { token: string }[] }>({
    model: 'user',
    join: { session: { limit: 2 } },
  });
  assert.equal(queries, 2);
  const tokens = new Map(withSessions.map((u) => [u.id, u.session.map((s) => s.token)]));
  assert.deepEqual(tokens.get(users[0].id), sessions[users[0].id].slice(0, 2)); // first two, in order
  assert.deepEqual(tokens.get(users[1].id), sessions[users[1].id]);
  assert.deepEqual(tokens.get(users[2].id), []);
  for (const u of withSessions) for (const s of u.session) assert.ok(!('__joinRow' in s) && !('__joinRowid' in s));
});
