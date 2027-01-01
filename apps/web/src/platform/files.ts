// Files fetched and read by a worker: the page gets one message with all of each. Fetched by the page, a file took it
// some eight turns of 0.3 to 1 ms (its name looked for among those kept, the answer, each piece of it, its end), and as
// several come at once those went on into the time of the next frame: half of the late frames of a flight in a headset.
import type { AheadPlan } from './aheadFiles.ts';
import { getFile, type FileAnswer, type FileTask } from './fileAnswer.ts';
import { answered, countKeptSize, fetching, filesTold, type FileTold } from './downloads.ts';

/** Of a file: its answer, or why there is none; neither: it has begun to come. told: what the browser told of files meanwhile. */
export interface FileNews { id?: number; answer?: FileAnswer; failed?: string; told: FileTold[] }
interface Asked { task: FileTask; began: () => void; resolve(answer: FileAnswer | Promise<FileAnswer>): void; reject(err: Error): void }

let worker: Worker | undefined, last = 0;
const asked = new Map<number, Asked>();

function onPage(task: FileTask, began: () => void) {
  const start = performance.now();
  return getFile(task, (answer) => {
    fetching(task.url);
    began();
    return answered(task.url, answer, start);
  }).then((answer) => {
    if (!answer.asked) countKeptSize(task.url, answer.size);
    return answer;
  });
}
/** No worker to be had, or it failed: from now on the page does it. */
function without() {
  worker = undefined;
  last = -1;
  for (const { task, began, resolve } of asked.values()) resolve(onPage(task, began));
  asked.clear();
}
function hear({ data: { id, answer, failed, told } }: MessageEvent<FileNews>) {
  const one = asked.get(id ?? 0);
  if (one && answer && !answer.asked) countKeptSize(one.task.url, answer.size);
  else if (one) fetching(one.task.url);
  filesTold(told, one && answer?.asked ? { url: one.task.url, size: answer.size } : undefined);
  if (!one) return;
  if (!answer && failed === undefined) return one.began();
  asked.delete(id!);
  if (answer) one.resolve(answer); else one.reject(new Error(failed));
}

const absolute = (url: string) => new URL(url, location.href).href; // the worker is in another folder
function byWorker(): Worker | undefined {
  // The desktop app's own addresses (flight://) are counted as the page reads them (downloads.ts).
  if (last >= 0 && !worker && typeof Worker !== 'undefined' && location.protocol.startsWith('http')) try {
    worker = new Worker(new URL('./fileWorker.ts', import.meta.url), { type: 'module' });
    worker.onerror = without;
    worker.onmessage = hear;
  } catch {
    without();
  }
  return worker;
}
/** A file, kept or fetched (fileAnswer.ts). began: its body has begun to come, and takes a while. */
export function readFile(task: FileTask, began: () => void): Promise<FileAnswer> {
  const by = byWorker();
  if (!by) return onPage(task, began);
  return new Promise((resolve, reject) => {
    asked.set(++last, { task, began, resolve, reject });
    by.postMessage({ ...task, url: absolute(task.url), key: absolute(task.key), id: last });
  });
}
/** Files to fetch before they are needed (fetchPlan); only where a worker does it. */
export function planFiles(plan: AheadPlan | undefined) {
  (plan ? byWorker() : worker)?.postMessage({ plan });
}
