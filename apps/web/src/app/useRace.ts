// Race mode runner, ghosts, personal bests, solid gates, and track-builder test tracks (extracted from App.vue).
import { computed, reactive, ref, type Ref } from 'vue';
import { findAircraft } from '@f-light/core/aircraft';
import { DEFAULT_ASSIST, type AssistLevel } from '@f-light/core/assist';
import { readTestTrackHash } from '@f-light/core/editor/testRun';
import { gateSolids } from '@f-light/core/gates';
import { pilotBeside } from '@f-light/core/map';
import type { Quat, Vec3 } from '@f-light/core/math';
import type { Profile } from '@f-light/core/profile';
import { raceKey, recordRaceResult } from '@f-light/core/progress';
import { parseMapObjects, type MapObjects } from '@f-light/core/props';
import { LapRecorder, type Ghost } from '@f-light/core/race/recording';
import { AIRPLANE_RESPAWN_SPEED, RaceRunner, type RaceSnapshot } from '@f-light/core/race/runner';
import { parseTrack } from '@f-light/core/race/track';
import { CRASH_RESET, type FlightSession } from '@f-light/core/session';
import { findTrack, isTestTrack, loadModels, raceAircraft, setTestTrack } from '../platform/courseContent';
import { errorLog } from '../platform/debug';
import { reportAsyncError } from '../platform/errors';
import { loadGhost, saveGhost } from '../platform/ghostStore';
import { track } from '../platform/telemetry';
import { pauseUsageReports } from '../platform/usageChoice';
import type { Renderer } from '../render/scene';
import type { FlightChoice } from '../ui/StartMenu.vue';
import { t } from '../i18n';

export const RACER = 'local';
/** Seconds after a crash in a race before the aircraft is put back past the last gate. */
const RACE_CRASH_DELAY = 2;
// Smooth: no stutter (a 30 fps phone settles too); 30 frames is about a second there.
const RACE_SMOOTH_FRAME = 1 / 20, RACE_SETTLED = 30, RACE_LOAD_MAX = 8;

export interface RaceDeps {
  session: FlightSession;
  profile: Ref<Profile>;
  flown: () => string | undefined;
  flownLevel: () => AssistLevel;
  welcomeUp: Ref<boolean>;
  getRenderer: () => Renderer | undefined;
  groundAt: (x: number, z: number) => number;
  clearMovedByReset: () => void;
  signal: (cue: 'gate' | 'missed' | 'lap' | 'best' | 'finish' | 'count' | 'go') => void;
  save: () => void;
  fly: (choice: FlightChoice) => Promise<void>;
}

export function useRace(deps: RaceDeps) {
  let raceRunner: RaceRunner | null = null;
  let raceGhost: Ghost | undefined;
  let testMap: MapObjects | undefined;
  let raceSmooth = 0, raceLoadTime = 0;

  const raceSnapshot = ref<RaceSnapshot | null>(null);
  const raceDone = computed(() => raceSnapshot.value?.phase === 'finished');
  const inRace = computed(() => !!raceSnapshot.value);
  const raceNow = () => raceSnapshot.value;
  const raceLoading = ref(false);
  /** In a race, where a crash puts the aircraft back (for the crash message). */
  const raceCrash = computed(() => (raceSnapshot.value ? raceRunner?.track.crash : undefined));
  const raceName = computed(() => {
    const id = raceRunner?.track.id ?? '';
    return t.raceTracks[id as keyof typeof t.raceTracks]?.name ?? id;
  });
  /** The flight mode this race is flown in, from its start: changing it starts the race again. */
  const raceLevel = ref<AssistLevel>(DEFAULT_ASSIST);
  /** This race's bests are kept per track, aircraft and flight mode (progress raceKey). */
  const raceRecordKey = () => raceKey(raceRunner?.track.id ?? '', deps.flown() ?? '', raceLevel.value);
  /** The stored personal bests for what is flown now (the HUD's PB). */
  const racePb = computed(() => {
    void raceSnapshot.value; // again as the race goes on (a new best, another flight mode)
    return raceRunner ? deps.profile.value.progress.races?.[raceRecordKey()] : undefined;
  });
  /** What this run beat, for the results. */
  const raceNewBest = reactive({ lap: false, time: false });
  /** The lap being flown, recorded; the personal best lap's ghost, flown against. */
  const lapRecorder = new LapRecorder();
  const ghostAt = { position: [0, 0, 0] as Vec3, orientation: [0, 0, 0, 1] as Quat };
  /** This run's misses and crashes, for telemetry; reported: its end was sent. */
  const raceRun = { missed: 0, crashes: 0, reported: true };

  function settleRace(elapsed: number) {
    raceLoadTime += elapsed;
    raceSmooth = elapsed < RACE_SMOOTH_FRAME ? raceSmooth + 1 : 0;
    if (raceSmooth >= RACE_SETTLED || raceLoadTime >= RACE_LOAD_MAX) raceLoading.value = false;
  }

  /** Keeps a counted lap or a finished race in the personal bests (not in practice): whether the lap is a new best. */
  function recordRace(result: { lap?: number; time?: number }): boolean {
    if (!raceRunner || raceRunner.track.format === 'practice' || !deps.flown()) return false;
    if (isTestTrack(raceRunner.track.id)) return false; // tried from the track builder: not a result
    const res = recordRaceResult(deps.profile.value.progress, raceRecordKey(), result);
    if (!res.newLap && !res.newTime) return false;
    raceNewBest.lap ||= res.newLap;
    raceNewBest.time ||= res.newTime;
    deps.profile.value.progress = res.progress;
    deps.save();
    return res.newLap;
  }

  /** A lap ended: its recording becomes the ghost when it is a new personal best. */
  function endLap(lapTime: number) {
    const lap = raceRunner!.laps(RACER).at(-1)!;
    const { position, orientation } = deps.session.aircraft.state;
    const ghost = lapRecorder.finishLap(lap.time - lap.penalty, lap.time, position, orientation);
    if (!lap.void && recordRace({ lap: lapTime }) && ghost) {
      raceGhost = ghost;
      saveGhost(raceRecordKey(), ghost);
    }
  }

  function raceSolids() {
    const tSpec = raceRunner?.track;
    const solid = !!tSpec?.solidGates && deps.flownLevel() !== 'easy';
    deps.session.setSolids(solid ? tSpec.gates.flatMap((g) => gateSolids(g, deps.groundAt(g.position[0], g.position[2]))) : []);
  }

  const raceFacts = (runner: RaceRunner) => ({
    track: runner.track.id, aircraft: deps.flown() ?? '', assist: raceLevel.value, format: runner.track.format,
  });

  function reportRaceStart(runner: RaceRunner) {
    raceRun.missed = raceRun.crashes = 0;
    raceRun.reported = false;
    track({ type: 'race_start', ...raceFacts(runner) });
  }

  /** The run ends: finished, or left or restarted while racing (not on the grid or in the countdown). */
  function reportRaceEnd(finished: boolean) {
    const runner = raceRunner;
    if (!runner || raceRun.reported) return;
    raceRun.reported = true;
    if (!finished && runner.snapshot(RACER, deps.session.sim.time).phase !== 'racing') return;
    track({
      type: 'race_finish', ...raceFacts(runner), finished, laps: runner.laps(RACER).length,
      seconds: finished ? runner.result(RACER) : undefined, bestLap: runner.bestLap(RACER)?.time,
      missed: raceRun.missed, crashes: raceRun.crashes,
    });
  }

  function stopRace() {
    reportRaceEnd(false);
    raceRunner = null;
    deps.session.setSolids([]);
    raceGhost = undefined;
    const renderer = deps.getRenderer();
    renderer?.setGhost(null);
    raceSnapshot.value = null;
    raceLoading.value = false;
    deps.session.respawn = undefined;
    deps.session.crashDelay = CRASH_RESET;
    renderer?.setRace(null);
  }

  /** The pilot's start slot, by its place in the track's list: the guide starts there. */
  const raceStartSlot = (runner: RaceRunner) => runner.track.slots.indexOf(runner.slotOf(RACER));

  /** Puts the aircraft on its slot, with the race's clock where it is. */
  function toGrid(runner: RaceRunner) {
    raceLevel.value = deps.flownLevel();
    raceSolids();
    const slot = runner.slotOf(RACER);
    const pilot = slot.pilot ?? pilotBeside(slot.position, slot.heading);
    deps.session.startAt = { position: slot.position, heading: slot.heading, pilot };
    const { at, heading, spawn } = runner.respawnPose(RACER, deps.groundAt);
    deps.session.resetTo(at, heading, spawn);
    deps.getRenderer()?.setPilot(pilot);
    runner.place(RACER, deps.session.aircraft.state.position, deps.session.sim.time);
    deps.clearMovedByReset();
    raceNewBest.lap = raceNewBest.time = false;
    lapRecorder.clear();
    raceGhost = loadGhost(raceRecordKey());
    raceSnapshot.value = runner.snapshot(RACER, deps.session.sim.time);
    if (raceSnapshot.value.countdown) deps.signal('count');
  }

  /** Starts the chosen race on the loaded map; false (and no race) when the choice is not one. */
  function startRace(choice: FlightChoice): boolean {
    const tSpec = choice.mode === 'race' ? findTrack(choice.track ?? '') : undefined;
    if (!tSpec || tSpec.map !== deps.session.map.id) {
      stopRace();
      return false;
    }
    reportRaceEnd(false); // a race flown before this one
    const runner = new RaceRunner(tSpec);
    runner.addPilot(RACER);
    runner.on((e) => {
      if (e.id !== RACER) return;
      const cue = e.type === 'gate' ? 'gate' : e.type === 'missed' ? 'missed' : e.type === 'go' ? 'go'
        : e.type === 'finish' ? 'finish' : e.type === 'lap' ? (e.best && e.lap! > 1 ? 'best' : 'lap') : undefined;
      if (cue) deps.signal(cue);
      if (e.type === 'lap') endLap(e.lapTime!);
      if (e.type === 'finish') {
        recordRace({ time: runner.result(RACER) });
        reportRaceEnd(true);
      }
      if (e.type === 'missed') raceRun.missed++;
    });
    raceRunner = runner;
    deps.session.crashDelay = RACE_CRASH_DELAY;
    deps.session.respawn = () => {
      raceRun.crashes++;
      if (tSpec.crash === 'restart') runner.restart(RACER, deps.session.sim.time);
      const airplane = findAircraft(deps.flown() ?? '')?.category === 'airplane';
      return runner.respawnPose(RACER, deps.groundAt, airplane ? AIRPLANE_RESPAWN_SPEED : undefined);
    };
    deps.getRenderer()?.setRace(tSpec, raceStartSlot(runner));
    raceLoading.value = true;
    raceSmooth = raceLoadTime = 0;
    runner.start(deps.session.sim.time);
    toGrid(runner);
    reportRaceStart(runner);
    return true;
  }

  async function flyTestTrack(): Promise<boolean> {
    const json = import.meta.env.DEV ? readTestTrackHash(location.hash) : null;
    if (!json) return false;
    let test;
    try {
      const { scenery, testMap: layer } = json as Partial<Record<'scenery' | 'testMap', { objects?: { kind: string }[] }>>;
      await loadModels([scenery, layer].flatMap((l) => l?.objects?.map((o) => o.kind) ?? []));
      test = parseTrack(json);
      testMap = layer ? parseMapObjects(layer) : undefined;
      if (testMap && testMap.map !== test.map) return false;
    } catch (e) {
      errorLog('test track', e);
      return false;
    }
    const flight = deps.profile.value.flight;
    const allowed = raceAircraft(test);
    const aircraft = allowed.some((a) => a.id === flight.aircraft) ? flight.aircraft : allowed[0]?.id;
    if (!aircraft) return false;
    // An airplane starting in the air needs flying speed.
    if (findAircraft(aircraft)?.category === 'airplane') {
      test = { ...test, slots: test.slots.map((s) => (s.agl && !s.speed ? { ...s, speed: AIRPLANE_RESPAWN_SPEED } : s)) };
    }
    setTestTrack(test);
    pauseUsageReports();
    deps.welcomeUp.value = false;
    await deps.fly({ ...flight, mode: 'race', track: test.id, map: test.map, aircraft });
    return true;
  }

  const onHashChange = () => { flyTestTrack().catch(reportAsyncError); };

  /** Restart race (Reset, the menu, Race again): back to the slot, the countdown again. */
  function restartRace() {
    if (!raceRunner) return;
    reportRaceEnd(false);
    raceRunner.restart(RACER, deps.session.sim.time);
    toGrid(raceRunner);
    reportRaceStart(raceRunner);
  }

  return {
    getRunner: () => raceRunner,
    getGhost: () => raceGhost,
    setGhost: (g: Ghost | undefined) => { raceGhost = g; },
    getTestMap: () => testMap,
    raceSnapshot,
    raceDone,
    inRace,
    raceNow,
    raceLoading,
    settleRace,
    raceCrash,
    raceName,
    raceLevel,
    racePb,
    raceNewBest,
    lapRecorder,
    ghostAt,
    raceSolids,
    raceStartSlot,
    reportRaceEnd,
    stopRace,
    startRace,
    flyTestTrack,
    onHashChange,
    restartRace,
  };
}
