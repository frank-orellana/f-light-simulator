// WebXR session lifecycle, VR guide, VR menu, VR cards, and remote cues/haptics (extracted from App.vue).
import { ref, watch, type ComputedRef, type Ref } from 'vue';
import { AUX_CONTROLS, CONTROL_NAMES, sticksFor, toStick, type AuxName, type ControlName, type Controls, type InputName } from '@f-light/core/input';
import { inUnits, osdClock } from '@f-light/core/instruments';
import type { Profile } from '@f-light/core/profile';
import { presetOf, type GraphicsSettings, type OsdSettings } from '@f-light/core/settings';
import type { RaceRunner, RaceSnapshot } from '@f-light/core/race/runner';
import type { TrainingSnapshot } from '@f-light/core/training';
import type { AchievementSpec } from '@f-light/core/achievements';
import type { AircraftCategory } from '@f-light/core/aircraft';
import type { ConnectedPad } from '../input/gamepad';
import type { createInputs } from '../input/sources';
import { createXrRemotes, xrRemotes } from '../input/xrRemotes';
import { canEnterVr, enterVr } from '../render/xr';
import type { VrCard, VrLine, VrRemoteCue } from '../render/xrPanels';
import type { RemoteHand, RemotePart } from '../render/xrRemotesDrawing';
import type { VrRadio } from '../render/xrRadio';
import { nextView, type Renderer, type View } from '../render/scene';
import { createDroneFrames } from '../ui/osd/droneFrame';
import { flightRows } from '../ui/osd/flightRows';
import { raceDelta, raceTime } from '../ui/raceTime';
import { achievementLabel } from '../ui/achievementLabel';
import { trainingCopy, type TrainingInputKind } from '../ui/trainingCopy';
import { controls, status } from '../ui/live';
import { reportError } from '../platform/telemetry';
import { describeError, reportAsyncError } from '../platform/errors';
import { isHeadset } from '../platform/device';
import { VR } from '../platform/devFeatures';
import type { PowerNow } from '@f-light/core/power';
import { t } from '../i18n';

// In VR (render/xrPanels.ts) the page is not seen: the flight readouts and an alert on a board
// below the view, a lesson's step or a race's clock on a card beside them, and a menu over the
// paused flight (the Menu control opens and closes it, as on the flat screen) or a finished
// lesson or race. Either stick up and down picks; a remote's trigger, or the stick pushed
// right, chooses. The first time in VR (and from the pause menu) the remotes' guide shows,
// the flight held, till a trigger is pulled.
export type VrItem = 'resume' | 'reset' | 'retryStep' | 'skipStep' | 'stickHelp' | 'view' | 'resetView' | 'boards' | 'guide' | 'leave' | 'next' | 'replay' | 'again';

/** What the guide names on the remotes: the flying controls, then every other action the setup binds. */
const XR_GUIDE_INPUTS: InputName[] = [...CONTROL_NAMES, ...(Object.keys(AUX_CONTROLS) as AuxName[])];
/** Each part of a remote by its xr-standard channel (axes 2 and 3 the stick; buttons from 4: trigger, grip, -, stick press, X/A, Y/B; the Quest's Menu 16). */
const XR_PARTS: Record<number, RemotePart> = { 2: 'stick', 3: 'stick', 4: 'trigger', 5: 'grip', 7: 'stick', 8: 'low', 9: 'high', 16: 'system' };
const XR_STICK_X = 2, XR_STICK_Y = 3, XR_TRIGGER = 4;
/** A controller connected with no setup is silent in VR, its prompt on the page unseen: said on the readouts this long, s. */
const VR_PAD_TIP_SECONDS = 12;
/** The stick held up or down moves the pick once, then again this often, ms. */
const VR_REPEAT = 350;
/** A lesson's card on its board: its step as TrainingHud.vue shows it, or its result. */
/** What the lesson just finished unlocked, shown for a moment over its result. */
const VR_NEWS_MS = 7000;
/** GO stays up this long after a race's countdown, s of race clock (RaceHud.vue's moment). */
const VR_GO = 0.9;
const RACER = 'local';
const FAILED_MS = 8000;
/** A headset that has not ended its session by then, with the GPU gone, is not waited for. */
const DROP_MS = 2000;

export interface VrSessionDeps {
  profile: Ref<Profile>;
  debug: boolean;
  flying: Ref<boolean>;
  view: Ref<View>;
  hint: ComputedRef<string>;
  /** A mission's call for flaps (useMission). */
  flapText: ComputedRef<string | undefined>;
  pad: Ref<ConnectedPad | undefined>;
  padName: ComputedRef<string>;
  padActive: ComputedRef<boolean>;
  mapping: ComputedRef<unknown>;
  padSource: Parameters<ReturnType<typeof createInputs>['isActive']>[0];
  getInputs: () => ReturnType<typeof createInputs>;
  getRenderer: () => Renderer | undefined;
  powerNow: () => PowerNow;
  save: () => void;
  showHint: (text: string, ms?: number) => void;
  reportFrames: (ended?: boolean) => void;
  applyGraphics: (graphics: GraphicsSettings) => Promise<void>;
  trainingSnapshot: ComputedRef<TrainingSnapshot | null>;
  trainingUnlocked: ComputedRef<AchievementSpec[]>;
  trainingComplete: ComputedRef<boolean>;
  getUnlockedAt: () => number;
  trainingInputKind: ComputedRef<TrainingInputKind>;
  trainingStickHints: ComputedRef<readonly { control: string; direction: number }[]>;
  showingPause: ComputedRef<boolean>;
  lessonMinimal: ComputedRef<boolean>;
  raceSnapshot: ComputedRef<RaceSnapshot | null>;
  raceDone: ComputedRef<boolean>;
  raceLoading: ComputedRef<boolean>;
  raceCrash: ComputedRef<'lastGate' | 'restart' | undefined>;
  raceName: ComputedRef<string>;
  racePb: ComputedRef<{ bestLap?: number; bestTime?: number } | undefined>;
  raceNewBest: { lap: boolean; time: boolean };
  getRaceRunner: () => RaceRunner | null;
  osdShown: ComputedRef<OsdSettings>;
  osdAircraft: ComputedRef<string>;
  osdCategory: ComputedRef<AircraftCategory>;
  flownViews: () => readonly View[];
  flownFpv: () => boolean;
  turtleInputs: () => string[];
  startPauses: () => boolean;
  startNextLesson: (id: string) => void;
  replayLesson: () => void;
  restartRace: () => void;
  changeLessonStickHelp: (on: boolean) => void;
  retryTrainingStep: () => void;
  skipTrainingStep: () => void;
  playerReset: () => void;
  recentreView: () => void;
}

export function useVrSession(deps: VrSessionDeps) {
  // VR is for developers' builds (platform/devFeatures.ts): on a headset's own browser at once, on a
  // computer or with ?debug=1 in any other build when the address asks for it (?xr=1).
  const xrAsked = new URLSearchParams(location.search).get('xr') === '1';
  const vrAllowed = VR ? isHeadset() || xrAsked : deps.debug && xrAsked;
  const xrSource = createXrRemotes(() => deps.profile.value, () => vrAllowed, deps.powerNow);
  const vrReady = ref(false);
  const inVr = ref(false);
  const vrGuideOpen = ref(false);
  const vrWithPad = ref(false);

  let vr: Awaited<ReturnType<typeof enterVr>> | null = null;
  let flatGraphics: GraphicsSettings | null = null;
  let vrGraphics: GraphicsSettings | null = null;
  let endVr: (() => void) | null = null; // what follows the end of the session under way, once
  let enteringVr = false; // a second press while the headset asks
  let vrStickWasPad: boolean | null = null;
  let vrPadTipUntil = 0;
  /** A trigger held as the guide opened does not close it. */
  let vrGuideHeld = true;
  let vrIndex = 0, vrMenuShown = '', vrMovedAt = 0, vrMoving = 0, vrChoosing = true;
  /** The hand carrying a board, and the lesson's step whose remote was last pointed out by a buzz. */
  let vrCarried: XRHandedness | null = null, vrShownStep = '';

  /** The OSD of a drone's or an RC helicopter's FPV view, as goggles show it, when the player has it on. */
  const vrDroneFrames = createDroneFrames();

  // On a computer with no headset, ?xr=1 puts an emulated Quest 3 in the window (render/xrEmulator.ts).
  const xrEmulated = () => import.meta.env.DEV && xrAsked ? import('../render/xrEmulator').then((m) => m.installXrEmulator()) : Promise.resolve();
  if (vrAllowed) xrEmulated().then(canEnterVr).then((ok) => { vrReady.value = ok; }).catch(reportAsyncError);

  const showVrPadTip = () => { vrPadTipUntil = performance.now() + VR_PAD_TIP_SECONDS * 1000; };
  watch(() => deps.pad.value?.id, showVrPadTip);

  /** A standard gamepad's button held, the triggers left out (they may rest a little pulled). */
  function padButtonHeld() {
    const p = deps.pad.value;
    return !!p?.standard && !!navigator.getGamepads()[p.index]?.buttons.some((b, i) => b.pressed && i !== 6 && i !== 7);
  }

  function noteVrController() {
    const inputs = deps.getInputs();
    if (!deps.padActive.value) vrWithPad.value = false;
    else if (!xrRemotes.value.length || padButtonHeld()) vrWithPad.value = true;
    else if (xrRemotes.value.some((r) => (r.values[r.axes] ?? 0) > 0.7)) vrWithPad.value = false; // a trigger pulled
    else if (inputs.isActive(deps.padSource) !== inputs.isActive(xrSource)) {
      // Whose stick moved last, once: a button since then stands.
      const padMoved = inputs.isActive(deps.padSource);
      if (padMoved !== vrStickWasPad) vrWithPad.value = vrStickWasPad = padMoved;
    }
  }

  /** Choosing in VR: a remote's trigger, a standard gamepad's A, or the bank stick to the right. */
  function vrChoosePressed(input: Controls) {
    const p = deps.pad.value;
    return input.roll > 0.6 || xrRemotes.value.some((r) => (r.values[r.axes] ?? 0) > 0.7)
      || (!!p?.standard && !!navigator.getGamepads()[p.index]?.buttons[0]?.pressed);
  }

  function openVrGuide() {
    vrGuideOpen.value = true;
    vrGuideHeld = true;
  }

  const guidePart = (name: InputName) => (t.vrGuide.parts as Partial<Record<InputName, string>>)[name] ?? t.auxControls[name as AuxName] ?? name;

  /** The guide: both remotes drawn, each part named from the player's setup and the game's own uses. */
  function vrGuide(): VrCard {
    const labels: Record<RemoteHand, Partial<Record<RemotePart, string[]>>> = { left: {}, right: {} };
    const add = (hand: string, part: RemotePart | undefined, text: string) => {
      if ((hand !== 'left' && hand !== 'right') || !part) return;
      const list = (labels[hand][part] ??= []);
      if (!list.includes(text)) list.push(text);
    };
    for (const name of XR_GUIDE_INPUTS) {
      for (const { hand, binding } of xrSource.bindings(name)) add(hand, XR_PARTS[binding.channel], guidePart(name));
    }
    for (const hand of ['left', 'right'] as const) {
      add(hand, 'trigger', t.vrGuide.parts.choose);
      add(hand, 'grip', t.vrGuide.parts.move);
    }
    const joined = (hand: RemoteHand) => Object.fromEntries(Object.entries(labels[hand]).map(([part, list]) => [part, list.join(' · ')]));
    return {
      title: t.vrGuide.title, sub: '', head: { text: vrWithPad.value ? t.vrGuide.startPad : t.vrGuide.start, tone: 'ok' }, lines: [],
      sheet: {
        labels: { left: joined('left'), right: joined('right') },
        titles: { left: { top: t.vrGuide.leftTop, side: t.vrGuide.leftSide }, right: { top: t.vrGuide.rightTop, side: t.vrGuide.rightSide } },
      },
    };
  }

  function vrItems(): VrItem[] {
    const lesson = deps.trainingSnapshot.value;
    if (deps.flying.value || deps.raceDone.value || deps.trainingComplete.value) {
      if (deps.getRaceRunner() && deps.raceDone.value) return ['again', 'leave'];
      if (!lesson?.resultShown) return [];
      return [...(lesson.grade.passed && lesson.nextTutorialId ? ['next' as const] : []), 'replay', 'leave'];
    }
    const steps = lesson && lesson.phase !== 'lesson_complete' ? ['retryStep', 'skipStep', 'stickHelp'] as const : [];
    return ['resume', 'reset', ...steps, 'view', 'resetView', ...(deps.getRenderer()?.vrBoardsMoved() ? ['boards' as const] : []), 'guide', 'leave'];
  }

  function vrItemLabel(item: VrItem) {
    if (item === 'resume') return t.inGame.resume;
    if (item === 'retryStep') return t.training.retryStep;
    if (item === 'skipStep') return t.training.skipStep;
    if (item === 'replay') return t.training.replay;
    if (item === 'again') return t.race.again;
    if (item === 'guide') return t.vrMenu.guide;
    if (item === 'boards') return t.vrMenu.boards;
    if (item === 'stickHelp') return t.vrMenu.stickHelp(deps.profile.value.lessonStickHelp);
    if (item === 'next') {
      const id = deps.trainingSnapshot.value?.nextTutorialId;
      const name = id && t.tutorials[id as keyof typeof t.tutorials]?.name;
      return name ? `${t.training.nextLesson} · ${name}` : t.training.nextLesson;
    }
    if (item === 'reset') return deps.trainingSnapshot.value ? t.inGame.restartLesson : deps.raceSnapshot.value ? t.inGame.restartRace : t.inGame.resetFlight;
    if (item === 'view') {
      const next = nextView(deps.view.value, deps.flownViews());
      return t.vrMenu.view(t.views[deps.flownFpv() && next === 'cockpit' ? 'fpv' : next]);
    }
    return item === 'resetView' ? t.auxControls.resetView : t.vrMenu.leave;
  }

  function vrAlert(): string | undefined {
    if (status.crashed && !deps.trainingSnapshot.value) {
      return deps.raceCrash.value ? t.crashedRace[deps.raceCrash.value](status.resetIn, status.inWater) : t.crashed(status.resetIn, status.inWater);
    }
    if (status.turtle === 'flipping') return t.turtleMode;
    if (status.turtle === 'waiting') return t.upsideDown(deps.turtleInputs());
    if (status.returnIn) return t.returnToField(status.returnIn);
    if (status.stall) return t.stall;
    if (status.rotorWarning) return t.rotorWarnings[status.rotorWarning];
    if (deps.flapText.value) return deps.flapText.value;
    if (deps.hint.value) return deps.hint.value;
    return deps.pad.value && !deps.mapping.value && performance.now() < vrPadTipUntil ? t.vrMenu.padNotSetUp(deps.padName.value) : undefined;
  }

  function vrDroneOsd() {
    if (deps.view.value !== 'cockpit' || !deps.flownFpv() || !deps.profile.value.osd.show.droneOsd) return undefined;
    return vrDroneFrames(deps.osdAircraft.value, deps.profile.value.osd.units);
  }

  function vrNews(): VrLine | undefined {
    if (!deps.trainingSnapshot.value?.resultShown || !deps.trainingUnlocked.value.length || performance.now() - deps.getUnlockedAt() > VR_NEWS_MS) return undefined;
    return { text: `${t.training.achievementUnlocked}: ${deps.trainingUnlocked.value.map(achievementLabel).join(' · ')}`, tone: 'ok' };
  }

  /** Where control is on a gamepad's or a radio's two sticks, in the pilot's mode; a yoke or a wheel has none. */
  function stickCuesFor(control: ControlName, direction: number): VrRemoteCue[] {
    if (['flightstick', 'yoke', 'wheel'].includes(deps.trainingInputKind.value)) return [];
    const [left] = sticksFor(deps.profile.value.stickMode);
    const input = control === 'roll' || control === 'yaw' ? 'x' : 'y';
    // y as the remotes report it, pulled back +: nose up is +, more throttle is -.
    const way = Math.sign(control === 'throttle' ? -direction : direction) as VrRemoteCue['way'];
    return [{ hand: left.x === control || left.y === control ? 'left' : 'right', input, way }];
  }

  /** Where control is on the remotes, moved direction's way (0: either way). */
  function remoteCuesFor(control: 'roll' | 'pitch' | 'yaw' | 'throttle', direction: number): VrRemoteCue[] {
    return xrSource.bindings(control).flatMap(({ hand, binding }): VrRemoteCue[] => {
      const input = binding.channel === XR_STICK_X ? 'x' : binding.channel === XR_STICK_Y ? 'y'
        : binding.channel === XR_TRIGGER ? 'trigger' : null;
      if (!input) return [];
      const way = direction === 0 ? 0 : binding.sign * Math.sign(direction) > 0 ? 1 : -1;
      return [{ hand, input, way }];
    });
  }

  function remoteCueText(cue: VrRemoteCue): string {
    const left = cue.hand === 'left';
    if (cue.input === 'trigger') return t.vrMenu.remoteTrigger(left);
    const dir = cue.input === 'x' ? (cue.way === 0 ? '◄ ►' : cue.way > 0 ? '►' : '◄') : (cue.way === 0 ? '▲ ▼' : cue.way > 0 ? '▼' : '▲');
    return t.vrMenu.remoteStick(left, dir);
  }

  function vrRemoteCues(): VrRemoteCue[] {
    // A gamepad's Start is only named: its two sticks are all that is drawn of it.
    if (deps.showingPause.value) return vrWithPad.value && deps.startPauses() ? [] : [{ hand: 'left', input: 'menu', way: 0 }];
    return deps.trainingStickHints.value.flatMap((h) => {
      const control = h.control === 'collective' ? 'throttle' : h.control;
      if (control !== 'roll' && control !== 'pitch' && control !== 'yaw' && control !== 'throttle') return [];
      return vrWithPad.value ? stickCuesFor(control, h.direction) : remoteCuesFor(control, h.direction);
    });
  }

  function vrLesson(): VrCard | undefined {
    const s = deps.trainingSnapshot.value;
    if (!s) return undefined;
    const withPad = vrWithPad.value;
    const copy = trainingCopy(
      s, deps.trainingInputKind.value, deps.profile.value.stickMode, withPad ? undefined : remoteCuesFor,
      !withPad ? undefined : deps.startPauses() ? t.training.how.menuStart : t.training.how.menuRemote, // a radio has no Start
    );
    if (s.phase === 'lesson_complete' && !s.resultShown) return undefined; // its last second: only the view
    if (s.resultShown) {
      const { grade } = s;
      const secs = Math.max(0, Math.round(s.elapsed));
      return {
        title: copy.lesson,
        sub: `${t.training.elapsed(`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`)} · ${t.training.attempts(s.attempts)}`,
        head: { text: `${grade.passed ? t.training.lessonComplete : t.training.lessonNotPassed} · ${grade.score}%`, tone: grade.passed ? 'ok' : 'bad' },
        lines: [
          { text: grade.passed ? t.training.passMark(grade.passScore) : t.training.passNeeded(grade.passScore), tone: 'dim' },
          ...grade.breakdown.map((item): VrLine => ({
            text: `${t.training.scoreLabels[item.labelKey as keyof typeof t.training.scoreLabels] ?? item.labelKey}: ${t.training.pointsOf(item.earned, item.possible)}`,
            tone: item.earned >= item.possible ? 'ok' : 'plain',
          })),
        ],
      };
    }
    const running = s.phase === 'running';
    if (s.hud === 'minimal') {
      // "Your controller": the action's name, the big message, the remote.
      const cues = running ? vrRemoteCues() : [];
      const banner = s.phase === 'failed' ? copy.fail : copy.banner;
      return {
        title: copy.prompt, sub: '', head: { text: '', tone: 'plain' }, banner: { text: banner, tone: s.phase === 'failed' ? 'bad' : 'plain' },
        lines: [], inFront: s.helpInFront,
        remotes: cues.length ? { cues, left: t.vrMenu.leftRemote, right: t.vrMenu.rightRemote, sticks: withPad && !deps.showingPause.value } : undefined,
      };
    }
    const head: VrLine = s.phase === 'step_complete' ? { text: copy.banner || t.training.stepComplete, tone: 'ok' }
      : s.phase === 'failed' ? { text: s.failResetIn > 0 ? `${copy.fail} ${t.training.restartingIn(s.failResetIn)}` : copy.fail, tone: 'bad' }
        : { text: copy.prompt, tone: 'plain' };
    const cues = running ? vrRemoteCues() : [];
    // On the remotes, said as the drawing shows it (the throttle is on a trigger there).
    const cue = cues.length && !copy.cueOk && !withPad ? cues.map(remoteCueText).join(' · ') : copy.cue;
    const lines: VrLine[] = running ? [
      { text: cue, tone: copy.cueOk ? 'ok' : 'plain' },
      { text: copy.hint, tone: 'dim' },
      { text: copy.warning, tone: 'warn' },
      { text: copy.detail, tone: 'dim' },
    ].filter((line): line is VrLine => !!line.text) : [];
    return {
      title: copy.lesson, sub: `${copy.step} · ${copy.timer}`, head, lines, progress: running ? s.stepProgress : undefined,
      remotes: cues.length ? { cues, left: t.vrMenu.leftRemote, right: t.vrMenu.rightRemote, sticks: withPad } : undefined,
    };
  }

  /** A race's card: the clock, lap and gate as osd/OsdRace.vue shows them, or the results. */
  function vrRace(): VrCard | undefined {
    const s = deps.raceSnapshot.value;
    const raceRunner = deps.getRaceRunner();
    if (!s || !raceRunner) return undefined;
    if (deps.raceLoading.value) return { title: deps.raceName.value, sub: '', head: { text: t.race.loading, tone: 'dim' }, lines: [] };
    if (deps.raceDone.value) {
      const result = raceRunner.result(RACER), laps = raceRunner.laps(RACER), best = raceRunner.bestLap(RACER);
      const pb = deps.racePb.value;
      const lines: VrLine[] = [];
      if (deps.raceNewBest.time || deps.raceNewBest.lap) lines.push({ text: deps.raceNewBest.time ? t.race.newBest : t.race.newBestLap, tone: 'ok' });
      if (pb?.bestTime !== undefined || pb?.bestLap !== undefined) {
        const parts = [pb.bestTime !== undefined ? raceTime(pb.bestTime) : '', pb.bestLap !== undefined ? `${t.race.bestLap} ${raceTime(pb.bestLap)}` : ''];
        lines.push({ text: `${t.race.personalBest}: ${parts.filter(Boolean).join(' · ')}`, tone: 'dim' });
      }
      if (laps.length > 1) {
        laps.forEach((lap, i) => lines.push({
          text: `${t.race.lapRow(i + 1)}: ${raceTime(lap.time)}${lap.void ? ` · ${t.race.voidLap}` : lap === best ? ` · ${t.race.bestLap}` : ''}`,
          tone: lap.void ? 'warn' : lap === best ? 'ok' : 'plain',
        }));
      }
      return {
        title: deps.raceName.value,
        sub: result === undefined ? '' : t.race.total,
        head: result === undefined ? { text: t.race.notCounted, tone: 'bad' } : { text: `${t.race.finished} · ${raceTime(result)}`, tone: 'ok' },
        lines,
      };
    }
    const where = [t.race.lap(s.lap, s.laps), t.race.gate(s.gate, s.gates)];
    if (s.pilots > 1) where.push(t.race.position(s.position, s.pilots));
    const times: VrLine[] = [];
    if (s.lastLap !== null) times.push({ text: `${t.race.last} ${raceTime(s.lastLap)}`, tone: 'plain' });
    if (s.bestLap !== null) times.push({ text: `${t.race.best} ${raceTime(s.bestLap)}`, tone: 'plain' });
    if (s.delta !== null) times.push({ text: raceDelta(s.delta), tone: s.delta <= 0 ? 'ok' : 'warn' });
    if (deps.racePb.value?.bestLap !== undefined) times.push({ text: `${t.race.pb} ${raceTime(deps.racePb.value.bestLap)}`, tone: 'dim' });
    if (s.penalties > 0) times.push({ text: t.race.penalties(String(s.penalties)), tone: 'warn' });
    return { title: deps.raceName.value, sub: where.join(' · '), head: { text: raceTime(s.time), tone: 'plain' }, lines: times };
  }

  function vrCue(): VrLine | undefined {
    const race = deps.raceSnapshot.value;
    if (race && !deps.raceLoading.value) {
      if (race.phase === 'countdown') return { text: String(race.countdown), tone: 'plain' };
      if (race.phase === 'racing' && race.time < VR_GO) return { text: t.race.go, tone: 'ok' };
      return race.missed ? { text: t.race.missed, tone: 'warn' } : undefined;
    }
    const s = deps.trainingSnapshot.value;
    const cue = s?.phase === 'running' ? s.liveCue : null;
    const text = cue && trainingCopy(s!, deps.trainingInputKind.value, deps.profile.value.stickMode).live;
    if (!cue || !text) return undefined;
    return { text: cue.dir ? `${text} ${cue.dir}` : text, tone: cue.tone === 'ok' ? 'ok' : cue.tone === 'warn' ? 'bad' : 'plain' };
  }

  /** In VR a remote is felt as it takes or lets go of a board, and once as a lesson's step asks for it. */
  function buzzVrRemotes(cues: readonly VrRemoteCue[] | undefined) {
    if (!deps.profile.value.vibration) return;
    const renderer = deps.getRenderer();
    const carrying = renderer!.vrCarrying();
    if (carrying !== vrCarried) xrSource.buzz('touch', carrying ?? vrCarried!);
    vrCarried = carrying;
    const s = deps.trainingSnapshot.value;
    if (!s) vrShownStep = '';
    // Not the rings' steering help: it changes hands all the time.
    if (!s || !cues?.length || vrWithPad.value || !(s.controlHint || deps.showingPause.value)) return;
    const hands = [...new Set(cues.map((cue) => cue.hand))];
    const step = `${s.stepIndex} ${hands.join(',')}`;
    if (step === vrShownStep) return;
    vrShownStep = step;
    for (const hand of hands) xrSource.buzz('show', hand);
  }

  function chooseVr(item: VrItem) {
    if (item === 'leave') { (vr?.exit())?.catch(reportAsyncError); return; }
    if (item === 'next') { deps.startNextLesson(deps.trainingSnapshot.value!.nextTutorialId!); return; }
    if (item === 'replay') { deps.replayLesson(); return; }
    if (item === 'again') { deps.restartRace(); deps.flying.value = true; return; }
    if (item === 'guide') openVrGuide();
    else if (item === 'stickHelp') deps.changeLessonStickHelp(!deps.profile.value.lessonStickHelp);
    if (item === 'retryStep') deps.retryTrainingStep();
    else if (item === 'skipStep') deps.skipTrainingStep();
    else if (item === 'reset') deps.playerReset();
    else if (item === 'view') deps.view.value = nextView(deps.view.value, deps.flownViews());
    else if (item === 'resetView') deps.recentreView();
    else if (item === 'boards') deps.getRenderer()?.putVrBoardsBack();
    deps.flying.value = true;
  }

  function vrRadio(): VrRadio | undefined {
    const osd = deps.profile.value.osd;
    if (deps.view.value !== 'ground' || !deps.osdShown.value.show.radioScreen) return undefined;
    const [left, right] = sticksFor(deps.profile.value.stickMode).map((axes) => toStick(axes, controls));
    const u = inUnits(osd.units), alt = u.height(status.height), spd = u.speed(status.speed);
    const lines = deps.osdCategory.value === 'airplane' ? [
      ...(status.volts > 0 ? [`${t.osd.telemetry.volts} ${status.volts.toFixed(1)}V`, `${t.osd.telemetry.current} ${status.amps.toFixed(1)}A`] : []),
      `${t.osd.telemetry.alt} ${Math.round(alt.value)}${alt.unit}`,
      `${t.osd.telemetry.speed} ${spd.value.toFixed(0)}${spd.unit}`,
      osdClock(status.flyTime),
    ] : [osdClock(status.flyTime)];
    return { gimbals: [left, right], lines };
  }

  /** Each frame in VR: what the boards show, and the menu's picking. input: the controls as read. */
  function stepVrPanels(input: Controls) {
    const renderer = deps.getRenderer();
    if (!renderer) return;
    noteVrController();
    // On Low the remotes are not drawn in flight, for a few draws less (docs/PERFORMANCE.md, "VR remotes");
    // a lesson always shows them, and so does a menu or the guide, which they point at.
    renderer.setVrRemotes(presetOf(deps.profile.value.graphics) !== 'low' || !!deps.trainingSnapshot.value || vrGuideOpen.value || vrItems().length > 0);
    if (vrGuideOpen.value) {
      const pulled = vrChoosePressed(input);
      showVrPadTip(); // counted from when the guide closes
      if (pulled && !vrGuideHeld) {
        vrGuideOpen.value = false;
        vrChoosing = true; // the same pull does not choose in a menu
        if (!deps.profile.value.vrGuideSeen) { deps.profile.value.vrGuideSeen = true; deps.save(); }
      }
      vrGuideHeld = pulled;
      renderer.setVrPanels({ rows: [], guide: vrGuide() });
      return;
    }
    const items = vrItems();
    let open = items.length > 0;
    const shown = items.join();
    if (shown !== vrMenuShown) {
      vrIndex = 0;
      vrChoosing = true; // a trigger already held does not choose
    }
    vrMenuShown = shown;
    if (open) {
      const now = performance.now();
      const pointed = vrWithPad.value ? null : renderer.vrPointed(); // a remote at an item picks it, not one put down
      if (pointed !== null && pointed < items.length) vrIndex = pointed;
      const way = input.pitch < -0.6 ? -1 : input.pitch > 0.6 ? 1 : 0; // pushed up: the item above
      if (way && (way !== vrMoving || now - vrMovedAt > VR_REPEAT)) {
        vrIndex = (vrIndex + way + items.length) % items.length;
        vrMovedAt = now;
      }
      vrMoving = way;
      const choose = vrChoosePressed(input);
      if (renderer.vrCarrying()) vrChoosing = true; // a board in hand: nothing is chosen, nor by the same pull once let go
      if (choose && !vrChoosing) {
        chooseVr(items[vrIndex]);
        open = false; // flying again, or elsewhere: these items are no more
      }
      vrChoosing = choose;
    }
    const paused = !deps.flying.value;
    const card = vrLesson() ?? vrRace();
    buzzVrRemotes(paused ? undefined : card?.remotes?.cues);
    const drone = open ? undefined : vrDroneOsd();
    renderer.setVrPanels({
      rows: drone || deps.lessonMinimal.value ? [] : flightRows(deps.profile.value.osd, status, controls),
      drone,
      alert: open ? undefined : vrAlert(),
      cue: open || deps.lessonMinimal.value ? undefined : vrCue(), // a minimal lesson's banner says it
      // Paused, the menu is what is read: the lesson's card, following the head, would cross it.
      card: paused ? undefined : card,
      fade: deps.trainingSnapshot.value?.fade,
      result: !!deps.trainingSnapshot.value?.resultShown,
      news: paused ? undefined : vrNews(),
      radio: open ? undefined : vrRadio(),
      menu: open ? {
        title: paused ? t.vrMenu.title : card!.head.text,
        items: items.map(vrItemLabel),
        index: vrIndex,
        hint: vrWithPad.value ? (paused ? t.vrMenu.hintPad : t.vrMenu.choosePad) : paused ? t.vrMenu.hint : t.vrMenu.choose,
      } : undefined,
    });
  }

  async function startVr() {
    const renderer = deps.getRenderer();
    if (!renderer || inVr.value || enteringVr) return;
    enteringVr = true;
    deps.reportFrames(); // what was measured belongs to the flat screen
    try {
      const ended = () => {
        if (endVr !== ended) return; // dropped
        endVr = null;
        deps.reportFrames(); // while vr is still set: the report is VR's
        xrSource.detach();
        if (flatGraphics && flatGraphics !== deps.profile.value.graphics) {
          vrGraphics = deps.profile.value.graphics;
          deps.applyGraphics(flatGraphics).catch(reportAsyncError);
        }
        flatGraphics = null;
        deps.getRenderer()?.setVr(null);
        inVr.value = false;
        vrGuideOpen.value = false;
        vr = null;
      };
      endVr = ended;
      vr = await enterVr(renderer.scene, null, ended, undefined, 'local', renderer.vrWaits);
      xrSource.attach(vr.session);
      renderer.setVr(vr);
      inVr.value = true;
      showVrPadTip();
      vrStickWasPad = null;
      vrCarried = null;
      vrWithPad.value = false; // the first frame says (stepVrPanels)
      // With a gamepad or a radio set up the remotes may be asleep: their guide waits for a visit without.
      // "How to fly" shows the remotes itself, one control at a time: the guide waits for another flight.
      if (!deps.profile.value.vrGuideSeen && !deps.padActive.value && deps.trainingSnapshot.value?.hud !== 'minimal') openVrGuide();
      flatGraphics = deps.profile.value.graphics;
      if (vrGraphics) deps.applyGraphics(vrGraphics).catch(reportAsyncError);
    } catch (e) {
      reportError({ level: 'error', code: 'vr_start', message: describeError(e) });
      deps.showHint(t.inGame.vrFailed, FAILED_MS);
    } finally {
      enteringVr = false;
    }
  }

  /** Out of VR with the GPU gone, even if the headset never says that its session ended. */
  async function dropVr() {
    if (!vr) return;
    await Promise.race([vr.exit().catch(reportAsyncError), new Promise((done) => setTimeout(done, DROP_MS))]);
    endVr?.();
  }

  return {
    xrSource,
    vrReady,
    inVr,
    vrGuideOpen,
    vrWithPad,
    getVr: () => vr,
    isEnteringVr: () => enteringVr,
    setVrReady: (ok: boolean) => { vrReady.value = ok; },
    startVr,
    dropVr,
    stepVrPanels,
  };
}
