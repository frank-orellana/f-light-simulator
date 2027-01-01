// What a lesson's steps ask of the player, in words, from the lesson data (packages/core/src/lessons)
// and the game's own texts for the language (apps/web/src/i18n/locales). Reads only: nothing here
// changes a lesson or the engine. A goal, fail or autopilot kind without words fails the type check.
import {
  DEFAULT_PASS_SCORE,
  FAIL_RESET_DELAY,
  type AutopilotHold,
  type ControlHint,
  type ControlHintName,
  type LessonDefinition,
  type LessonStep,
  type StepFail,
  type StepView,
  type StepGoal,
  type ZoneSpec,
} from '../../packages/core/src/training.ts';
import { DEFAULT_STICK_MODE, sticksFor, type ControlName } from '../../packages/core/src/input.ts';
import { en, type Messages } from '../../apps/web/src/i18n/locales/en.ts';
import { es } from '../../apps/web/src/i18n/locales/es.ts';
import { LABELS, type Dir, type Labels, type Lang } from './labels.ts';

const GAME: Record<Lang, Messages> = { en, es };

/** One step, in words. Empty strings mean "nothing here"; the layout decides what to show. */
export interface StepFacts {
  n: number;
  id: string;
  /** The big message, and the card's prompt and hint. */
  big: string;
  card: string;
  hint: string;
  /** Still or flying. */
  world: string;
  notGraded: boolean;
  headsetOnly: boolean;
  /** The view this step is in. */
  camera: string;
  /** Labels on the aircraft, joined; '' for none. */
  labels: string;
  /** The controls held neutral, joined; '' for none. */
  held: string;
  /** What the autopilot flies for the player, joined; '' for none. */
  autopilot: string;
  /** The stick move the controller's cue shows, '' when none. */
  cue: string;
  /** The goal, in words with units. */
  pass: string;
  /** Each failure, with the game's reason for it. */
  fails: string[];
  /** Where a failure goes back to, and after how long; '' when nothing fails. */
  back: string;
  /** The message after the goal, with its seconds; '' for none. */
  after: string;
  newScene: boolean;
  fades: boolean;
  teleports: boolean;
  /** The points and their score label; '' for none. */
  points: string;
}

export interface LessonFacts {
  id: string;
  title: string;
  track: string;
  passMark: number;
  view: string;
  cameraFixed: boolean;
  steps: StepFacts[];
  /** Keys with no text in this language. Empty when every word resolved. */
  missing: string[];
}

interface Ctx {
  L: Labels;
  game: Messages;
  missing: string[];
}

type HowWay = 'up' | 'down' | 'left' | 'right' | 'sides' | 'upDown';
type StickControl = ControlName;

const STICK_CONTROLS: readonly ControlName[] = ['roll', 'pitch', 'yaw', 'throttle'];
const isStick = (c: ControlHintName): c is StickControl => (STICK_CONTROLS as readonly string[]).includes(c);
/** The collective is the throttle on a stick (trainingCopy.ts). */
const asStick = (c: ControlHintName): StickControl | undefined => (c === 'collective' ? 'throttle' : isStick(c) ? c : undefined);

/** True when the control sits on the left stick, in the default stick mode (as the game's cues do). */
const onLeftStick = (c: StickControl): boolean => {
  const [left] = sticksFor(DEFAULT_STICK_MODE);
  return left.x === c || left.y === c;
};

/** The way a stick moves, from a hint's direction (pitch: nose up is the stick back, as in trainingCopy.ts). */
function wayOf(c: StickControl, direction: number): HowWay {
  const sign = c === 'pitch' ? -direction : direction;
  if (c === 'roll' || c === 'yaw') return sign === 0 ? 'sides' : sign > 0 ? 'right' : 'left';
  return sign === 0 ? 'upDown' : sign > 0 ? 'up' : 'down';
}

/** The arrow the game's cue shows for the same move. */
function arrowOf(c: StickControl, direction: number): string {
  const sign = c === 'pitch' ? -direction : direction;
  if (c === 'roll' || c === 'yaw') return sign === 0 ? '◄ ►' : sign > 0 ? '►' : '◄';
  return sign === 0 ? '▲ ▼' : sign > 0 ? '▲' : '▼';
}

/**
 * Which way a goal's value moves a control, in words: positive roll and yaw go right, positive
 * throttle goes up, positive pitch is the stick pulled down (the banners agree). '' for the rest.
 */
function moveDir(c: ControlHintName, value: number, L: Labels): string {
  const stick = asStick(c);
  if (!stick) return '';
  const dir: Dir = stick === 'roll' || stick === 'yaw' ? (value > 0 ? 'right' : 'left')
    : stick === 'throttle' ? (value > 0 ? 'up' : 'down') : (value > 0 ? 'down' : 'up');
  return L.dir[dir];
}

const percent = (v: number) => Math.round(Math.abs(v) * 100);

/** One end of a range: "20 % up", "centred" at 0, "20 %" where the control has no sides. */
function side(value: number, c: ControlHintName, L: Labels): string {
  if (value === 0) return L.centred;
  const dir = moveDir(c, value, L);
  return dir ? `${percent(value)} % ${dir}` : `${percent(value)} %`;
}

/**
 * A limit on a control, as the engine checks it. A minimum of 0.2 is "20 % or more up"; a minimum of -0.2
 * is "20 % or less to the left". A maximum of -0.35 is "35 % or more to the left"; a maximum of 0.34 is
 * "34 % or less"; a maximum of 0 is "off" (an engine stopped, a brake released).
 */
function bound(value: number, isMin: boolean, c: ControlHintName, L: Labels): string {
  if (isMin) return value < 0 ? L.atMost(percent(value), moveDir(c, -1, L)) : L.atLeast(percent(value), moveDir(c, 1, L));
  if (value === 0) return L.off;
  return value < 0 ? L.atLeast(percent(value), moveDir(c, -1, L)) : L.atMost(percent(value), '');
}
const degrees = (rad: number) => Math.round((rad * 180) / Math.PI);

/** A text from the game's locale: a string, or a function of its arguments. A missing one is named. */
function gameText(ctx: Ctx, value: unknown, key: string, args: unknown[] = []): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'function') return String((value as (...a: unknown[]) => unknown)(...args));
  ctx.missing.push(key);
  return ctx.L.missing(key);
}

/** A control in words: "left stick (throttle)", or the game's own name for an aux control. */
function controlName(c: ControlHintName, ctx: Ctx): string {
  const stick = asStick(c);
  if (stick) return `${onLeftStick(stick) ? ctx.L.stickLeft : ctx.L.stickRight} (${ctx.L.axis[stick]})`;
  return gameText(ctx, (ctx.game.auxControls as Record<string, unknown>)[c], `auxControls.${c}`);
}

/** How the big message names a stick move: the game's words for it, on a gamepad or radio. */
function howOf(h: ControlHint | undefined, ctx: Ctx): string {
  const c = h && asStick(h.control);
  if (!h || !c) return '';
  return ctx.game.training.how.stick(onLeftStick(c), wayOf(c, h.direction));
}

/** The on-screen cue the game shows for a hint (trainingCopy.ts's inputCue, on a gamepad or radio). */
function cueOf(h: ControlHint | undefined, ctx: Ctx): string {
  if (!h) return '';
  if (h.control === 'flaps') return ctx.game.training.cues.flaps(h.direction > 0 ? '▼' : '▲');
  const c = asStick(h.control);
  if (!c) return '';
  const stick = onLeftStick(c) ? ctx.game.training.cues.stickLeft : ctx.game.training.cues.stickRight;
  return ctx.game.training.cues.moveStick(stick, arrowOf(c, h.direction));
}

/** A zone's size and its place from the anchor, in words. */
function zoneWords(zone: ZoneSpec, ctx: Ctx): string {
  const size = zone.shape === 'circle' ? ctx.L.zoneCircle(zone.size[0]) : ctx.L.zoneRect(zone.size[0], zone.size[2]);
  return ctx.L.zone(size, ctx.L.atAnchor(zone.center[0], zone.center[2]));
}

/** The goal: what the player must do, in words with units. Every kind has its own case. */
function goalText(goal: StepGoal, ctx: Ctx): string {
  const L = ctx.L;
  const hold = (seconds: number | undefined) => (seconds === undefined ? '' : L.held(seconds));
  switch (goal.kind) {
    case 'wait':
      return L.goalWait(goal.seconds);
    case 'pause':
      return L.goalPause;
    case 'control': {
      const name = controlName(goal.control, ctx);
      // The engine's bothWays: holdSeconds is the time in all on each side, in any order.
      if (goal.bothWays !== undefined) return L.control(name, L.bothWays(percent(goal.bothWays), goal.holdSeconds ?? 0));
      const parts: string[] = [];
      if (goal.min !== undefined && goal.max !== undefined) parts.push(L.between(side(goal.min, goal.control, L), side(goal.max, goal.control, L)));
      else if (goal.min !== undefined) parts.push(bound(goal.min, true, goal.control, L));
      else if (goal.max !== undefined) parts.push(bound(goal.max, false, goal.control, L));
      if (goal.absMin !== undefined) parts.push(L.eitherWay(percent(goal.absMin)));
      if (goal.maxAgl !== undefined) parts.push(L.belowGround(goal.maxAgl));
      return L.control(name, parts.join(', ') || L.anyPosition) + hold(goal.holdSeconds);
    }
    case 'takeoff':
      return L.takeoff(goal.minAgl) + hold(goal.holdSeconds);
    case 'zone': {
      const parts = [zoneWords(goal.zone, ctx)];
      if (goal.onGround) parts.push(L.standing);
      if (goal.minAgl !== undefined) parts.push(L.aboveGround(goal.minAgl));
      if (goal.maxAgl !== undefined) parts.push(L.belowGround(goal.maxAgl));
      if (goal.maxSpeed !== undefined) parts.push(L.speedOnly(goal.maxSpeed));
      return parts.join(', ') + hold(goal.holdSeconds);
    }
    case 'gateSequence': {
      const radius = goal.gates[0]?.radius ?? 0;
      return L.gates(goal.gates.length, radius, goal.directional === false ? L.gatesAnyOrder : L.gatesInOrder,
        goal.forgiving ? L.gateMissedSkipped : '');
    }
    case 'altitude': {
      if (goal.onGround) return L.standing + hold(goal.holdSeconds);
      const parts: string[] = [];
      if (goal.minAgl !== undefined) parts.push(L.aboveGround(goal.minAgl));
      if (goal.maxAgl !== undefined) parts.push(L.belowGround(goal.maxAgl));
      return parts.join(', ') + hold(goal.holdSeconds);
    }
    case 'speed': {
      const kind = goal.speedKind === 'air' ? L.speedAir : L.speedGround;
      const body = goal.min !== undefined && goal.max !== undefined ? L.speedBetween(kind, goal.min, goal.max)
        : goal.min !== undefined ? L.speedAtLeast(kind, goal.min)
          : goal.max !== undefined ? L.speedAtMost(kind, goal.max) : kind;
      return body + hold(goal.holdSeconds);
    }
    case 'heading': {
      const body = goal.turnDelta !== undefined
        ? L.headingTurn(degrees(Math.abs(goal.turnDelta)), goal.turnDelta > 0 ? L.right : L.left)
        : L.headingWithin(degrees(goal.targetOffset ?? 0), degrees(goal.tolerance ?? 0));
      return L.heading(body) + hold(goal.holdSeconds);
    }
    case 'hover': {
      const parts = [L.hover(L.atAnchor(goal.center[0], goal.center[2]), goal.radius, goal.minAgl, goal.maxAgl, goal.maxSpeed)];
      if (goal.maxVerticalSpeed !== undefined) parts.push(L.verticalSpeed(goal.maxVerticalSpeed));
      if (goal.yawRelativeToPilot !== undefined) {
        const yaw = goal.yawRelativeToPilot;
        // 0 is tail-in (the tail toward the pilot), π is nose-in (training.ts).
        parts.push(Math.abs(yaw) < 0.01 ? L.hoverNoseOut
          : Math.abs(yaw - Math.PI) < 0.01 ? L.hoverNoseIn
            : L.yawAngle(degrees(yaw)));
      }
      return parts.join(', ') + hold(goal.holdSeconds);
    }
    case 'landing': {
      const sink = goal.maxSinkRate ?? 3.5;
      const stop = goal.stopSpeed ?? 1.5;
      return `${L.landing(sink, stop, goal.maxThrottle)}, ${L.atAnchor(goal.zone.center[0], goal.zone.center[2])}` + hold(goal.holdSeconds);
    }
    case 'pursuit':
      return L.pursuit(goal.captureRadius, goal.targetSeconds, goal.baseSpeed);
    case 'all': {
      const list = goal.goals.map((g) => goalText(g, ctx)).join('; ');
      return (goal.sequential ? L.allSequential(list) : L.all(list)) + hold(goal.holdSeconds);
    }
    case 'any':
      return L.any(goal.goals.map((g) => goalText(g, ctx)).join('; ')) + hold(goal.holdSeconds);
    default: {
      const unreachable: never = goal;
      throw new Error(`No words for the goal ${(unreachable as { kind: string }).kind}`);
    }
  }
}

/** A failure, and the game's reason for it (the reason key, or the engine's default). */
function failText(f: StepFail, ctx: Ctx): string {
  const reason = (key: string | undefined, fallback: string) => {
    const k = key ?? fallback;
    return ` — "${gameText(ctx, (ctx.game.training.fails as Record<string, unknown>)[k], `training.fails.${k}`)}"`;
  };
  switch (f.kind) {
    case 'maxDistance': return ctx.L.failDistance(f.radius) + reason(f.reasonKey, 'outOfArea');
    case 'offGround': return ctx.L.failLeaveGround + reason(f.reasonKey, 'leftGround');
    case 'onGround': return ctx.L.failTouchGround + reason(f.reasonKey, 'touchedGround');
    case 'overshoot': return ctx.L.failOvershoot(f.margin ?? 4) + reason(f.reasonKey, 'overshotBox');
    case 'timeout': return ctx.L.failTimeout(f.seconds) + reason(f.reasonKey, 'timeout');
    default: {
      const unreachable: never = f;
      throw new Error(`No words for the fail ${(unreachable as { kind: string }).kind}`);
    }
  }
}

/** What the autopilot flies for the player during the step: '' when nothing. */
function autopilotText(holds: readonly AutopilotHold[] | undefined, ctx: Ctx): string {
  if (!holds?.length) return '';
  return holds.map((h) => {
    switch (h) {
      case 'speed': return ctx.L.autopilotHolds.speed;
      case 'height': return ctx.L.autopilotHolds.height;
      case 'wings': return ctx.L.autopilotHolds.wings;
      case 'hover': return ctx.L.autopilotHolds.hover;
      case 'straight': return ctx.L.autopilotHolds.straight;
      case 'taxi': return ctx.L.autopilotHolds.taxi;
      case 'easy': return ctx.L.autopilotHolds.easy;
      default: {
        const unreachable: never = h;
        throw new Error(`No words for the autopilot ${unreachable}`);
      }
    }
  }).join(', ');
}

/** The card's words: the step's own prompt, or a checklist item's (trainingCopy.ts's checklistCopy). */
function cardOf(step: LessonStep, ctx: Ctx): { prompt: string; hint: string } {
  const key = step.promptKey;
  const steps = ctx.game.training.steps as Record<string, { prompt: string; hint: string } | undefined>;
  const own = steps[key];
  if (own) return { prompt: own.prompt, hint: own.hint };
  const [head, kind, phase, item] = key.split('.');
  if (head === 'checklist') {
    const items = (ctx.game.checklist.items as Record<string, Record<string, string> | undefined>)[kind];
    const phases = (ctx.game.checklist.phases as Record<string, Record<string, string> | undefined>)[kind];
    const words = items?.[item];
    if (words) return { prompt: ctx.game.training.checklistItem(phases?.[phase] ?? phase, words), hint: ctx.game.training.checklistRead };
  }
  return { prompt: gameText(ctx, undefined, `training.steps.${key}`), hint: '' };
}

/** The index of the scene's first step: the nearest step at or before this one that starts a scene. */
function sceneStartAt(steps: readonly LessonStep[], index: number): number | null {
  for (let i = index; i >= 0; i--) if (steps[i].sceneStart) return i;
  return null;
}

function stepFacts(lesson: LessonDefinition, index: number, ctx: Ctx, baseView: StepView): StepFacts {
  const step = lesson.steps[index];
  const L = ctx.L;
  const T = ctx.game;
  const { prompt, hint } = cardOf(step, ctx);
  const bannerArgs = step.banner === 'pause'
    ? [T.training.how.menuRemote, '']
    : [howOf(step.controlHint, ctx), howOf(step.alsoHints?.[0], ctx)];
  const big = step.banner
    ? gameText(ctx, (T.training.banners as Record<string, unknown>)[step.banner], `training.banners.${step.banner}`, bannerArgs)
    : '';
  const sceneAt = sceneStartAt(lesson.steps, index);
  const back = sceneAt !== null ? L.backToStep(sceneAt + 1, lesson.steps[sceneAt].id)
    : step.checkpoint ? L.backToCheckpoint : L.lessonStart;
  const fails = (step.fail ?? []).map((f) => failText(f, ctx));
  const after = step.after
    ? `${gameText(ctx, (T.training.banners as Record<string, unknown>)[step.after.textKey], `training.banners.${step.after.textKey}`)}, ${L.forSeconds(step.after.seconds)}`
    : '';
  const labels: string[] = [];
  if (step.tag) {
    labels.push(L.tagOn(L.parts[step.tag.part], gameText(ctx, (T.training.tags as Record<string, unknown>)[step.tag.textKey], `training.tags.${step.tag.textKey}`)));
  }
  if (step.callout) labels.push(step.callout === 'radio' ? L.radioLit : L.arrowOn(L.parts[step.callout]));
  const goalWeight = step.goal.kind === 'gateSequence' || step.goal.kind === 'pursuit' ? step.goal.weight : undefined;
  const weight = goalWeight ?? step.scoreWeight ?? 10;
  const labelKey = step.scoreLabelKey ?? (step.goal.kind === 'gateSequence' || step.goal.kind === 'pursuit' ? step.goal.labelKey : undefined);
  const label = labelKey ? gameText(ctx, (T.training.scoreLabels as Record<string, unknown>)[labelKey], `training.scoreLabels.${labelKey}`) : '';
  const view = step.view ?? baseView;
  return {
    n: index + 1,
    id: step.id,
    big,
    card: prompt,
    hint,
    world: step.freeze ? L.still : L.flying,
    notGraded: !!step.intro,
    headsetOnly: !!step.headsetOnly,
    camera: L.views[view],
    labels: labels.join('; '),
    held: step.lockControls?.length ? step.lockControls.map((c) => controlName(c, ctx)).join(', ') : '',
    autopilot: autopilotText(step.freeze ? undefined : step.autopilot, ctx),
    cue: cueOf(step.controlHint, ctx),
    pass: goalText(step.goal, ctx) + (step.byHand ? ctx.L.byHand : ''),
    fails,
    back: fails.length ? `${back}, ${L.afterFail(FAIL_RESET_DELAY)}` : '',
    after,
    newScene: !!step.sceneStart,
    fades: !!step.fade,
    teleports: !!step.teleportOnEnter,
    points: label ? L.points(weight, label) : '',
  };
}

/** A lesson's facts in one language: its title and track, and each step in order. */
export function describeLesson(lesson: LessonDefinition, lang: Lang): LessonFacts {
  const game = GAME[lang];
  const ctx: Ctx = { L: LABELS[lang], game, missing: [] };
  const tutorial = (game.tutorials as Record<string, { name?: unknown } | undefined>)[lesson.id];
  const title = gameText(ctx, tutorial?.name, `tutorials.${lesson.id}.name`);
  const track = gameText(ctx, (game.tutorialTracks as Record<string, unknown>)[lesson.track], `tutorialTracks.${lesson.track}`);
  const baseView: StepView = lesson.steps[0]?.view ?? lesson.recommendedView;
  const steps = lesson.steps.map((_, i) => stepFacts(lesson, i, ctx, baseView));
  return {
    id: lesson.id,
    title,
    track,
    passMark: lesson.passScore ?? DEFAULT_PASS_SCORE,
    view: ctx.L.views[baseView],
    cameraFixed: !!lesson.lockView,
    steps,
    missing: [...new Set(ctx.missing)],
  };
}
