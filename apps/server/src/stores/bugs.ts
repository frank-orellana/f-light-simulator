import type { BugFile, BugReport, BugStatus, KeptBug } from '@f-light/core/bugReport';
import { NO_EMAIL } from './auth.ts';

/** Private files by name, written once: a bucket (d1/r2Files.ts), a folder (node/folderFiles.ts), or memory in the tests. */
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
