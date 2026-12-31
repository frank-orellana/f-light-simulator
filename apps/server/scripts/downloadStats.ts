// The tables of pnpm stats about downloads (stats.ts): from the events of the game to rows, nothing read or printed.
import type { Downloads } from '@f-light/core/downloads';
import type { TelemetryEvent } from '@f-light/core/telemetry';

type Load = Extract<TelemetryEvent, { type: 'download' }>;
type Flight = Extract<TelemetryEvent, { type: 'performance' }>;
/** build: where it runs (runtime.ts); version: the game's. */
export interface Sent<E> { build: string; version: string; event: E }

const MB = 1e6;
const bytesOf = (d: Downloads) => Object.values(d.kinds).reduce((sum, k) => sum + k.bytes, 0);
const filesOf = (d: Downloads) => Object.values(d.kinds).reduce((sum, k) => sum + k.files, 0);
const digits = (v: number) => v.toFixed(v < 10 ? 1 : 0);

/** "4.2 / 9.8": the middle one, and where the highest tenth begins. */
function spread(values: number[]): string {
  const sorted = [...values].sort((a, b) => a - b), last = sorted.length - 1;
  return sorted.length ? `${digits(sorted[Math.floor(last / 2)])} / ${digits(sorted[Math.floor(sorted.length * 0.9)])}` : '-';
}

function grouped<T>(all: readonly T[], keyOf: (one: T) => string[]): { key: string[]; of: T[] }[] {
  const groups = new Map<string, { key: string[]; of: T[] }>();
  for (const one of all) {
    const key = keyOf(one), name = key.join('|');
    let group = groups.get(name);
    if (!group) groups.set(name, group = { key, of: [] });
    group.of.push(one);
  }
  return [...groups.values()];
}

/** Whether what the menu or the map needed had to come: again: this page had flown the map; kept: most files were here from before. */
function kindOfLoad({ until, first, downloads }: Load): string {
  if (until === 'menu') return first ? 'first visit' : 'later visit';
  if (!first) return 'again';
  return (downloads.cached?.files ?? 0) > filesOf(downloads) ? 'kept' : 'new';
}

const trouble = (all: readonly Downloads[]) => {
  const sum = (count: 'failed' | 'retried' | 'missing' | 'unsized') => all.reduce((n, d) => n + (d[count] ?? 0), 0);
  return { failed: sum('failed'), 'tried again': sum('retried'), 'not there': sum('missing'), 'size hidden': sum('unsized') };
};
/** Only where enough came to tell. */
const speeds = (all: readonly Downloads[]) => all.filter((d) => d.seconds >= 0.2 && bytesOf(d) > MB / 10).map((d) => bytesOf(d) / MB / d.seconds);

/** Until the menu shows, or a map can be flown: "median / slowest tenth" of each. */
export function loadRows(sent: readonly Sent<Load>[], until: Load['until']) {
  return grouped(sent.filter(({ event }) => event.until === until),
    ({ build, version, event }) => [build, version, event.map ?? '-', kindOfLoad(event)]).map(({ key: [build, version, map, load], of }) => {
    const all = of.map(({ event }) => event.downloads);
    return {
      build, ...(until === 'map' && { map }), load, loads: of.length, seconds: spread(of.map(({ event }) => event.seconds)),
      MB: spread(all.map((d) => bytesOf(d) / MB)), 'MB kept': spread(all.map((d) => (d.cached?.bytes ?? 0) / MB)), 'MB/s': spread(speeds(all)),
      'first byte ms': spread(all.flatMap((d) => d.firstByte ?? [])), ...trouble(all), version,
    };
  }).sort((a, b) => b.loads - a.loads);
}

/** What streams in while flying. MB for later: the rest of the map, to fly it offline. */
export function flightRows(sent: readonly Sent<Flight>[]) {
  return grouped(sent.filter(({ event }) => event.downloads), ({ build, version, event }) => [build, version, event.map ?? '?']).map(({ key: [build, version, map], of }) => {
    const all = of.map(({ event }) => event.downloads!), minutes = of.reduce((sum, { event }) => sum + event.seconds, 0) / 60;
    const later = all.reduce((sum, d) => sum + (d.kinds.later?.bytes ?? 0), 0), came = all.reduce((sum, d) => sum + bytesOf(d), 0) - later;
    return {
      build, map, reports: of.length, minutes: Math.round(minutes), 'MB a minute': digits(came / MB / minutes),
      'kept MB a minute': digits(all.reduce((sum, d) => sum + (d.cached?.bytes ?? 0), 0) / MB / minutes), 'MB for later': digits(later / MB),
      'MB/s': spread(speeds(all)), ...trouble(all), version,
    };
  }).sort((a, b) => b.minutes - a.minutes);
}

/** Which kind of file the MB are, on average for one load or flight. */
export function kindRows(loads: readonly Sent<Load>[], flights: readonly Sent<Flight>[]) {
  const all = [
    ...loads.map(({ event }) => ({ what: `${event.map ? `map ${event.map}` : 'menu'}, ${kindOfLoad(event)}`, downloads: event.downloads })),
    ...flights.flatMap(({ event }) => (event.downloads ? [{ what: `flight ${event.map ?? '?'}`, downloads: event.downloads }] : [])),
  ];
  return grouped(all, ({ what }) => [what]).sort((a, b) => a.key[0].localeCompare(b.key[0])).flatMap(({ key: [what], of }) => {
    const total = of.reduce((sum, { downloads }) => sum + bytesOf(downloads), 0);
    const kinds = grouped(of.flatMap(({ downloads }) => Object.entries(downloads.kinds)), ([kind]) => [kind]);
    return kinds.map(({ key: [kind], of: sums }) => {
      const bytes = sums.reduce((n, [, sum]) => n + sum.bytes, 0);
      return {
        what, kind, bytes, MB: (bytes / MB / of.length).toFixed(2), files: digits(sums.reduce((n, [, sum]) => n + sum.files, 0) / of.length),
        share: total ? `${Math.round(bytes / total * 100)}%` : '-',
      };
    }).sort((a, b) => b.bytes - a.bytes).map(({ bytes: _, ...row }) => row);
  });
}
