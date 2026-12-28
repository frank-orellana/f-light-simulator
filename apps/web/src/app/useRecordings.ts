// Flight recordings, replay stepping, and bug-report snapshot wiring (extracted from App.vue).
import { ref, shallowRef, type ComputedRef, type Ref } from 'vue';
import { findAircraft } from '@f-light/core/aircraft';
import { cutRecording, recordedAt, recordingGhost, recordingSpan, type FlightRecording } from '@f-light/core/flightRecording';
import { findMap } from '@f-light/core/maps';
import type { Profile } from '@f-light/core/profile';
import { ghostPose, type Ghost } from '@f-light/core/race/recording';
import type { RaceSnapshot } from '@f-light/core/race/runner';
import type { MissionSnapshot } from '@f-light/core/mission/runner';
import type { FlightSession } from '@f-light/core/session';
import { presetOf } from '@f-light/core/settings';
import type { TrainingSnapshot } from '@f-light/core/training';
import { createFlightRecordings, downloadRecording } from '../dev/flightRecordings';
import type { ConnectedPad } from '../input/gamepad';
import type { AccountUser } from '../platform/account';
import { bugSources } from '../platform/bugReport';
import { FLIGHT_LOG } from '../platform/devFeatures';
import { reportAsyncError } from '../platform/errors';
import type { PlaceCatalog } from '../platform/places';
import { browserSummary } from '../platform/telemetry';
import type { Renderer, View } from '../render/scene';
import { controls, raw, status } from '../ui/live';
import type { FlightChoice } from '../ui/StartMenu.vue';
import { t } from '../i18n';

const FAILED_MS = 8000;

export interface RecordingsDeps {
  benchOn: boolean;
  session: FlightSession;
  profile: Ref<Profile>;
  flown: () => string | undefined;
  view: Ref<View>;
  speed: Ref<number>;
  flying: Ref<boolean>;
  clearHint: () => void;
  pad: Ref<ConnectedPad | undefined>;
  pads: ComputedRef<readonly { id: string }[]>;
  mapping: ComputedRef<unknown>;
  inVr: Ref<boolean>;
  settingsOpen: Ref<boolean>;
  settingsTab: () => string;
  calibrating: Ref<boolean>;
  editingLayout: Ref<boolean>;
  startMenuUp: ComputedRef<boolean>;
  graphicsFailed: Ref<boolean>;
  accountUser: Ref<AccountUser | null>;
  trainingSnapshot: ComputedRef<TrainingSnapshot | null>;
  raceSnapshot: ComputedRef<RaceSnapshot | null>;
  missionSnapshot: ComputedRef<MissionSnapshot | null>;
  getRecentFps: () => readonly number[];
  getRenderer: () => Renderer | undefined;
  getPlaces: () => PlaceCatalog | undefined;
  showHint: (text: string, ms?: number) => void;
  fly: (choice: FlightChoice) => Promise<void>;
  reset: () => void;
}

export function useRecordings(deps: RecordingsDeps) {
  /** The last minutes flown, kept for bug reports: only where the build has the flight log (devFeatures.ts). */
  const recordings = FLIGHT_LOG && !deps.benchOn ? createFlightRecordings() : undefined;
  /** A saved flight being played: the aircraft goes where it went, seen from any view, and nothing is flown. */
  const replay = shallowRef<{ recording: FlightRecording; path: Ghost }>();
  /** The moment shown and the piece chosen, on the recording's clock (ui/FlightReplay.vue). */
  const replayAt = ref(0), replayFrom = ref(0), replayTo = ref(0), replaying = ref(false);

  function recordingMeta(): FlightRecording['meta'] {
    const { graphics, wind, flight } = deps.profile.value;
    return {
      build: __APP_VERSION__, stage: import.meta.env.MODE, system: browserSummary(), saved: new Date().toISOString(),
      map: deps.session.map.id, aircraft: deps.flown() ?? '', mode: flight.mode, course: flight.track ?? flight.tutorial ?? '', view: deps.view.value,
      controller: deps.pad.value?.key ?? '', assist: deps.session.assist, wind, restartInPlace: deps.session.restartInPlace,
      graphics: presetOf(graphics), scenery: graphics.scenery, shadows: graphics.shadows,
    };
  }

  /** The app could not write the file: said, as the flight is lost otherwise. */
  function notSaved(e: unknown): undefined {
    deps.showHint(t.fileNotSaved, FAILED_MS);
    reportAsyncError(e);
  }

  async function saveRecording() {
    const saved = await recordings!.save(recordingMeta()).catch(notSaved);
    if (saved !== undefined) deps.showHint(saved ? t.recording.saved : t.recording.none, 2500);
  }

  /** How the game is doing, for a bug report. */
  bugSources({
    info() {
      const { position, orientation, velocity, onGround, crashed } = deps.session.aircraft.state;
      const p = deps.pad.value;
      const { flight, graphics } = deps.profile.value;
      const round = (v: readonly number[]) => v.map((n) => Math.round(n * 1000) / 1000);
      const lesson = deps.trainingSnapshot.value;
      return {
        screen: deps.inVr.value ? 'vr' : deps.settingsOpen.value ? `settings, ${deps.settingsTab()}` : deps.calibrating.value ? 'controller setup' : deps.editingLayout.value ? 'layout' : deps.startMenuUp.value ? 'menu' : 'flight',
        map: deps.session.map.id, aircraft: deps.flown(), view: deps.view.value, speed: deps.speed.value, choice: flight,
        position: round(position), orientation: round(orientation), velocity: round(velocity), onGround, crashed, flightTime: Math.round(deps.session.sim.time),
        status: { ...status }, controls: { ...controls }, lesson: lesson && { id: lesson.tutorialId, phase: lesson.phase, step: lesson.stepIndex },
        race: deps.raceSnapshot.value, mission: deps.missionSnapshot.value,
        controller: p && { id: p.id, key: p.key, axes: p.axes, raw: round(raw.value), mapping: deps.mapping.value }, controllers: deps.pads.value.map(({ id }) => id),
        preset: presetOf(graphics), fps: deps.getRecentFps().slice(-20).map(Math.round), drawn: deps.getRenderer()?.info(), graphicsFailed: deps.graphicsFailed.value,
      };
    },
    account: () => deps.accountUser.value?.id,
    settings: () => ({ ...deps.profile.value, progress: undefined, controllers: Object.keys(deps.profile.value.controllers) }),
    flight: recordings && { meta: recordingMeta, piece: recordings.piece },
  });

  /** Plays a saved flight where it was made, with its aircraft. */
  async function openRecording() {
    const recording = await recordings!.pick();
    const map = String(recording?.meta.map), aircraft = String(recording?.meta.aircraft);
    const known = findMap(map).id === map || (await deps.getPlaces()?.all)?.some((p) => p.slug === map);
    if (!recording || !known || !findAircraft(aircraft)?.flight) return deps.showHint(t.recording.unreadable, FAILED_MS);
    deps.clearHint();
    await deps.fly({ ...deps.profile.value.flight, mode: 'freeflight', map, aircraft, track: undefined, tutorial: undefined });
    const path = recordingGhost(recording);
    if (!deps.flying.value || !path) return;
    [replayFrom.value, replayTo.value] = recordingSpan(recording);
    replayAt.value = replayFrom.value;
    replay.value = { recording, path };
    replaying.value = true;
  }

  /** Moves the aircraft to the moment shown, and on by dt seconds while playing. */
  function stepReplay(dt: number) {
    const { recording, path } = replay.value!, s = deps.session.aircraft.state;
    if (replaying.value) {
      replayAt.value = Math.min(replayTo.value, replayAt.value + dt);
      if (replayAt.value >= replayTo.value) replaying.value = false;
    }
    ghostPose(path, replayAt.value - recordingSpan(recording)[0], s.position, s.orientation);
    const { velocity, sticks } = recordedAt(recording, replayAt.value);
    s.velocity = velocity;
    s.onGround = s.crashed = false;
    Object.assign(controls, sticks);
  }

  function saveReplay() {
    const { recording } = replay.value!, [start, end] = recordingSpan(recording), from = replayFrom.value;
    downloadRecording(cutRecording(recording, from, replayTo.value), from > start || replayTo.value < end ? from - start : undefined)
      .then(() => deps.showHint(t.recording.saved, 2500), notSaved);
  }

  function closeReplay() {
    replay.value = undefined;
    deps.reset();
  }

  const recordingKey = (e: KeyboardEvent) => {
    if (e.code !== 'F8' || e.repeat) return;
    e.preventDefault();
    saveRecording().catch(reportAsyncError);
  };

  return {
    recordings,
    replay,
    replayAt,
    replayFrom,
    replayTo,
    replaying,
    saveRecording,
    openRecording,
    stepReplay,
    saveReplay,
    closeReplay,
    recordingKey,
  };
}
