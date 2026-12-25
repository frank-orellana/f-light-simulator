// The last minutes flown, for bug reports (core flightRecording.ts): dev, and previews built with the flight log, keep
// them, F8 or the start menu's buttons save them as a file, and such a file is played again (App.vue, replay).
import { FlightRecorder, parseFlightRecording, RECORDING_STRIDE, type FlightRecording } from '@f-light/core/flightRecording';
import type { Controls } from '@f-light/core/input';
import type { FlightSession } from '@f-light/core/session';

export interface FlightRecordings {
  /** Every frame that flies. What was kept is let go when the aircraft or the map changes. */
  sample(session: FlightSession, controls: Controls, aircraft: string | undefined): void;
  /** Saves what is kept as a file through the browser's download; false: nothing flown yet. */
  save(meta: FlightRecording['meta']): boolean;
  /** Asks for a file: the recording in it, or undefined when it holds none. Never comes back if none is picked. */
  pick(): Promise<FlightRecording | undefined>;
}

/** Gives a recording to the browser to download; at: seconds into the flight, for a piece of one. */
export function downloadRecording(recording: FlightRecording, at?: number) {
  const { meta } = recording, link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(recording)], { type: 'application/json' }));
  link.download = `flight-${meta.map}-${meta.aircraft}-${String(meta.saved).slice(0, 19).replace(/\D+/g, '-')}${at === undefined ? '' : `-from-${Math.round(at)}s`}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function createFlightRecordings(): FlightRecordings {
  const recorder = new FlightRecorder();
  let flown = '';
  return {
    sample(session, controls, aircraft) {
      const now = `${session.map.id} ${aircraft}`;
      if (now !== flown) recorder.clear();
      flown = now;
      recorder.sample(session.sim.time, session, controls);
    },
    save(meta) {
      const recording = recorder.recording(meta);
      if (!recording.samples.length) return false;
      downloadRecording(recording);
      return true;
    },
    async pick() {
      const text = await new Promise<string | undefined>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'application/json,.json';
        input.onchange = () => resolve(input.files?.[0]?.text().catch(() => undefined));
        input.click();
      });
      try {
        const recording = parseFlightRecording(JSON.parse(text ?? ''));
        return recording && recording.samples.length >= 2 * RECORDING_STRIDE ? recording : undefined;
      } catch {
        return undefined; // not JSON
      }
    },
  };
}
