// The last minutes flown, for bug reports (core flightRecording.ts): dev and preview builds keep
// them, F8 or the start menu's buttons save them as a file, and such a file flies again as a ghost.
import { FlightRecorder, parseFlightRecording, recordingGhost, type FlightRecording } from '@f-light/core/flightRecording';
import type { Controls } from '@f-light/core/input';
import type { Ghost } from '@f-light/core/race/recording';
import type { FlightSession } from '@f-light/core/session';

export interface FlightRecordings {
  /** Every frame that flies. What was kept is let go when the aircraft or the map changes. */
  sample(session: FlightSession, controls: Controls, aircraft: string | undefined): void;
  /** Saves what is kept as a file through the browser's download; false: nothing flown yet. */
  save(meta: FlightRecording['meta']): boolean;
  /** Asks for a file: the recording in it as a ghost, or undefined when it holds none. Never comes back if none is picked. */
  pick(): Promise<{ meta: FlightRecording['meta']; ghost: Ghost } | undefined>;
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
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(recording)], { type: 'application/json' }));
      link.download = `flight-${meta.map}-${meta.aircraft}-${String(meta.saved).slice(0, 19).replace(/\D+/g, '-')}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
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
        const recording = parseFlightRecording(JSON.parse(text ?? '')), ghost = recording && recordingGhost(recording);
        return ghost && { meta: recording.meta, ghost };
      } catch {
        return undefined; // not JSON
      }
    },
  };
}
