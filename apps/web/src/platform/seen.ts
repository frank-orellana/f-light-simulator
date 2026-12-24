/** Calls back once the page has been seen for ms in one go: hidden, it starts again. Returns what stops it. */
export function afterSeen(ms: number, call: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', change);
  };
  const change = () => {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(() => { stop(); call(); }, ms);
  };
  document.addEventListener('visibilitychange', change);
  change();
  return stop;
}
