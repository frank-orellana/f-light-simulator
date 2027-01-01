// What the game downloads, for telemetry: sums by kind of file, never a list of files. The web client says which
// files came (apps/web/src/platform/downloads.ts); each one only adds to a few numbers.

/** features: packs with a tile's streets, buildings, water and trees together. later: the rest of a flown map, fetched to fly it offline. */
export const DOWNLOAD_KINDS = [
  'code', 'aircraft', 'trees', 'objects', 'ground', 'photo', 'buildings', 'streets', 'water', 'features', 'data', 'pictures', 'later', 'other',
] as const;
export type DownloadKind = typeof DOWNLOAD_KINDS[number];

/** Files, and their bytes as they travel (compressed). */
export interface FileSum { files: number; bytes: number }
/**
 * What came in a stretch of time. Counts of zero are left out.
 * kinds: from the network. seconds: with at least one of those on its way, so bytes / seconds is the speed in practice.
 * firstByte: ms from asking to the first byte, the average where the browser tells. cached: from what the browser or the
 * game kept. app: files of the app itself, no downloads. unsized: files in kinds whose size the browser hides.
 * missing: the server has no such file (404). failed: no answer, or an error; retried: asked for again after that.
 */
export interface Downloads {
  seconds: number; kinds: Partial<Record<DownloadKind, FileSum>>; firstByte?: number; cached?: FileSum;
  app?: number; unsized?: number; missing?: number; failed?: number; retried?: number;
}
export const DOWNLOAD_COUNTS = ['app', 'unsized', 'missing', 'failed', 'retried'] as const;

/** The first that fits, by the address without its server and query. */
const KINDS: [RegExp, DownloadKind][] = [
  [/-thumb\.png$|\/previews\/|(^|\/)(icon|favicon|apple-touch)[^/]*$|\.svg$/, 'pictures'],
  [/\/models\/aircraft\//, 'aircraft'],
  [/\/models\//, 'objects'],
  [/\/trees[/.]/, 'trees'],
  [/\/(ground|terrain)[/.]/, 'ground'],
  [/\/(photo|imagery)\/|\.(jpg|webp)$/, 'photo'],
  [/\/(city|buildings|skyline)[/.]/, 'buildings'],
  [/\/(streets|aeroways|piers)[/.]/, 'streets'],
  [/\/water[/.]/, 'water'],
  [/\/features\//, 'features'],
  [/\.(json|webmanifest)$/, 'data'],
  [/\.(m?js|css|wasm|html|woff2?)$|\/$/, 'code'],
];
/** The kind of file at an address. */
export function downloadKind(url: string): DownloadKind {
  const path = url.replace(/^[a-z]+:\/\/[^/]*/i, '').replace(/[?#].*/, '');
  return KINDS.find(([fits]) => fits.test(path))?.[1] ?? 'other';
}

/** A file from the network: start and end in ms; bytes: undefined where the browser hides them; firstByte: ms. */
export interface NetworkFile { url: string; start: number; end: number; bytes?: number; firstByte?: number; kind?: DownloadKind }

/** At most this many addresses are remembered as failed. */
const FAILED_KEPT = 200;

export function createDownloads() {
  let kinds: Downloads['kinds'] = {}, cached: FileSum = { files: 0, bytes: 0 };
  let counts = { app: 0, unsized: 0, missing: 0, failed: 0, retried: 0 };
  let waited = 0, timed = 0;
  // The stretches with a file on its way, apart from each other and in order: files come sorted by start or by end.
  let starts: number[] = [], ends: number[] = [];
  const failed = new Set<string>();

  function busy(start: number, end: number) {
    while (ends.length && ends[ends.length - 1] >= start) {
      start = Math.min(start, starts.pop()!);
      end = Math.max(end, ends.pop()!);
    }
    starts.push(start);
    ends.push(end);
  }
  /** Asked for now; again: it had failed. */
  function asked(url: string) {
    if (failed.size && failed.delete(url)) counts.retried++;
  }

  return {
    network({ url, start, end, bytes, firstByte, kind = downloadKind(url) }: NetworkFile) {
      asked(url);
      const sum = kinds[kind] ??= { files: 0, bytes: 0 };
      sum.files++;
      if (bytes === undefined) counts.unsized++;
      else sum.bytes += bytes;
      if (firstByte !== undefined) {
        waited += firstByte;
        timed++;
      }
      busy(start, Math.max(start, end)); // on a busy page Chrome has a worker's script end before it began
    },
    cached(bytes: number) {
      cached.files++;
      cached.bytes += bytes;
    },
    app() { counts.app++; },
    missing(url: string) {
      asked(url);
      counts.missing++;
    },
    failed(url: string) {
      asked(url);
      counts.failed++;
      if (failed.size < FAILED_KEPT) failed.add(url);
    },
    /** What came since the last take(). */
    totals(): Downloads {
      const seconds = starts.reduce((sum, start, i) => sum + ends[i] - start, 0) / 1000;
      return {
        seconds: Number(seconds.toFixed(1)),
        kinds: Object.fromEntries(Object.entries(kinds).map(([kind, sum]) => [kind, { ...sum }])),
        ...(timed && { firstByte: Math.round(waited / timed) }),
        ...(cached.files && { cached: { ...cached } }),
        ...Object.fromEntries(DOWNLOAD_COUNTS.filter((c) => counts[c]).map((c) => [c, counts[c]])),
      };
    },
    /** totals(), and starts over. */
    take(): Downloads {
      const out = this.totals();
      kinds = {};
      cached = { files: 0, bytes: 0 };
      counts = { app: 0, unsized: 0, missing: 0, failed: 0, retried: 0 };
      waited = timed = 0;
      starts = [];
      ends = [];
      return out;
    },
  };
}
