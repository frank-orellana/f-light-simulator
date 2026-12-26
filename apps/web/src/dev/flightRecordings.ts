// The last minutes flown, for bug reports (core flightRecording.ts): dev, and previews built with the flight log, keep
// them, F8 or the start menu's buttons save them as a file, and such a file is played again (App.vue, replay).
import { FlightRecorder, type FlightPiece, parseFlightRecording, RECORDING_STRIDE, type FlightRecording } from '@f-light/core/flightRecording';
import type { Controls } from '@f-light/core/input';
import type { FlightSession } from '@f-light/core/session';
import { saveFile } from '../platform/androidApp';

export interface FlightRecordings {
  /** Every frame that flies. What was kept is let go when the aircraft or the map changes. */
  sample(session: FlightSession, controls: Controls, aircraft: string | undefined): void;
  /** Saves what is kept as a file, with the downloads; false: nothing flown yet. Rejects when it could not. */
  save(meta: FlightRecording['meta']): Promise<boolean>;
  /** For a bug report (platform/bugReport.ts): what was flown since the last piece. */
  piece(last?: FlightPiece): FlightPiece;
  /** Asks for a file: the recording in it, or undefined when it holds none. Never comes back if none is picked. */
  pick(): Promise<FlightRecording | undefined>;
}

/** Saves a recording with the downloads; at: seconds into the flight, for a piece of one. */
export function downloadRecording(recording: FlightRecording, at?: number) {
  const { meta } = recording;
  return saveFile(`flight-${meta.map}-${meta.aircraft}-${String(meta.saved).slice(0, 19).replace(/\D+/g, '-')}${at === undefined ? '' : `-from-${Math.round(at)}s`}.json`, JSON.stringify(recording));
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
    async save(meta) {
      const recording = recorder.recording(meta);
      if (!recording.samples.length) return false;
      await downloadRecording(recording);
      return true;
    },
    piece: (last) => recorder.piece(last),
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
