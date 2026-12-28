import type { BugFile, BugReport, BugStatus, KeptBug } from '@f-light/core/bugReport';
import { NO_EMAIL } from './auth.ts';

/** Private files by name, written once: a bucket (d1/r2Files.ts), a folder (node/folderFiles.ts) or memory. */
export interface PrivateFiles {
  put(name: string, bytes: Uint8Array<ArrayBuffer>, type: string): Promise<void>;
  get(name: string): Promise<Uint8Array<ArrayBuffer> | undefined>;
  remove(names: string[]): Promise<void>;
}

/** userId: the account to write back to, only if the player ticked "Contact me". */
export type NewBug = Omit<KeptBug, 'status' | 'note' | 'contact'> & { userId?: string };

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

export interface BugRow { id: string; received_at: number; status: string; note: string; report: string; files: string; email: string | null }
/** email: of the account kept with the report; null or undefined when there is none. */
const contactOf = (email: string | null | undefined): Pick<KeptBug, 'contact'> => (email ? { contact: { email: email.endsWith(NO_EMAIL) ? null : email } } : {});
export const bugOf = (r: BugRow): KeptBug => ({
  report: JSON.parse(r.report) as BugReport, receivedAt: r.received_at, status: r.status as BugStatus, note: r.note,
  files: JSON.parse(r.files) as { name: BugFile; type: string; bytes: number }[],
  ...contactOf(r.email),
});

export interface MemoryBugStore extends BugStore {
  /** The account is deleted: its reports stay, without it. */
  forgetUser(userId: string): void;
}

export function memoryBugStore(emailOf: (userId: string) => string | undefined = () => undefined): MemoryBugStore {
  const bugs = new Map<string, NewBug & Pick<KeptBug, 'status' | 'note'>>();
  const read = ({ userId, ...bug }: NewBug & Pick<KeptBug, 'status' | 'note'>): KeptBug => ({ ...bug, ...contactOf(userId && emailOf(userId)) });
  const by = (order: 1 | -1) => [...bugs.values()].map(read).sort((a, b) => order * (a.receivedAt - b.receivedAt));
  return {
    async insert(bug) {
      if (bugs.has(bug.report.id)) return false;
      bugs.set(bug.report.id, { ...bug, status: 'open', note: '' });
      return true;
    },
    async get(id) {
      const bug = bugs.get(id);
      return bug && read(bug);
    },
    async list(status, most = LIST_MOST) { return by(-1).filter((b) => !status || b.status === status).slice(0, most); },
    async countSince(time) { return by(1).filter((b) => b.receivedAt >= time).length; },
    async change(id, { status, note }) {
      const bug = bugs.get(id);
      if (bug) bugs.set(id, { ...bug, status, note: note ?? bug.note });
      return !!bug;
    },
    async remove(ids) { for (const id of ids) bugs.delete(id); },
    async olderThan(time, most) { return by(1).filter((b) => b.receivedAt < time).slice(0, most); },
    forgetUser(userId) { for (const bug of bugs.values()) if (bug.userId === userId) delete bug.userId; },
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
