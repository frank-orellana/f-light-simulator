// Mission mode runner, 3D objective markers, and free-flight start pillar (extracted from App.vue).
import { computed, ref, type Ref } from 'vue';
import { findAircraft } from '@f-light/core/aircraft';
import type { Vec3 } from '@f-light/core/math';
import { findMission, missionFor } from '@f-light/core/mission/missions';
import { MissionRunner, type MissionSnapshot } from '@f-light/core/mission/runner';
import type { Profile } from '@f-light/core/profile';
import type { FlightSession } from '@f-light/core/session';
import { createStartPillar, type StartPillar } from '../render/lightPillar';
import { createMissionMarkers, type MissionMarkers } from '../render/missionMarkers';
import { t } from '../i18n';
import { status } from '../ui/live';
import type { Renderer, ScreenPoint, View } from '../render/scene';
import type { FlightChoice } from '../ui/StartMenu.vue';

const RACER = 'local';
const START_NEAR = 30; // m

export interface MissionDeps {
  session: FlightSession;
  profile: Ref<Profile>;
  flying: Ref<boolean>;
  previewSlug: () => string;
  view: Ref<View>;
  flown: () => string | undefined;
  getHome: () => ScreenPoint;
  groundAt: (x: number, z: number) => number;
  getRenderer: () => Renderer | undefined;
  hasRace: () => boolean;
  hasTraining: () => boolean;
  signal: (cue: 'gate' | 'missed' | 'lap' | 'best' | 'finish' | 'count' | 'go') => void;
}

export function useMission(deps: MissionDeps) {
  let missionRunner: MissionRunner | null = null;
  let detachMission: (() => void) | null = null;
  /** The next objective drawn in the 3D view (render/missionMarkers.ts), in the current renderer's scene. */
  let missionMarkers: MissionMarkers | null = null;
  /** A pillar of light at the start in free flight, where the arrow at the screen's edge points
   *  while it is out of sight (ui/osd/OsdHomeArrow.vue); not in the way of one who is there. */
  let startPillar: StartPillar | null = null;

  const missionSnapshot = ref<MissionSnapshot | null>(null);
  const inMission = computed(() => !!missionSnapshot.value);
  // Read through the snapshot, so a new mission's run is seen (missionRunner is not reactive).
  const shownMission = computed(() => (missionSnapshot.value ? missionRunner?.mission : undefined));
  const missionId = computed(() => shownMission.value?.id ?? '');
  const missionDone = computed(() => !!missionSnapshot.value && missionSnapshot.value.phase !== 'flying');
  /** Flaps are called for on the levels that teach (mission/flapCalls.ts). */
  const teaches = () => status.assist === 'easy' || status.assist === 'trainer';
  const flapText = computed(() => {
    const call = missionSnapshot.value?.flaps;
    return call && teaches() ? t.mission.flapsBanner(call.degrees, call.full) : undefined;
  });

  function drawMission() {
    const scene = missionRunner ? deps.getRenderer()?.scene : undefined;
    if (missionMarkers && missionMarkers.scene !== scene) {
      missionMarkers.dispose();
      missionMarkers = null;
    }
    if (scene) (missionMarkers ??= createMissionMarkers(scene)).update(missionSnapshot.value, deps.session.aircraft.state.position);
  }

  function drawStart(start: Vec3) {
    const scene = deps.getRenderer()?.scene;
    if (startPillar && startPillar.scene !== scene) {
      startPillar.dispose();
      startPillar = null;
    }
    const shown = deps.flying.value && !deps.previewSlug() && !deps.hasRace() && !missionRunner && !deps.hasTraining()
      && deps.profile.value.osd.show.homeArrow && deps.view.value !== 'ground' && deps.getHome().distance >= START_NEAR;
    if (scene && (shown || startPillar)) (startPillar ??= createStartPillar(scene)).update(shown ? start : null, findAircraft(deps.flown()!)?.scale === 'fullSize');
  }

  function stopMission() {
    detachMission?.();
    detachMission = null;
    missionRunner = null;
    missionSnapshot.value = null;
  }

  /** Starts the chosen mission on the loaded map; false (and no mission) when the choice is not one. */
  function startMission(choice: FlightChoice): boolean {
    const chosen = choice.mode === 'mission' ? findMission(choice.track ?? '') : undefined;
    const aircraft = findAircraft(choice.aircraft), mission = chosen && aircraft ? missionFor(chosen, aircraft, choice.level) : chosen;
    if (!mission || mission.map !== deps.session.map.id) {
      stopMission();
      return false;
    }
    stopMission();
    const { position, heading, agl, speed } = mission.start;
    const ground = deps.groundAt(position[0], position[2]);
    const at: Vec3 = [position[0], ground, position[2]];
    deps.session.startAt = { position: at, heading };
    deps.session.resetTo(at, heading, agl !== undefined || speed !== undefined ? { agl, speed } : undefined);
    const runner = new MissionRunner(mission, deps.session.sim.time, aircraft?.flight);
    detachMission = runner.attach(deps.session.sim, RACER);
    runner.on((e) => {
      const cue = e.type === 'objective' ? 'gate' : e.type === 'complete' ? 'finish'
        : e.type === 'engineFailure' || e.type === 'failed' ? 'missed' : e.type === 'flaps' && teaches() ? 'count' : undefined;
      if (cue) deps.signal(cue);
    });
    missionRunner = runner;
    missionSnapshot.value = runner.snapshot(deps.session.sim.time);
    return true;
  }

  function restartMission() {
    if (!missionRunner) return;
    startMission({ ...deps.profile.value.flight, mode: 'mission', track: missionRunner.mission.id });
  }

  return {
    getRunner: () => missionRunner,
    missionSnapshot,
    inMission,
    shownMission,
    missionId,
    missionDone,
    flapText,
    drawMission,
    drawStart,
    stopMission,
    startMission,
    restartMission,
  };
}
