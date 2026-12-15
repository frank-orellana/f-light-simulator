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
