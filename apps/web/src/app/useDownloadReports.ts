// How long, and how many MB, until the player can go on: one event once the menu shows and one for each flight
// that starts (core telemetry.ts, download). What streams in during a flight goes with its frame rates (useFrameTelemetry).
import { watch } from 'vue';
import { countArrived, downloads } from '../platform/downloads';
import { browserSummary, newInstall, track } from '../platform/telemetry';

export interface DownloadReportDeps {
  /** The flight is up: nothing of it loads any more under a loading screen. */
  up: () => boolean;
  map: () => string;
}

export function useDownloadReports({ up, map }: DownloadReportDeps) {
  let askedAt: number | undefined;
  const loaded = new Set<string>(); // maps flown since the page opened

  function report(until: 'menu' | 'map', from: number, first: boolean, of?: string) {
    countArrived();
    const seconds = Number(((performance.now() - from) / 1000).toFixed(1));
    track({ type: 'download', until, first, seconds, map: of, downloads: downloads.take(), browser: browserSummary() });
  }

  watch(up, (now) => {
    if (!now || askedAt === undefined) return;
    report('map', askedAt, !loaded.has(map()), map());
    loaded.add(map());
    askedAt = undefined;
  });

  return {
    menuShows: () => report('menu', 0, newInstall),
    /** Fly was pressed. */
    flightAsked: () => { askedAt = performance.now(); },
    /** It does not start after all. */
    flightDropped: () => { askedAt = undefined; },
  };
}
