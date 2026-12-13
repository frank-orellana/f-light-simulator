/** A race time as m:ss.hh (or ss.hh under a minute); a delta with its sign. */
export function raceTime(seconds: number): string {
  const hundredths = Math.max(0, Math.round(seconds * 100));
  const mins = Math.floor(hundredths / 6000);
  const secs = Math.floor((hundredths % 6000) / 100);
  const frac = String(hundredths % 100).padStart(2, '0');
  return mins ? `${mins}:${String(secs).padStart(2, '0')}.${frac}` : `${secs}.${frac}`;
}

export const raceDelta = (seconds: number) => `${seconds < 0 ? '−' : '+'}${raceTime(Math.abs(seconds))}`;
