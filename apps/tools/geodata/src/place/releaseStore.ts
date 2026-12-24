// Where released maps are kept for players: files by key, as Cloudflare R2 keeps them. Only the
// practice store exists so far, a folder of this computer (docs/CONTENT_RELEASES.md, Maps for players).
import { createHash, randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { DATA } from '../paths.ts';

export interface StoredFile {
  data: Buffer;
  /** Changes with the contents, to replace only what was read. */
  tag: string;
}
export interface ReleaseStore {
  get(key: string): Promise<StoredFile | undefined>;
  /** replaces: only over the file with this tag (null: only where there is none), else a StoreConflict. */
  put(key: string, data: Buffer, replaces?: string | null): Promise<void>;
  copy(from: string, to: string): Promise<void>;
}
export class StoreConflict extends Error {}

const tagOf = (data: Buffer) => createHash('sha256').update(data).digest('hex');

export function folderStore(root: string): ReleaseStore {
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
    get, put,
    copy: async (from, to) => {
      const file = await get(from);
      if (!file) throw new Error(`no such file: ${from}`);
      await put(to, file.data);
    },
  };
}

/** How long a browser and Cloudflare may keep a file: a version's files never change, the list of maps does. */
export const cacheControlOf = (key: string) =>
  key === 'index.json' || key.startsWith('releases/') ? 'public, max-age=60' : 'public, max-age=31536000, immutable';

export const STORES = { practice: folderStore(path.join(DATA, 'practice-store')) } satisfies Record<string, ReleaseStore>;
export type StoreId = keyof typeof STORES;
export const isStoreId = (id: unknown): id is StoreId => typeof id === 'string' && Object.hasOwn(STORES, id);
