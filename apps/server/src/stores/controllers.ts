import { emptyDb, type ControllerDb } from '@f-light/core/controllers/db';
import { CHECK_LIST_OF, emptyChecks, type CheckEntry, type CheckKind, type OwnerChecks } from '@f-light/core/controllers/checks';
import { LIST_OF, type AnyRecord, type Entry, type RecordKind } from '@f-light/core/controllers/edit';

/** A model's reference image: base64 of a webp, jpeg or png. */
export interface ControllerImage { mime: string; data: string; updatedAt: number }

/** The controller database: records, written one at a time after core has checked the whole. */
export interface ControllerStore {
  all(): Promise<ControllerDb>;
  /** What the owner checked: kept in the same table, apart from the database (core checks.ts). */
  checks(): Promise<OwnerChecks>;
  /** Adds or replaces records (in one transaction). */
  put(entries: (Entry | CheckEntry)[]): Promise<void>;
  remove(entries: { kind: RecordKind | CheckKind; id: string }[]): Promise<void>;
  /** Applies record deletes, puts, and optional model image removal in one atomic batch. */
  apply(changes: { put?: Entry[]; remove?: { kind: RecordKind; id: string }[]; removeImage?: string }): Promise<void>;
  image(modelId: string): Promise<ControllerImage | null>;
  putImage(modelId: string, image: ControllerImage): Promise<void>;
  removeImage(modelId: string): Promise<void>;
}

/** Sorted by id, so every store lists records the same way. */
export function dbFromRows(rows: { kind: string; body: string }[]): ControllerDb {
  const db = emptyDb();
  for (const r of rows) {
    const list = LIST_OF[r.kind as RecordKind];
    if (list) (db[list] as AnyRecord[]).push(JSON.parse(r.body));
  }
  for (const list of Object.values(db) as AnyRecord[][]) list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return db;
}

/** The owner's checks among the same rows. */
export function checksFromRows(rows: { kind: string; body: string }[]): OwnerChecks {
  const out = emptyChecks();
  for (const r of rows) {
    const list = CHECK_LIST_OF[r.kind as CheckKind];
    if (list) (out[list] as unknown[]).push(JSON.parse(r.body));
  }
  return out;
}

export function memoryControllerStore(): ControllerStore {
  const rows = new Map<string, { kind: string; body: string }>();
  const images = new Map<string, ControllerImage>();
  return {
    async all() { return dbFromRows([...rows.values()]); },
    async checks() { return checksFromRows([...rows.values()]); },
    async put(entries) { for (const e of entries) rows.set(`${e.kind} ${e.value.id}`, { kind: e.kind, body: JSON.stringify(e.value) }); },
    async remove(entries) { for (const e of entries) rows.delete(`${e.kind} ${e.id}`); },
    async apply({ put = [], remove = [], removeImage }) {
      for (const e of remove) rows.delete(`${e.kind} ${e.id}`);
      for (const e of put) rows.set(`${e.kind} ${e.value.id}`, { kind: e.kind, body: JSON.stringify(e.value) });
      if (removeImage !== undefined) images.delete(removeImage);
    },
    async image(id) { return images.get(id) ?? null; },
    async putImage(id, image) { images.set(id, image); },
    async removeImage(id) { images.delete(id); },
  };
}
