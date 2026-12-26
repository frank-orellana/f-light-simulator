import type { AllowRequest } from '../src/http.ts';

/** At most this many requests a minute per IP. The IP is only a key in memory, gone within the minute: never stored or logged. */
export function perMinute(most: number, now: () => number = Date.now): AllowRequest {
  let counts = new Map<string, number>(), minute = 0;
  return async (req) => {
    const m = Math.floor(now() / 60_000);
    if (m !== minute) { minute = m; counts = new Map(); }
    const ip = req.headers.get('cf-connecting-ip') ?? 'unknown', n = (counts.get(ip) ?? 0) + 1;
    counts.set(ip, n);
    return n <= most;
  };
}
