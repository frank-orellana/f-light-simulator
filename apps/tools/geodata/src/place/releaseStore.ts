// Where released maps are kept for players: files by key, as Cloudflare R2 keeps them
// (docs/CONTENT_RELEASES.md, Maps for players). Here: a store in a folder; r2Store.ts: one on R2.
import { createHash, randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';

export interface StoredFile {
  data: Buffer;
  /** Changes with the contents, to replace only what was read. */
  tag: string;
}
/** What a store says of itself. No default: whoever adds one has to say it. */
export interface StoreRules {
  /** Maps that are not released go in too: only for a store no player's build downloads from. */
  takesDrafts: boolean;
}
export interface ReleaseStore extends Readonly<StoreRules> {
  get(key: string): Promise<StoredFile | undefined>;
  /** replaces: only over the file with this tag (null: only where there is none), else a StoreConflict. */
  put(key: string, data: Buffer, replaces?: string | null): Promise<void>;
  copy(from: string, to: string): Promise<void>;
}
export class StoreConflict extends Error {}
/** The store's own rules forbid it. */
export class StoreRefusal extends Error {
  readonly code = 403;
}
/** The store could not be reached or refused; code: the server's answer. */
export class StoreError extends Error {
  readonly code = 502;
}

/** The list of the maps that are not released, which only test builds read. */
export const DRAFTS_KEY = 'drafts.json';
/** Stops a list of drafts on its way into a store that does not take them, whoever sends it. */
export function checkKey(key: string, { takesDrafts }: StoreRules): void {
  if (key === DRAFTS_KEY && !takesDrafts) throw new StoreRefusal('This store is for players: it takes no maps that are not released.');
}

const tagOf = (data: Buffer) => createHash('sha256').update(data).digest('hex');

export function folderStore(root: string, rules: StoreRules): ReleaseStore {
  const fileOf = (key: string) => {
    const file = path.resolve(root, key);
    if (!file.startsWith(path.resolve(root) + path.sep)) throw new Error(`forbidden key: ${key}`);
    return file;
  };
  const get = async (key: string) => {
    try {
      const data = await fsp.readFile(fileOf(key));
      return { data, tag: tagOf(data) };
    } catch (e) {
      if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) return undefined;
      throw e;
    }
  };
  const put = async (key: string, data: Buffer, replaces?: string | null) => {
    checkKey(key, rules);
    if (replaces !== undefined && ((await get(key))?.tag ?? null) !== replaces) throw new StoreConflict(key);
    const file = fileOf(key), temp = `${file}.${randomUUID()}.tmp`;
    await fsp.mkdir(path.dirname(file), { recursive: true });
    try {
      await fsp.writeFile(temp, data);
      await fsp.rename(temp, file);
    } finally {
      await fsp.rm(temp, { force: true });
    }
  };
  return {
    takesDrafts: rules.takesDrafts, get, put,
    copy: async (from, to) => {
      const file = await get(from);
      if (!file) throw new Error(`no such file: ${from}`);
      await put(to, file.data);
    },
  };
}

/** How long a browser and Cloudflare may keep a file: a version's files never change, the lists of maps and the licence do. */
export const cacheControlOf = (key: string) =>
  key === 'index.json' || key === DRAFTS_KEY || key.startsWith('releases/') || key.endsWith('.txt') ? 'public, max-age=60' : 'public, max-age=31536000, immutable';
