// Files in buckets only the API reads, apart from the maps' public one: the place search's (binding PLACES) and the bug reports' (BUGS).
import type { PrivateFiles } from '../stores/bugs.ts';
import type { Files } from '../stores/places.ts';

/** The part of R2Bucket used here. */
export interface R2Like {
  get(key: string, options?: { range: { offset: number; length: number } }): Promise<{ text(): Promise<string> } | null>;
}

export const r2Files = (bucket: R2Like): Files => ({
  text: async (name) => (await bucket.get(name))?.text(),
  range: async (name, offset, length) => (await bucket.get(name, { range: { offset, length } }))?.text(),
});

/** The part of R2Bucket used for private files. */
export interface R2Store {
  put(key: string, value: Uint8Array, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(keys: string[]): Promise<void>;
}

export const r2PrivateFiles = (bucket: R2Store): PrivateFiles => ({
  async put(name, bytes, type) { await bucket.put(name, bytes, { httpMetadata: { contentType: type } }); },
  async get(name) {
    const found = await bucket.get(name);
    return found ? new Uint8Array(await found.arrayBuffer()) : undefined;
  },
  async remove(names) { if (names.length) await bucket.delete(names); },
});
