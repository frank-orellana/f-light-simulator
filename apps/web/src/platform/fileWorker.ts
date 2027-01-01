// Fetches files for files.ts, apart from the game's own thread. What the browser tells of each (Resource Timing) it tells here: passed on.
import { fetchPlan, type AheadPlan } from './aheadFiles';
import { getFile, type FileTask } from './fileAnswer';
import type { FileNews } from './files';

const port = self as unknown as { onmessage: (event: MessageEvent<(FileTask & { id: number }) | { plan?: AheadPlan }>) => void; postMessage(news: FileNews, moved?: Transferable[]): void };
/** A body that takes longer than this is told of before it is in, ms: the loading screen waits for what comes. */
const SLOW = 1000;
const told: FileNews['told'] = [];
const since = performance.timeOrigin;
if (typeof PerformanceObserver !== 'undefined') new PerformanceObserver((list) => {
  for (const { name, startTime, requestStart, responseStart, responseEnd, responseStatus, encodedBodySize, transferSize, initiatorType } of list.getEntries() as PerformanceResourceTiming[]) {
    told.push({ name, startTime: since + startTime, requestStart, responseStart, responseEnd: since + responseEnd, responseStatus, encodedBodySize, transferSize, initiatorType });
  }
  // With the next answer, so the page has one message of each file; the last ones on their own.
  setTimeout(() => { if (told.length) port.postMessage({ told: told.splice(0) }); }, SLOW);
}).observe({ type: 'resource' });

port.onmessage = ({ data }) => {
  if (!('id' in data)) return void fetchPlan(data.plan).catch(() => undefined); // the flight fetches them, and says what is wrong
  const { id, ...task } = data;
  let slow: ReturnType<typeof setTimeout> | undefined;
  const began = (answer: Response) => {
    slow = setTimeout(() => { port.postMessage({ id, told: told.splice(0) }); }, SLOW);
    return answer;
  };
  getFile(task, began).then(
    (answer) => { clearTimeout(slow); port.postMessage({ id, answer, told: told.splice(0) }, [answer.body]); },
    (err: unknown) => { clearTimeout(slow); port.postMessage({ id, failed: String(err), told: told.splice(0) }); },
  );
};
