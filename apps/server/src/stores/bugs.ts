import type { BugFile, BugReport, BugStatus, KeptBug } from '@f-light/core/bugReport';

/** Private files by name, written once: a bucket (d1/r2Files.ts), a folder (node/folderFiles.ts) or memory. */
export interface PrivateFiles {
  put(name: string, bytes: Uint8Array<ArrayBuffer>, type: string): Promise<void>;
  get(name: string): Promise<Uint8Array<ArrayBuffer> | undefined>;
  remove(names: string[]): Promise<void>;
}

export type NewBug = Omit<KeptBug, 'status' | 'note'>;

/** Bug reports: a row each; their files are PrivateFiles. */
export interface BugStore {
  /** False: that id is kept already. */
  insert(bug: NewBug): Promise<boolean>;
  get(id: string): Promise<KeptBug | undefined>;
  /** Newest first. */
  list(status?: BugStatus, most?: number): Promise<KeptBug[]>;
  countSince(time: number): Promise<number>;
  change(id: string, to: { status: BugStatus; note?: string }): Promise<boolean>;
  remove(ids: string[]): Promise<void>;
  /** Up to `most` received before then, oldest first. */
  olderThan(time: number, most: number): Promise<KeptBug[]>;
}

export const LIST_MOST = 200;

export interface BugRow { id: string; received_at: number; status: string; note: string; report: string; files: string }
export const bugOf = (r: BugRow): KeptBug => ({
  report: JSON.parse(r.report) as BugReport, receivedAt: r.received_at, status: r.status as BugStatus, note: r.note,
  files: JSON.parse(r.files) as { name: BugFile; type: string; bytes: number }[],
});

export function memoryBugStore(): BugStore {
  const bugs = new Map<string, KeptBug>();
  const by = (order: 1 | -1) => [...bugs.values()].sort((a, b) => order * (a.receivedAt - b.receivedAt));
  return {
    async insert(bug) {
      if (bugs.has(bug.report.id)) return false;
      bugs.set(bug.report.id, { ...bug, status: 'open', note: '' });
      return true;
    },
    async get(id) { return bugs.get(id); },
    async list(status, most = LIST_MOST) { return by(-1).filter((b) => !status || b.status === status).slice(0, most); },
    async countSince(time) { return by(1).filter((b) => b.receivedAt >= time).length; },
    async change(id, { status, note }) {
      const bug = bugs.get(id);
      if (bug) bugs.set(id, { ...bug, status, note: note ?? bug.note });
      return !!bug;
    },
    async remove(ids) { for (const id of ids) bugs.delete(id); },
    async olderThan(time, most) { return by(1).filter((b) => b.receivedAt < time).slice(0, most); },
  };
}

export function memoryFiles(kept = new Map<string, Uint8Array<ArrayBuffer>>()): PrivateFiles & { kept: Map<string, Uint8Array<ArrayBuffer>> } {
  return {
    kept,
    async put(name, bytes) { kept.set(name, bytes); },
    async get(name) { return kept.get(name); },
    async remove(names) { for (const name of names) kept.delete(name); },
  };
}
