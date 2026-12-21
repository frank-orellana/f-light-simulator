// The words a lesson's step shows, from its TrainingSnapshot: for the flat card (TrainingHud.vue)
// and the board in VR (render/xrPanels.ts), so both read the same (docs/TRAINING.md, "dual view").
import { sticksFor, type ControlName, type StickMode } from '@f-light/core/input';
import { CHECKLISTS, type ChecklistKind } from '@f-light/core/checklists';
import type { KeyAction } from '@f-light/core/keys';
import type { ControllerType } from '@f-light/core/profile';
import type { TrainingSnapshot } from '@f-light/core/training';
import { t } from '../i18n';
import { keyHints, keyLabel } from './keyHints';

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
}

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
function inputCue(s: TrainingSnapshot, inputKind: TrainingInputKind, stickMode: StickMode, speedReached: boolean) {
  if (speedReached) return t.training.speedGood;
  const h = s.controlHint;
  if (!h || s.phase !== 'running') return '';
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

export function trainingCopy(s: TrainingSnapshot, inputKind: TrainingInputKind, stickMode: StickMode): TrainingCopy {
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
    cue: inputCue(s, inputKind, stickMode, speedReached),
    cueOk: speedReached,
    warning: s.warningKey ? t.training.warnings[s.warningKey as keyof typeof t.training.warnings] ?? '' : '',
    fail: s.failKey ? t.training.fails[s.failKey as keyof typeof t.training.fails] ?? '' : '',
    detail,
    live: s.liveCue && s.phase === 'running' ? t.training.liveCues[s.liveCue.key as keyof typeof t.training.liveCues] ?? '' : '',
  };
}
