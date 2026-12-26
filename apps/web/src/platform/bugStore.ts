// What bug reports keep on the device (IndexedDB): how each page was doing, so that the next one can say what a page that died
// was up to; its flight in pieces; and reports that could not be sent yet.
import type { BugFile, BugReport } from '@f-light/core/bugReport';
import type { FlightPiece } from '@f-light/core/flightRecording';

export interface PageRecord { id: string; opened: number; at: number; log: string; info: Record<string, unknown>; flightMeta?: Record<string, string | number | boolean> }
export interface KeptPiece extends FlightPiece { page: string; n: number }
export interface Unsent { id: string; report: BugReport; files: Partial<Record<BugFile, Blob>> }
interface Kept { pages: PageRecord; flights: KeptPiece; outbox: Unsent }
type StoreName = keyof Kept;

let opening: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return opening ??= new Promise((resolve, reject) => {
    const asked = indexedDB.open('f-light-bugs', 1);
    asked.onupgradeneeded = () => {
      asked.result.createObjectStore('pages', { keyPath: 'id' });
      asked.result.createObjectStore('flights', { keyPath: ['page', 'n'] });
      asked.result.createObjectStore('outbox', { keyPath: 'id' });
    };
    asked.onsuccess = () => resolve(asked.result);
    asked.onerror = () => reject(asked.error ?? new Error('IndexedDB'));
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
export const remove = (store: 'pages' | 'outbox', id: string) => run(store, 'readwrite', (s) => s.delete(id));
export const piecesOf = (page: string) => run('flights', 'readonly', (s) => s.getAll(ofPage(page)) as IDBRequest<KeptPiece[]>);
export const removePieces = (page: string, below?: number) => run('flights', 'readwrite', (s) => s.delete(ofPage(page, below)));
