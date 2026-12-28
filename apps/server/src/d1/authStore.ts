// Better Auth database adapter for Cloudflare D1 (and node:sqlite in tests), using plain SQL
// through D1Like so no ORM or Workers-specific package is needed.
import {
  createAdapterFactory,
  type CleanedWhere,
  type DBAdapterInstance,
  type JoinConfig,
} from 'better-auth/adapters';
import { CODE_LIMITS, CODE_REQUESTS_KEPT_MS, HANDLE_WINDOW_MS, type AuthStore, type FoundAccount } from '../stores/auth.ts';
import type { D1Like } from './types.ts';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function quote(name: string): string {
  if (!IDENT.test(name)) throw new Error(`Invalid SQL identifier: ${name}`);
  return `"${name}"`;
}

/** Converts JS values to D1/SQLite-bindable primitives. */
function toSqlValue(value: unknown): string | number | null | Uint8Array {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' || typeof value === 'number' || value instanceof Uint8Array) return value;
  return JSON.stringify(value);
}

/** Strips IP addresses and full user agents before any session row reaches the database. */
function sanitizeRow(model: string, data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(data)) {
    if (val === undefined) continue;
    if (model === 'session' && (key === 'ipAddress' || key === 'userAgent')) {
      out[key] = null;
    } else {
      out[key] = val;
    }
  }
  return out;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);

function buildWhere(where?: CleanedWhere[]): { sql: string; params: unknown[] } {
  if (!where || where.length === 0) return { sql: '', params: [] };
  const parts: string[] = [];
  const params: unknown[] = [];

  for (let i = 0; i < where.length; i++) {
    const clause = where[i];
    const col = quote(clause.field);
    const insensitive = clause.mode === 'insensitive'
      && (typeof clause.value === 'string'
        || (Array.isArray(clause.value) && clause.value.every((v) => typeof v === 'string')));
    const prefix = i === 0 ? '' : clause.connector === 'OR' ? ' OR ' : ' AND ';
    let expr: string;

    switch (clause.operator) {
      case 'in':
      case 'not_in': {
        const list = Array.isArray(clause.value) ? clause.value : [];
        if (list.length === 0) {
          expr = clause.operator === 'in' ? '0 = 1' : '1 = 1';
        } else {
          const op = clause.operator === 'in' ? 'IN' : 'NOT IN';
          if (insensitive) {
            expr = `LOWER(${col}) ${op} (${list.map(() => 'LOWER(?)').join(', ')})`;
          } else {
            expr = `${col} ${op} (${list.map(() => '?').join(', ')})`;
          }
          for (const v of list) params.push(toSqlValue(v));
        }
        break;
      }
      case 'contains': {
        const s = String(clause.value ?? '');
        if (insensitive) {
          expr = `LOWER(${col}) LIKE LOWER(?) ESCAPE '\\'`;
          params.push(`%${escapeLike(s)}%`);
        } else {
          expr = `INSTR(${col}, ?) > 0`;
          params.push(s);
        }
        break;
      }
      case 'starts_with': {
        const s = String(clause.value ?? '');
        if (insensitive) {
          expr = `LOWER(${col}) LIKE LOWER(?) ESCAPE '\\'`;
          params.push(`${escapeLike(s)}%`);
        } else if (s.length === 0) {
          expr = `${col} IS NOT NULL`;
        } else {
          expr = `SUBSTR(${col}, 1, LENGTH(?)) = ?`;
          params.push(s, s);
        }
        break;
      }
      case 'ends_with': {
        const s = String(clause.value ?? '');
        if (insensitive) {
          expr = `LOWER(${col}) LIKE LOWER(?) ESCAPE '\\'`;
          params.push(`%${escapeLike(s)}`);
        } else if (s.length === 0) {
          expr = `${col} IS NOT NULL`;
        } else {
          expr = `LENGTH(${col}) >= LENGTH(?) AND SUBSTR(${col}, -LENGTH(?)) = ?`;
          params.push(s, s, s);
        }
        break;
      }
      case 'ne':
        if (clause.value === null) {
          expr = `${col} IS NOT NULL`;
        } else if (insensitive) {
          expr = `LOWER(${col}) != LOWER(?)`;
          params.push(toSqlValue(clause.value));
        } else {
          expr = `${col} != ?`;
          params.push(toSqlValue(clause.value));
        }
        break;
      case 'gt':
        expr = `${col} > ?`;
        params.push(toSqlValue(clause.value));
        break;
      case 'gte':
        expr = `${col} >= ?`;
        params.push(toSqlValue(clause.value));
        break;
      case 'lt':
        expr = `${col} < ?`;
        params.push(toSqlValue(clause.value));
        break;
      case 'lte':
        expr = `${col} <= ?`;
        params.push(toSqlValue(clause.value));
        break;
      default: // eq
        if (clause.value === null) {
          expr = `${col} IS NULL`;
        } else if (insensitive) {
          expr = `LOWER(${col}) = LOWER(?)`;
          params.push(toSqlValue(clause.value));
        } else {
          expr = `${col} = ?`;
          params.push(toSqlValue(clause.value));
        }
        break;
    }

    parts.push(`${prefix}${expr}`);
  }

  return { sql: ` WHERE ${parts.join('')}`, params };
}

function buildSelect(select?: string[], join?: JoinConfig): string {
  if (!select || select.length === 0) return '*';
  const cols = new Set(select);
  if (join) {
    for (const cfg of Object.values(join)) cols.add(cfg.on.from);
  }
  return [...cols].map(quote).join(', ');
}

/** D1 binds at most 100 values a query. */
const MAX_BOUND = 100;

/**
 * The joined rows of every row at once: one query per joined model (per 99 distinct keys), not one
 * per row. ROW_NUMBER keeps each parent to its own limit, in insertion order as a plain LIMIT read them.
 * Better Auth hands joins here only with `advanced.database.joins` on (auth.ts).
 */
async function attachJoins(
  db: D1Like,
  rows: Record<string, unknown>[],
  join?: JoinConfig,
): Promise<Record<string, unknown>[]> {
  if (!join || rows.length === 0) return rows;
  const out = rows.map((row) => ({ ...row }));
  for (const [joinModel, cfg] of Object.entries(join)) {
    const one = cfg.relation === 'one-to-one';
    const limit = one ? 1 : (cfg.limit ?? 100);
    const to = quote(cfg.on.to);
    const keyOf = (value: unknown) => (value === null || value === undefined ? undefined : toSqlValue(value));
    const keys = [...new Set(rows.map((row) => keyOf(row[cfg.on.from])).filter((key) => key !== undefined))];
    const found = new Map<unknown, Record<string, unknown>[]>();
    for (let i = 0; i < keys.length; i += MAX_BOUND - 1) {
      const chunk = keys.slice(i, i + MAX_BOUND - 1);
      const { results } = await db
        .prepare(
          `SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY ${to} ORDER BY rowid) AS "joinRank"` +
          ` FROM ${quote(joinModel)} WHERE ${to} IN (${chunk.map(() => '?').join(', ')}))` +
          ' WHERE "joinRank" <= ? ORDER BY "joinRank"',
        )
        .bind(...chunk, limit)
        .all<Record<string, unknown>>();
      for (const { joinRank: _rank, ...joined } of results) {
        const key = joined[cfg.on.to];
        const list = found.get(key);
        if (list) list.push(joined);
        else found.set(key, [joined]);
      }
    }
    for (const row of out) {
      const list = found.get(keyOf(row[cfg.on.from])) ?? [];
      row[joinModel] = one ? (list[0] ?? null) : list;
    }
  }
  return out;
}

export function d1AuthAdapter(db: D1Like): DBAdapterInstance {
  return createAdapterFactory({
    config: {
      adapterId: 'd1',
      adapterName: 'D1 SQLite Adapter',
      usePlural: false,
      supportsNumericIds: false,
      supportsJSON: false,
      supportsDates: false,
      supportsBooleans: false,
      supportsArrays: false,
    },
    adapter: () => ({
      async create<T extends Record<string, unknown>>({ model, data }: { model: string; data: T }): Promise<T> {
        const clean = sanitizeRow(model, data);
        const keys = Object.keys(clean);
        const cols = keys.map(quote).join(', ');
        const placeholders = keys.map(() => '?').join(', ');
        const values = keys.map((k) => toSqlValue(clean[k]));
        const row = await db
          .prepare(`INSERT INTO ${quote(model)} (${cols}) VALUES (${placeholders}) RETURNING *`)
          .bind(...values)
          .first<T>();
        if (!row) throw new Error(`Failed to insert into ${model}`);
        return row;
      },

      async findOne<T>({ model, where, select, join }: {
        model: string;
        where: CleanedWhere[];
        select?: string[];
        join?: JoinConfig;
      }): Promise<T | null> {
        const { sql, params } = buildWhere(where);
        const cols = buildSelect(select, join);
        const row = await db
          .prepare(`SELECT ${cols} FROM ${quote(model)}${sql} LIMIT 1`)
          .bind(...params)
          .first<Record<string, unknown>>();
        if (!row) return null;
        const [withJoins] = await attachJoins(db, [row], join);
        return withJoins as T;
      },

      async findMany<T>({ model, where, limit, select, sortBy, offset, join }: {
        model: string;
        where?: CleanedWhere[];
        limit: number;
        select?: string[];
        sortBy?: { field: string; direction: 'asc' | 'desc' };
        offset?: number;
        join?: JoinConfig;
      }): Promise<T[]> {
        const { sql, params } = buildWhere(where);
        const cols = buildSelect(select, join);
        const order = sortBy ? ` ORDER BY ${quote(sortBy.field)} ${sortBy.direction === 'desc' ? 'DESC' : 'ASC'}` : '';
        const limitSql = ` LIMIT ?`;
        params.push(limit);
        const offsetSql = offset !== undefined ? ' OFFSET ?' : '';
        if (offset !== undefined) params.push(offset);
        const { results } = await db
          .prepare(`SELECT ${cols} FROM ${quote(model)}${sql}${order}${limitSql}${offsetSql}`)
          .bind(...params)
          .all<Record<string, unknown>>();
        const withJoins = await attachJoins(db, results, join);
        return withJoins as T[];
      },

      async count({ model, where }: { model: string; where?: CleanedWhere[] }): Promise<number> {
        const { sql, params } = buildWhere(where);
        const row = await db
          .prepare(`SELECT COUNT(*) AS n FROM ${quote(model)}${sql}`)
          .bind(...params)
          .first<{ n: number }>();
        return Number(row?.n ?? 0);
      },

      async update<T>({ model, where, update: patch }: {
        model: string;
        where: CleanedWhere[];
        update: T;
      }): Promise<T | null> {
        if (where.length === 0) return null;
        const clean = sanitizeRow(model, patch as Record<string, unknown>);
        const keys = Object.keys(clean);
        const { sql, params } = buildWhere(where);
        if (keys.length === 0) {
          return db.prepare(`SELECT * FROM ${quote(model)}${sql} LIMIT 1`).bind(...params).first<T>();
        }
        const setSql = keys.map((k) => `${quote(k)} = ?`).join(', ');
        const setValues = keys.map((k) => toSqlValue(clean[k]));
        const table = quote(model);
        return db
          .prepare(`UPDATE ${table} SET ${setSql} WHERE rowid = (SELECT rowid FROM ${table}${sql} LIMIT 1) RETURNING *`)
          .bind(...setValues, ...params)
          .first<T>();
      },

      async updateMany({ model, where, update: patch }: {
        model: string;
        where: CleanedWhere[];
        update: Record<string, unknown>;
      }): Promise<number> {
        const clean = sanitizeRow(model, patch);
        const keys = Object.keys(clean);
        if (keys.length === 0) return 0;
        const setSql = keys.map((k) => `${quote(k)} = ?`).join(', ');
        const setValues = keys.map((k) => toSqlValue(clean[k]));
        const { sql, params } = buildWhere(where);
        const res = await db
          .prepare(`UPDATE ${quote(model)} SET ${setSql}${sql}`)
          .bind(...setValues, ...params)
          .run();
        return res.meta.changes;
      },

      async delete({ model, where }: { model: string; where: CleanedWhere[] }): Promise<void> {
        if (where.length === 0) return;
        const { sql, params } = buildWhere(where);
        const table = quote(model);
        await db
          .prepare(`DELETE FROM ${table} WHERE rowid = (SELECT rowid FROM ${table}${sql} LIMIT 1)`)
          .bind(...params)
          .run();
      },

      async deleteMany({ model, where }: { model: string; where: CleanedWhere[] }): Promise<number> {
        const { sql, params } = buildWhere(where);
        const res = await db
          .prepare(`DELETE FROM ${quote(model)}${sql}`)
          .bind(...params)
          .run();
        return res.meta.changes;
      },

      async consumeOne<T>({ model, where }: { model: string; where: CleanedWhere[] }): Promise<T | null> {
        if (where.length === 0) return null;
        const { sql, params } = buildWhere(where);
        const table = quote(model);
        return db
          .prepare(`DELETE FROM ${table} WHERE rowid = (SELECT rowid FROM ${table}${sql} LIMIT 1) RETURNING *`)
          .bind(...params)
          .first<T>();
      },
    }),
  });
}

export function d1AuthStore(db: D1Like): AuthStore {
  // Sessions, provider links, profile and the deadline go with the row (ON DELETE CASCADE); its bug reports stay, without it (SET NULL).
  const deleteUser = async (id: string) => { await db.prepare('DELETE FROM "user" WHERE id = ?').bind(id).run(); };
  return {
    adapter: d1AuthAdapter(db),
    async countCodeRequest(address, now) {
      const under = CODE_LIMITS.map(() => '(SELECT COUNT(*) FROM code_requests WHERE address = ? AND at > ?) < ?').join(' AND ');
      const result = await db.prepare(`INSERT INTO code_requests (address, at) SELECT ?, ? WHERE ${under}`)
        .bind(address, now, ...CODE_LIMITS.flatMap(({ codes, within }) => [address, now - within, codes])).run();
      return result.meta.changes > 0;
    },
    async deletionDeadline(id) {
      const row = await db.prepare('SELECT delete_at FROM account_deletions WHERE user_id = ?')
        .bind(id).first<{ delete_at: number }>();
      return row?.delete_at ?? null;
    },
    async scheduleDeletion(id, deadline) {
      const row = await db.prepare('INSERT INTO account_deletions(user_id, delete_at) VALUES (?, ?) '
        + 'ON CONFLICT(user_id) DO UPDATE SET delete_at = account_deletions.delete_at RETURNING delete_at')
        .bind(id, deadline).first<{ delete_at: number }>();
      return row!.delete_at;
    },
    async cancelDeletion(id, now) {
      const result = await db.prepare('DELETE FROM account_deletions WHERE user_id = ? AND delete_at > ?')
        .bind(id, now).run();
      return result.meta.changes > 0;
    },
    findAccount(by) {
      const [column, value] = 'email' in by ? ['email', by.email] : ['handle', by.handle];
      return db.prepare(`SELECT id, name, handle, email, "createdAt" FROM "user" WHERE ${column} = ?`).bind(value).first<FoundAccount>();
    },
    deleteUser,
    async purgeDue(now) {
      // One at a time: a deadline that has passed can no longer be cancelled.
      const { results } = await db.prepare('SELECT user_id FROM account_deletions WHERE delete_at <= ?').bind(now).all<{ user_id: string }>();
      for (const { user_id } of results) await deleteUser(user_id);
    },
    async pruneExpired(now) {
      const cutoff = new Date(now).toISOString();
      await db.batch([
        db.prepare('DELETE FROM "session" WHERE "expiresAt" <= ?').bind(cutoff),
        db.prepare('DELETE FROM "verification" WHERE "expiresAt" <= ?').bind(cutoff),
        db.prepare('DELETE FROM handle_holds WHERE expiresAt <= ?').bind(cutoff),
        db.prepare('DELETE FROM code_requests WHERE at <= ?').bind(now - CODE_REQUESTS_KEPT_MS),
      ]);
    },
    async handleClaim(handle, now) {
      const row = await db
        .prepare('SELECT id FROM "user" WHERE handle = ? UNION ALL SELECT NULL FROM handle_holds WHERE handle = ? AND expiresAt > ? LIMIT 1')
        .bind(handle, handle, new Date(now).toISOString())
        .first<{ id: string | null }>();
      return row ? { ownerId: row.id } : null;
    },
    async updateIdentity(userId, patch, updatedAt) {
      const sets: string[] = ['"updatedAt" = ?'];
      const params: unknown[] = [new Date(updatedAt).toISOString()];
      if (patch.name !== undefined) {
        sets.push('"name" = ?');
        params.push(patch.name);
      }
      if (patch.handle !== undefined) {
        sets.push('"handle" = ?');
        // A first claim is free. Renaming or clearing starts both timers.
        sets.push('handleLockedUntil = CASE WHEN handle IS NOT NULL AND handle IS NOT ? THEN ? ELSE handleLockedUntil END');
        params.push(patch.handle, patch.handle, new Date(updatedAt + HANDLE_WINDOW_MS).toISOString());
      }
      params.push(userId);
      try {
        const res = await db
          .prepare(`UPDATE "user" SET ${sets.join(', ')} WHERE "id" = ?`)
          .bind(...params)
          .run();
        return res.meta.changes > 0 ? 'ok' : 'not_found';
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('handle_cooldown')) return 'handle_cooldown';
        if (/UNIQUE constraint failed|handle_taken/i.test(msg)) return 'handle_taken';
        throw err;
      }
    },
  };
}
