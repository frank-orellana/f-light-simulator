// The words a lesson's step shows, from its TrainingSnapshot: for the flat card (TrainingHud.vue)
// and the board in VR (render/xrPanels.ts), so both read the same (docs/TRAINING.md, "dual view").
import { sticksFor, type ControlName, type StickMode } from '@f-light/core/input';
import { CHECKLISTS, type ChecklistKind } from '@f-light/core/checklists';
import type { KeyAction } from '@f-light/core/keys';
import type { ControllerType } from '@f-light/core/profile';
import type { TrainingSnapshot } from '@f-light/core/training';
import { t } from '../i18n';
import type { HowWay } from '../i18n/locales/en';
import type { VrRemoteCue } from '../render/xrPanels';
import { flapsInput, keyHints, keyLabel } from './keyHints';

export type TrainingInputKind = ControllerType | 'keyboard' | 'touch';

export interface TrainingCopy {
  lesson: string;
  /** "Step 2 of 5". */
  step: string;
  timer: string;
  /** The step's instruction (its key when it has no words). */
  prompt: string;
  /** Its hint line, '' when none. */
  hint: string;
  /** Which stick, key or lever to move, and which way; '' when none. */
  cue: string;
  /** The cue says the speed is right. */
  cueOk: boolean;
  warning: string;
  fail: string;
  /** Gates done, or the hold's time left; '' when none. */
  detail: string;
  /** The centre-of-view coaching cue (more throttle, pull up); '' when none. */
  live: string;
  /** The big message ("Your controller"), naming the player's own control; '' when none. */
  banner: string;
}

/** The label on the aircraft's part (render/partTag.ts); '' when none. */
export const tagCopy = (s: TrainingSnapshot): string =>
  s.tag ? t.training.tags[s.tag.textKey as keyof typeof t.training.tags] ?? '' : '';

/** In VR: which remote's stick or trigger moves a control, and which way (App.vue's remoteCuesFor). */
export type RemoteCuesFor = (control: ControlName, direction: number) => VrRemoteCue[];

const KEYS: Record<ControlName, [KeyAction, KeyAction]> = {
  yaw: ['yawLeft', 'yawRight'],
  roll: ['rollLeft', 'rollRight'],
  throttle: ['throttleDown', 'throttleUp'],
  pitch: ['noseUp', 'noseDown'],
};

/** A checklist item's step (core lessons/checklist.ts): the checklist's own words, and its key. */
function checklistCopy(s: TrainingSnapshot) {
  const [head, kind, phase, item] = s.promptKey.split('.');
  const words = head === 'checklist' ? t.checklist.items[kind]?.[item] : undefined;
  if (!words) return undefined;
  const key = CHECKLISTS[kind as ChecklistKind]
    ?.find((p) => p.id === phase)?.items.find((i) => i.id === item) as { key?: KeyAction } | undefined;
  const code = key?.key && keyHints.value?.[key.key];
  return {
    prompt: t.training.checklistItem(t.checklist.phases[kind]?.[phase] ?? phase, words),
    hint: code ? t.training.checklistKey(keyLabel(code)) : t.training.checklistRead,
  };
}

/** Compact, controller-aware action cue (respects stick mode, keys, or controller type). */
function inputCue(s: TrainingSnapshot, inputKind: TrainingInputKind, stickMode: StickMode, speedReached: boolean, remotes: boolean) {
  if (speedReached) return t.training.speedGood;
  // The remotes have nothing for the flaps: the step's other control.
  const h = remotes && s.controlHint?.control === 'flaps' ? s.alsoHints[0] : s.controlHint;
  if (!h || s.phase !== 'running') return '';
  if (h.control === 'flaps') return t.training.cues.flaps(flapsInput.value || (h.direction > 0 ? '▼' : '▲'));
  const c = h.control === 'collective' ? 'throttle' : h.control;
  if (c !== 'roll' && c !== 'pitch' && c !== 'yaw' && c !== 'throttle') return '';

  // Physical direction arrow (for pitch, positive nose-up is pulling the stick/yoke down/back).
  const isHorizontal = c === 'roll' || c === 'yaw';
  const sign = c === 'pitch' ? -h.direction : h.direction;
  const dir = isHorizontal
    ? (sign === 0 ? '◄ ►' : sign > 0 ? '►' : '◄')
    : (sign === 0 ? '▲ ▼' : sign > 0 ? '▲' : '▼');

  if (inputKind === 'keyboard' && keyHints.value) {
    const [negAction, posAction] = KEYS[c];
    const negKey = keyLabel(keyHints.value[negAction]);
    const posKey = keyLabel(keyHints.value[posAction]);
    // For pitch, KEYS.pitch is [noseUp (pitch +1), noseDown (pitch -1)].
    const keys = c === 'pitch'
      ? (h.direction === 0 ? `${negKey} / ${posKey}` : h.direction > 0 ? negKey : posKey)
      : (h.direction === 0 ? `${negKey} / ${posKey}` : h.direction > 0 ? posKey : negKey);
    return `${t.training.cues.pressKeys(keys)} ${dir}`;
  }
  if (inputKind === 'flightstick') return t.training.cues.flightstick[c](dir);
  if (inputKind === 'yoke') return t.training.cues.yoke[c](dir);
  if (inputKind === 'wheel') return t.training.cues.wheel[c](dir);

  // Radio, gamepad, or touch: resolve left vs right stick from the pilot's stick mode.
  const [left] = sticksFor(stickMode);
  const onLeft = left.x === c || left.y === c;
  const stickName = onLeft ? t.training.cues.stickLeft : t.training.cues.stickRight;
  return inputKind === 'touch'
    ? t.training.cues.dragStick(stickName, dir)
    : t.training.cues.moveStick(stickName, dir);
}

/**
 * How to move a control on the player's own controller, in words for a banner: "pull the left
 * trigger", "right stick down", "press A / D". direction: as a ControlHint's (0: either way).
 */
function controlHow(control: ControlName, direction: number, inputKind: TrainingInputKind, stickMode: StickMode, remotes?: RemoteCuesFor): string {
  const how = t.training.how;
  const horizontal = control === 'roll' || control === 'yaw';
  // Pitch: nose up (+) is the stick pulled down (back).
  const sign = control === 'pitch' ? -direction : direction;
  const way: HowWay = horizontal ? (sign === 0 ? 'sides' : sign > 0 ? 'right' : 'left') : (sign === 0 ? 'upDown' : sign > 0 ? 'up' : 'down');
  if (remotes) {
    const cue = remotes(control, direction)[0];
    if (cue) {
      const left = cue.hand === 'left';
      if (cue.input === 'trigger') return how.trigger(left);
      const remoteWay: HowWay = cue.input === 'x' ? (cue.way === 0 ? 'sides' : cue.way > 0 ? 'right' : 'left')
        : (cue.way === 0 ? 'upDown' : cue.way > 0 ? 'down' : 'up');
      return how.stick(left, remoteWay);
    }
  }
  if (inputKind === 'keyboard' && keyHints.value) {
    const [neg, pos] = KEYS[control];
    const negKey = keyLabel(keyHints.value[neg]), posKey = keyLabel(keyHints.value[pos]);
    // KEYS.pitch is [noseUp, noseDown]: the first key raises the nose.
    const up = control === 'pitch' ? direction > 0 : direction < 0;
    return how.keys(direction === 0 ? `${negKey} / ${posKey}` : up ? negKey : posKey);
  }
  const arrow = horizontal ? (sign === 0 ? '◄ ►' : sign > 0 ? '►' : '◄') : (sign === 0 ? '▲ ▼' : sign > 0 ? '▲' : '▼');
  if (inputKind === 'flightstick') return t.training.cues.flightstick[control](arrow);
  if (inputKind === 'yoke') return t.training.cues.yoke[control](arrow);
  if (inputKind === 'wheel') return t.training.cues.wheel[control](arrow);
  const [leftAxes] = sticksFor(stickMode);
  const left = leftAxes.x === control || leftAxes.y === control;
  return inputKind === 'touch' ? how.drag(left, way) : how.stick(left, way);
}

/** How to open the pause menu, in words for a banner. */
function menuHow(inputKind: TrainingInputKind, inVr: boolean): string {
  if (inVr) return t.training.how.menuRemote;
  return inputKind === 'keyboard' ? t.training.how.menuKey(keyLabel('Escape')) : t.training.how.menuButton;
}

/** The step's banner in words: its text, given how to move the step's control. */
function bannerText(s: TrainingSnapshot, inputKind: TrainingInputKind, stickMode: StickMode, remotes?: RemoteCuesFor, menu?: string): string {
  if (!s.banner) return '';
  // In VR (its words come with remotes or a menu's name) the radio's screen has no video (render/xrRadio.ts).
  const key = s.banner === 'rcScreen' && (remotes || menu !== undefined) ? 'rcScreenVr' : s.banner;
  const words = t.training.banners[key as keyof typeof t.training.banners];
  if (typeof words !== 'function') return words ?? s.banner;
  const h = s.controlHint;
  const control = h?.control === 'collective' ? 'throttle' : h?.control;
  // The pause beat names the menu; the others the step's control.
  const how = s.banner === 'pause' ? menu ?? menuHow(inputKind, !!remotes)
    : control === 'roll' || control === 'pitch' || control === 'yaw' || control === 'throttle'
      ? controlHow(control, h!.direction, inputKind, stickMode, remotes) : '';
  // A control used beside it (a turn's rudder), in words too.
  const also = s.alsoHints[0];
  const alsoControl = also?.control === 'collective' ? 'throttle' : also?.control;
  const alsoHow = alsoControl === 'roll' || alsoControl === 'pitch' || alsoControl === 'yaw' || alsoControl === 'throttle'
    ? controlHow(alsoControl, also!.direction, inputKind, stickMode, remotes) : '';
  return words(how, alsoHow);
}

/**
 * remotes: in VR, so the words name the remotes' sticks and triggers. menu: how to pause, in
 * words, when not the usual for inputKind (a gamepad in VR, where the page's button is not seen).
 */
export function trainingCopy(s: TrainingSnapshot, inputKind: TrainingInputKind, stickMode: StickMode, remotes?: RemoteCuesFor, menu?: string): TrainingCopy {
  const words = t.training.steps[s.promptKey as keyof typeof t.training.steps] ?? checklistCopy(s);
  const speedReached = s.phase === 'running' && s.speedState === 'ok'
    && s.controlHint?.control === 'throttle' && s.controlHint.direction > 0;
  const p = s.promptParams;
  const detail = typeof p.gatesDone === 'number' && typeof p.gatesTotal === 'number'
    ? t.training.gatesProgress(p.gatesDone, p.gatesTotal)
    : typeof p.holdLeft === 'string' && s.stepProgress > 0 ? t.training.holdRemaining(p.holdLeft) : '';
  const secs = Math.max(0, s.elapsed);
  return {
    lesson: t.tutorials[s.tutorialId as keyof typeof t.tutorials]?.name ?? s.tutorialId,
    step: t.training.stepOf(s.stepIndex + 1, s.stepCount),
    timer: `${Math.floor(secs / 60)}:${(secs % 60).toFixed(1).padStart(4, '0')}`,
    prompt: words?.prompt ?? s.promptKey,
    hint: s.hintKey && words?.hint ? words.hint : '',
    cue: inputCue(s, inputKind, stickMode, speedReached, !!remotes),
    cueOk: speedReached,
    warning: s.warningKey ? t.training.warnings[s.warningKey as keyof typeof t.training.warnings] ?? '' : '',
    fail: s.failKey ? t.training.fails[s.failKey as keyof typeof t.training.fails] ?? '' : '',
    detail,
    live: s.liveCue && s.phase === 'running' ? t.training.liveCues[s.liveCue.key as keyof typeof t.training.liveCues] ?? '' : '',
    banner: bannerText(s, inputKind, stickMode, remotes, menu),
  };
}
