// The files of the place search in a bucket (binding PLACES), apart from the maps' public one: only the API reads it.
import type { Files } from '../stores/places.ts';

/** The part of R2Bucket used here. */
export interface R2Like {
  get(key: string, options?: { range: { offset: number; length: number } }): Promise<{ text(): Promise<string> } | null>;
}

export const r2Files = (bucket: R2Like): Files => ({
  text: async (name) => (await bucket.get(name))?.text(),
  range: async (name, offset, length) => (await bucket.get(name, { range: { offset, length } }))?.text(),
});
