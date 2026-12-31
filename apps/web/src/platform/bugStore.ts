// What bug reports keep on the device (IndexedDB): how each page was doing, so that the next one can say what a page that died
// was up to; its flight in pieces; reports that could not be sent yet; and drafts (bugDrafts.ts).
import type { BugFile, BugReport } from '@f-light/core/bugReport';
import type { FlightPiece } from '@f-light/core/flightRecording';

export interface PageRecord { id: string; opened: number; at: number; info: Record<string, unknown>; flightMeta?: Record<string, string | number | boolean> }
/** Apart from the record: it is the largest, and seldom changes in flight. */
export interface PageLog { id: string; log: string }
export interface KeptPiece extends FlightPiece { page: string; n: number }
export interface Unsent {
  id: string;
  report: BugReport;
  files: Partial<Record<BugFile, Blob>>;
  /** The player who ticked "Contact me", by account id. Stays here, never sent: whose report it is, the server takes from the session. */
  contactFor?: string;
}
/** Lines drawn on a picture, each of points in the picture's pixels. */
export type Lines = [number, number][][];
/** send: false where the player unticked it. */
export interface DraftPicture { blob: Blob; at: number; lines: Lines; send: boolean }
/** A file the player adds: its own name, and what is sent. */
export interface Added { name: string; blob: Blob }
/** What goes along unless the player leaves it out: the last minutes flown, and the game's log. Of the page that died before, too. */
export interface Along { flight: boolean; log: boolean }
/** The game as it was when the report was begun: its state and settings, its log and its flight. */
export interface Moment { report: Omit<BugReport, 'description'>; files: Unsent['files'] }
export interface Draft {
  /** The report's number, from the start. */
  id: string;
  text: string;
  pictures: DraftPicture[];
  added: Added[];
  along: Along;
  contactFor?: string;
  moment: Moment;
}
interface Kept { pages: PageRecord; logs: PageLog; flights: KeptPiece; outbox: Unsent; drafts: Draft }
type StoreName = keyof Kept;

let opening: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return opening ??= new Promise((resolve, reject) => {
    const asked = indexedDB.open('f-light-bugs', 3);
    asked.onupgradeneeded = () => {
      const make = (name: StoreName, keyPath: string | string[]) => { if (!asked.result.objectStoreNames.contains(name)) asked.result.createObjectStore(name, { keyPath }); };
      make('pages', 'id');
      make('logs', 'id');
      make('flights', ['page', 'n']);
      make('outbox', 'id');
      make('drafts', 'id');
    };
    asked.onsuccess = () => {
      const db = asked.result;
      db.onversionchange = () => { db.close(); opening = undefined; }; // for a newer page's upgrade
      opening = Promise.resolve(db); // also when it was blocked until now
      resolve(db);
    };
    asked.onerror = () => { opening = undefined; reject(asked.error ?? new Error('IndexedDB')); }; // the next time asks again
    // A report must not wait for that page to close: all calls fail until this same request succeeds. Another would queue behind it and never answer.
    asked.onblocked = () => reject(new Error('IndexedDB: an older page holds it'));
  });
}

async function run<T>(store: StoreName, mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode), asked = ask(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(asked.result);
    transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB'));
  });
}

const ofPage = (page: string, below = Infinity) => IDBKeyRange.bound([page, 0], [page, below], false, true);

export const put = <S extends StoreName>(store: S, value: Kept[S]) => run(store, 'readwrite', (s) => s.put(value));
export const all = <S extends StoreName>(store: S) => run(store, 'readonly', (s) => s.getAll() as IDBRequest<Kept[S][]>);
export const remove = (store: 'pages' | 'logs' | 'outbox' | 'drafts', id: string) => run(store, 'readwrite', (s) => s.delete(id));
export const logOf = async (page: string) => (await run('logs', 'readonly', (s) => s.get(page) as IDBRequest<PageLog | undefined>))?.log;
export const piecesOf = (page: string) => run('flights', 'readonly', (s) => s.getAll(ofPage(page)) as IDBRequest<KeptPiece[]>);
export const removePieces = (page: string, below?: number) => run('flights', 'readwrite', (s) => s.delete(ofPage(page, below)));
