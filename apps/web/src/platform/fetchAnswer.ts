import { answered } from './downloads.ts';

/** A server that has said nothing for this long is taken as not there, ms. */
const ANSWER_MS = 15_000;

/**
 * fetch, given up when no answer starts in time; what follows may take as long as it needs. For whatever a flight waits
 * for: the system itself waits over two minutes for a server that is gone (130 s on Android).
 */
export async function fetchAnswer(url: string, init?: RequestInit, ms = ANSWER_MS): Promise<Response> {
  const stop = new AbortController();
  const timer = setTimeout(() => { stop.abort(new Error(`No answer in ${ms / 1000} s: ${url}`)); }, ms);
  try {
    const answer = await fetch(url, { ...init, signal: stop.signal });
    answered(url, answer);
    return answer;
  } finally { clearTimeout(timer); }
}
