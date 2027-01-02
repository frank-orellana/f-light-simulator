// What is done again each frame, for as long as the page is there: an error in one frame is told, and the next comes all the same.
// What draws a scene of Babylon's has more to mind: render/frames.ts.

/** Kinds of error told a page, in case each frame has another. */
const MOST_KINDS = 20;
/** Errors with the same last calls are one kind: as many as a report shows (describeError). */
const CALLS = 4;

const told = new Set<string>();
/**
 * As an error nobody caught, which it was: to telemetry (platform/errors.ts), the console and the tests that listen for page
 * errors. Once for each kind, not once a frame.
 */
export function tellOnce(error: unknown) {
  const kind = (error instanceof Error && error.stack?.split('\n').filter((line) => /:\d+:\d+/.test(line)).slice(0, CALLS).join()) || String(error);
  if (told.has(kind) || told.size >= MOST_KINDS) return;
  told.add(kind);
  reportError(error);
}

/** Does this each frame, until the function it gives is called. */
export function eachFrame(work: (now: number) => void): () => void {
  let frame = requestAnimationFrame(function next(now) {
    frame = requestAnimationFrame(next); // first: nothing in the work can keep it from coming
    try { work(now); } catch (error) { tellOnce(error); }
  });
  return () => { cancelAnimationFrame(frame); };
}
