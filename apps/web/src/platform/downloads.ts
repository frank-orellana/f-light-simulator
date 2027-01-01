// What the page downloads, summed for telemetry (core downloads.ts). The browser tells of each file once it is in
// (Resource Timing), whoever asked for it; only what the game itself keeps (the Cache API) never shows there, and is
// counted where it is found (countKept). Nothing here runs in a frame or reads a file.
//
// The maps' store is another origin, of whose files the browser tells only when they came, unless it answers with
// Timing-Allow-Origin. Without that the size is what the answer says of itself (answered), which one compressed on its
// way does not; the time to the first byte, and whether the browser had the file itself, are then not known.
// Electron tells nothing of what comes under the app's own address (flight://), the maps too: those are counted as the
// game gets them (counted).
import { createDownloads } from '@f-light/core/downloads';

/** Since the page opened, or the last report. */
export const downloads = createDownloads();
/** Addresses of files fetched to have a map whole, not for the flight. */
const later = new Set<string>();
/** What answers said their size is, until the browser tells that the file is in. */
const sizes = new Map<string, number>();
/** Files the game keeps that this page has had: read again, they are no download saved. */
const had = new Set<string>();
/** Of those, the store's that came, with their sizes: come again, the browser had them, which it does not tell of the store's. */
const came = new Map<string, number | undefined>();

/** What the browser tells of a file that is in. */
export type FileTold = Pick<PerformanceResourceTiming, 'name' | 'startTime' | 'requestStart' | 'responseStart' | 'responseEnd' | 'responseStatus' | 'encodedBodySize' | 'transferSize' | 'initiatorType'>;
/** Counts one; and what the browser has not told of yet. undefined: nothing is counted here. */
let add: ((file: FileTold) => void) | undefined, arrived: (() => void) | undefined;

/** Where the maps come from, if the browser tells nothing of what comes from there. */
let untold: string | undefined;

const absolute = (url: string) => new URL(url, location.href).href;

interface Page {
  /** The API's address: what is asked there is no download. */
  api?: string;
  /** An app, whose own files are on the device. */
  app: boolean;
  /** Where the maps come from: in the desktop app under its own address. */
  places?: string;
}

/** Counts from the page's own address on, what came before this too. */
export function countDownloads({ api, app, places }: Page) {
  if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes?.includes('resource')) return;
  const own = new URL('/', location.href).href, apiAt = api && absolute(api), placesAt = places && absolute(places);
  untold = placesAt?.startsWith(own) && !own.startsWith('http') ? placesAt : undefined;
  const count = (file: FileTold) => {
    const { name: url, startTime: start, responseStatus: status, encodedBodySize: size, transferSize, initiatorType } = file;
    const end = Math.max(start, file.responseEnd); // of a worker's script Chrome says that it came before it was asked for
    const said = sizes.get(url);
    sizes.delete(url);
    if (!/^(https?|flight|capacitor):/.test(url) || (apiAt && url.startsWith(apiAt)) || initiatorType === 'beacon') return;
    const isOwn = url.startsWith(own);
    if (untold && url.startsWith(untold)) return;
    if (app && isOwn) return downloads.app();
    const kind = later.delete(url) ? 'later' : undefined;
    if (status === 404) return downloads.missing(url);
    // 0: no answer; or a picture from another origin, of which the page is told nothing.
    if (status >= 400 || (status === 0 && (isOwn || initiatorType === 'fetch'))) return downloads.failed(url);
    // Without a first byte the browser hides how it came: then it counts as downloaded.
    const told = file.responseStart > 0 && file.requestStart > 0;
    if (told && size > 0 && transferSize < size) return downloads.cached(size); // had, or asked whether it still holds
    if (!told && came.has(url)) return downloads.cached(came.get(url) ?? 0);
    if (!told && had.has(url)) came.set(url, said);
    downloads.network({ url, start, end, kind, bytes: size || said, firstByte: told ? file.responseStart - file.requestStart : undefined });
  };
  const observer = new PerformanceObserver((list) => { (list.getEntries() as PerformanceResourceTiming[]).forEach(count); });
  (performance.getEntriesByType('navigation') as PerformanceResourceTiming[]).forEach(count); // the page itself
  observer.observe({ type: 'resource', buffered: true });
  add = count;
  arrived = () => { (observer.takeRecords() as PerformanceResourceTiming[]).forEach(count); };
}
/** Files that are in but not told of yet, counted: before the sums are read. */
export const countArrived = () => { arrived?.(); };

/** What a worker's browser told of files it fetched (fileWorker.ts), times since 1970; said: what the answer for one said its size is. */
export function filesTold(files: readonly FileTold[], said?: { url: string; size?: number }) {
  if (!add) return;
  if (said?.size) sizes.set(absolute(said.url), said.size);
  const since = performance.timeOrigin;
  for (const file of files) add({ ...file, startTime: file.startTime - since, responseEnd: file.responseEnd - since });
}

/** The server's answer for a file asked for at `start` (performance.now()), its body still to come: what to read it from. */
export function answered(url: string, answer: Response, start: number): Response {
  if (!arrived) return answer;
  const at = absolute(url), size = Number(answer.headers.get('content-length')) || undefined;
  if (untold && at.startsWith(untold)) return counted(at, answer, start, size);
  if (size) sizes.set(at, size);
  return answer;
}

/** The answer, which counts itself once all of it is in, whether it is read, copied or only kept. */
function counted(url: string, answer: Response, start: number, bytes?: number): Response {
  const kind = later.delete(url) ? 'later' : undefined, firstByte = performance.now() - start;
  if (answer.status === 404) downloads.missing(url);
  else if (!answer.ok) downloads.failed(url);
  if (!answer.ok || !answer.body) return answer;
  const flush = () => {
    if (came.has(url)) downloads.cached(bytes ?? 0);
    else downloads.network({ url, start, end: performance.now(), kind, bytes, firstByte });
    came.set(url, bytes);
  };
  return new Response(answer.body.pipeThrough(new TransformStream({ flush })), answer);
}

/** A file found among those the game keeps: counted the first time. */
export const countKept = (url: string, file: Response) => { countKeptSize(url, Number(file.headers.get('content-length'))); };
export function countKeptSize(url: string, size?: number) {
  if (had.has(url)) return;
  had.add(url);
  downloads.cached(size || 0);
}

/** A file the game keeps is about to be fetched. forLater: to fly its map offline another time, not for this flight. */
export function fetching(url: string, forLater = false) {
  had.add(url);
  if (forLater && arrived) later.add(absolute(url));
}
