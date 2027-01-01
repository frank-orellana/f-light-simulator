// Files of which no data comes any more. A connection can stay open with nothing on it, its server gone or a phone's network
// changed, and whoever waits for the file waits for good. So a file is given up once nothing of it comes, however long all
// of it takes. Used by the page and by a worker (fileWorker.ts), so nothing of either here.

/** The server gave no answer, or only a part of one: no connection, or it is down. */
export class NoAnswer extends Error {}

/** Looks whether data still comes, ms. */
const LOOK_MS = 5000;
/**
 * So many looks in a row without data and a file is given up: 30 s when no other file gets any either, 2 min when others do, as
 * on a slow phone dozens share one line and some wait long for their turn. Looks are counted, not the clock: it runs on while
 * a phone sleeps, and its files have not failed then.
 */
const QUIET = 6, QUIET_ALONE = 24;

interface Awaited { quiet: number; giveUp: () => void }
const awaited = new Set<Awaited>();
let allQuiet = 0, looking: ReturnType<typeof setInterval> | undefined;
function look() {
  allQuiet++;
  for (const file of awaited) if (++file.quiet >= QUIET_ALONE || (file.quiet >= QUIET && allQuiet >= QUIET)) file.giveUp();
}

/** What is to come of a file next, its answer or a piece of it. Fails when nothing does; stop: called then. */
async function unlessQuiet<T>(url: string, coming: Promise<T>, stop: (why: Error) => void): Promise<T> {
  let file!: Awaited;
  const quiet = new Promise<never>((_, reject) => {
    file = { quiet: 0, giveUp: () => {
      const why = new NoAnswer(`No more data: ${url}`);
      reject(why);
      stop(why);
    } };
  });
  if (!awaited.size) {
    allQuiet = 0;
    looking = setInterval(look, LOOK_MS);
  }
  awaited.add(file);
  try {
    const came = await Promise.race([coming, quiet]);
    allQuiet = 0;
    return came;
  } finally {
    awaited.delete(file);
    if (!awaited.size) clearInterval(looking);
  }
}

/**
 * The server's answer, its body still to come (readWhole). Fails when none comes. Asked for behind all else: where the
 * world's files come from the game's own host without HTTP/2, a browser asks it six at a time.
 */
export async function firstAnswer(url: string): Promise<Response> {
  const stop = new AbortController();
  return unlessQuiet(url, fetch(url, { priority: 'low', signal: stop.signal }), (why) => { stop.abort(why); });
}

/** All of an answer's body. Fails, and lets the connection go, once its data stops coming. */
export async function readWhole(url: string, { body }: Response): Promise<ArrayBuffer> {
  if (!body) return new ArrayBuffer(0);
  const from = body.getReader(), pieces: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await unlessQuiet(url, from.read(), (why) => { from.cancel(why).catch(() => undefined); });
    if (done) break;
    pieces.push(value);
    size += value.length;
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole.buffer;
}

/** An answer whose body is in, to be read or kept. */
export const wholeAnswer = async (url: string, answer: Response) => (answer.body
  ? new Response(await readWhole(url, answer), { status: answer.status, statusText: answer.statusText, headers: answer.headers }) : answer);
