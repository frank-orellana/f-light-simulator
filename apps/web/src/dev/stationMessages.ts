// What the benchmark station's page (benchStation.ts) and its server (e2e/station.ts) say to each other.

/** What to measure, on the device of this name (or part of it). */
export interface StationJob {
  id: string;
  device: string;
  presets: string[];
  /** Passed on to the benchmark: scenes, map, aircraft, season, layers. */
  query: Record<string, string>;
  /** The copy of the repo it is for, kept with the results (e2e/perfStore.ts). */
  from: { copy: string; branch?: string; note?: string };
}
/** What the page says every few seconds. ready: in full screen and in sight, so it can measure. noGraphics: the browser gives no WebGL. */
export interface Beat { page: string; name: string; browser: string; ready: boolean; noGraphics?: boolean; job?: string; text?: string; done?: boolean; failed?: string[] }
/** version: of the page the station serves now. stop: nobody waits for that job any more. */
export interface Answer { version: string; job?: StationJob; stop?: true }
