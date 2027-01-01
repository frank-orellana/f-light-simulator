// Core training lesson engine (docs/TRAINING.md): pure state machine, composable spatial
// and flight-envelope goals, checkpoint spawns, and a renderer-agnostic TrainingSnapshot
// shared by flat-screen HTML overlays, Babylon 3D markers, and future WebXR in-world boards.
// Zero DOM, Vue, or Babylon dependencies; covered by `pnpm test`.
import type { AssistLevel } from './assist.ts';
import { Autopilot } from './autopilot.ts';
import type { AircraftState, SpawnOptions } from './flightModel.ts';
import { gateAxes, gateCrossing, MISS_FACTOR, type Gate } from './gates.ts';
import type { Controls } from './input.ts';
import { anchorToWorld, mapAnchor, type FieldMap, type MapAnchor } from './map.ts';
import { rotate, type Vec3 } from './math.ts';
import type { TutorialTrackId } from './tutorials.ts';

/** Pause after finishing a step so the pilot sees the green feedback before advancing, s. */
export const STEP_COMPLETE_PAUSE = 1.1;
/** Seconds after a crash or fail before automatically resetting to the step checkpoint. */
export const FAIL_RESET_DELAY = 4;
/** Default percentage grade (0..100) required to complete a lesson. */
export const DEFAULT_PASS_SCORE = 70;
/**
 * How far a stick must be moved to "meet" a control in a lesson: a clear move, and less
 * than keys give (pitch keys stop at DIGITAL_FULL.pitch, input.ts), so every input passes.
 */
export const MEET_THROW = 0.35;
/**
 * A part seen moving with the aircraft still: the stick nearly all the way (a worn one may not
 * reach the end), each way, for this long in all, s. Keys go all the way then (DigitalSticks.whole).
 */
export const LOOK_THROW = 0.6;
export const LOOK_SECONDS = 0.35;
/**
 * Meeting the controls (LessonStep.intro), every big message shows at least this long, s: a step done at once
 * waits for it, and a player already making the next move cuts the line before it short to this.
 */
export const READ_SECONDS = 1;
/** A step done with no line after it, and the next move already being made: only this pause, s. */
const MOVING_ON_SECONDS = 0.4;
/** The lessons whose aircraft falls with its lever down: put in the air, it waits there for it. */
const HOVERING: ReadonlySet<TutorialTrackId> = new Set(['fpvDrone', 'rcHeli', 'realHeli']);
/** The share of the hover's lever that ends the wait, and the seconds before it is asked for. */
const HOVER_SHARE = 0.95;
const HELD_ASKS = 0.3;
/** A byHand step: how far its controlHint's control goes that way, and for how long in all, s. */
const HAND_THROW = 0.15, HAND_SECONDS = 0.3;
/** A control asked for and not moved for this long, s: TrainingSnapshot.helpInFront. */
export const HELP_SECONDS = 5;
/** Slower than this on the ground, m/s, the aircraft has stopped. */
const STOPPED = 0.2;
/** Seconds of a scene change's fade out, and again of its fade in (LessonStep.fade). */
export const FADE_SECONDS = 0.4;
/** Seconds the view stays dark between them, once the aircraft has moved: a jump seen in VR makes dizzy. */
export const FADE_HOLD_SECONDS = 0.25;
/** The most of a fade one frame moves, s: a long frame (the new place's first ones are) makes it later, never a jump. */
export const FADE_STEP = 1 / 30;
/** It clears only after this many frames in a row under STEADY_FRAME seconds, or dark for DARK_MOST. */
const STEADY_FRAMES = 3;
const STEADY_FRAME = 0.04;
const DARK_MOST = 1;
/** The lesson's end: seconds the flight goes on while the view darkens, to this much, before the result shows. */
export const END_SECONDS = 1;
export const END_DARK = 0.6;
/** Seconds a passed or missed ring stays visible in green/red before hiding. */
const GATE_FLASH_SECONDS = 1.6;

export type ControlHintName = 'roll' | 'pitch' | 'yaw' | 'throttle' | 'collective' | 'flaps' | 'arm'
  | 'brake' | 'parkingBrake' | 'engineStop';
/** Aircraft part to highlight on the model itself, or the RC pilot's radio (a frame round its screen). */
export type PartCallout = 'rudder' | 'elevator' | 'ailerons' | 'throttle' | 'radio';
/** Preferred camera view for a step on flat screens (WebXR always stays in ground or cockpit). */
export type StepView = 'ground' | 'cockpit' | 'chase';

export interface ControlHint {
  control: ControlHintName;
  /** -1 negative/down/left, 1 positive/up/right, 0 centre/hold. */
  direction: -1 | 0 | 1;
}

/** Where to place the aircraft relative to a named map anchor (or map.start). */
export interface SpawnPose {
  anchor?: string;
  /** Offset in the anchor's local frame: [right, agl, forward] (m). */
  offset?: Vec3;
  /** Heading offset from the anchor's heading, rad (positive right). */
  headingOffset?: number;
  /** Initial forward speed along heading, m/s (used when offset[1] > 0). */
  speed?: number;
}

/** World-resolved spawn ready for FlightSession.resetTo. */
export interface ResolvedSpawn {
  at: Vec3;
  heading: number;
  options?: SpawnOptions;
  pilot?: Vec3;
}

export interface GateSpec {
  /** Anchor-local [right, agl, forward] (m). */
  at: Vec3;
  /** Gate facing direction relative to anchor heading, rad (aircraft flies along this direction). */
  headingOffset?: number;
  /** Gate pitch tilt, rad. */
  pitch?: number;
  /** Pass radius, m. */
  radius: number;
}

export interface ZoneSpec {
  /** Anchor-local [right, agl, forward] (m). */
  center: Vec3;
  shape: 'circle' | 'rect';
  /** Circle: [radius, 0, radius]; rect: [width (right), height, length (forward)] in metres. */
  size: Vec3;
  headingOffset?: number;
}

export type StepGoal =
  /** Done after this many seconds on the step: an item to read (a checklist's "approach"). */
  | { kind: 'wait'; seconds: number }
  /** The player opened the pause menu (TrainingRunner.notePause) since the step began. */
  | { kind: 'pause' }
  | {
      kind: 'control';
      control: ControlHintName;
      /** Passes when value >= min. */
      min?: number;
      /** Passes when value <= max. */
      max?: number;
      /** Passes when |value| >= absMin (useful for "move aileron either way"). */
      absMin?: number;
      /** Passes once it has been this far each way, in any order, for holdSeconds in all on each side. */
      bothWays?: number;
      /** Counts only this low, m above the ground: the control stays so on the way down. */
      maxAgl?: number;
      holdSeconds?: number;
    }
  | {
      kind: 'takeoff';
      minAgl?: number;
      holdSeconds?: number;
    }
  | {
      kind: 'zone';
      zone: ZoneSpec;
      minAgl?: number;
      maxAgl?: number;
      onGround?: boolean;
      maxSpeed?: number;
      holdSeconds?: number;
    }
  | {
      kind: 'gateSequence';
      gates: readonly GateSpec[];
      /** If true, passing through backwards does not count (default true). */
      directional?: boolean;
      /** If true, passing a gate's plane outside its radius marks it missed and moves on instead of blocking. */
      forgiving?: boolean;
      /** Score weight awarded proportionally for gates passed cleanly. */
      weight?: number;
      /** Score breakdown label key (default 'rings'). */
      labelKey?: string;
    }
  | {
      kind: 'altitude';
      minAgl?: number;
      maxAgl?: number;
      /** Standing on it (a parked aircraft's middle is above 0: up to a metre, a full-size helicopter's). */
      onGround?: boolean;
      holdSeconds?: number;
    }
  | {
      kind: 'speed';
      speedKind?: 'ground' | 'air';
      min?: number;
      max?: number;
      holdSeconds?: number;
    }
  | {
      kind: 'heading';
      /** Target heading relative to anchor heading (rad), checked within tolerance. */
      targetOffset?: number;
      tolerance?: number;
      /** Cumulative signed turn delta to complete (rad; positive right, negative left). */
      turnDelta?: number;
      holdSeconds?: number;
    }
  | {
      kind: 'hover';
      center: Vec3;
      radius: number;
      minAgl: number;
      maxAgl: number;
      maxSpeed: number;
      maxVerticalSpeed?: number;
      /** Desired angle between aircraft nose and vector from pilot to aircraft, rad (0 = tail-in, π = nose-in). */
      yawRelativeToPilot?: number;
      yawTolerance?: number;
      holdSeconds: number;
    }
  | {
      kind: 'landing';
      zone: ZoneSpec;
      /** Max downward speed at touchdown, m/s (default 3.5). */
      maxSinkRate?: number;
      /** Groundspeed below which rollout is complete, m/s (default 1.5). */
      stopSpeed?: number;
      /** Optional throttle ceiling once on the ground (default 0.15). */
      maxThrottle?: number;
      holdSeconds?: number;
    }
  | {
      kind: 'pursuit';
      /** Anchor-local waypoints [right, agl, forward] (m) forming a smooth spline path. */
      waypoints: readonly Vec3[];
      /** Whether the path closes into a continuous loop (default true). */
      loop?: boolean;
      /** Cruise speed of the orb along the path, m/s. */
      baseSpeed: number;
      /** Minimum speed when waiting for the pilot to catch up, m/s (default 0.72 * baseSpeed). */
      minSpeed?: number;
      /** Maximum speed when the pilot overtakes the orb, m/s (default 1.35 * baseSpeed). */
      maxSpeed?: number;
      /** Capture sphere radius around the orb, m. */
      captureRadius: number;
      /** Cumulative seconds inside captureRadius to finish this step. */
      targetSeconds: number;
      /** Score weight for this pursuit step. */
      weight?: number;
      /** Score breakdown label key (default 'pursuit'). */
      labelKey?: string;
    }
  | {
      kind: 'all';
      goals: readonly StepGoal[];
      /** When true, sub-goals complete one after another instead of simultaneously. */
      sequential?: boolean;
      holdSeconds?: number;
    }
  | {
      kind: 'any';
      goals: readonly StepGoal[];
      holdSeconds?: number;
    };

export type StepFail =
  | { kind: 'maxDistance'; radius: number; reasonKey?: string }
  | { kind: 'offGround'; reasonKey?: string }
  | { kind: 'onGround'; reasonKey?: string }
  /** Past the zone's far end by the margin (m), or stopped anywhere past it: no way back in. */
  | { kind: 'overshoot'; zone: ZoneSpec; margin?: number; reasonKey?: string }
  /** Too long in the scene (LessonStep.sceneStart; the lesson if none): back to its start. */
  | { kind: 'timeout'; seconds: number; reasonKey?: string };

export interface StepPathMarker {
  kind: 'path';
  /** Anchor-local points [right, agl, forward] (m). */
  points: readonly Vec3[];
  /** Horizontal hit radius (m, default 4.5) for turning each box green when passed. */
  hitRadius?: number;
  /** Optional score weight awarded proportionally for passing through the path boxes. */
  weight?: number;
  /** Score breakdown label key (default 'boxes'). */
  labelKey?: string;
}

export type StepMarkerSpec = StepPathMarker;

/** Tutorial-only speed band for live stick colour feedback and a slow-down warning. */
export interface SpeedGuide {
  /** Speed (m/s) at or above which the target speed is reached (turns throttle cue green). */
  min: number;
  /** Upper comfortable speed (m/s). */
  max: number;
  /** Speed (m/s) above which the tutorial warns the pilot to slow down (defaults to max). */
  warnAbove?: number;
  speedKind?: 'ground' | 'air';
}

export type SpeedState = 'low' | 'ok' | 'high';

/** Lateral centerline guide that nudges rudder (ground) or roll (air) when drifting off-track. */
export interface TrackGuide {
  /** Anchor-local right offset of the centerline, m (default 0). */
  centerRight?: number;
  /** Drift past this (m) shows a gentle steering arrow on the stick (default 2.8). */
  softOffset?: number;
  /** Drift past this (m) shows a stronger warning cue (default 5.0). */
  warnOffset?: number;
  /** Control that corrects lateral drift (default 'yaw'). */
  control?: 'yaw' | 'roll';
}

export interface SteerCue {
  control: 'yaw' | 'roll';
  /** -1 steer left, 1 steer right. */
  direction: -1 | 1;
  severity: 'gentle' | 'warn';
}

export type LiveCueTone = 'action' | 'ok' | 'warn';

/** Dynamic center-of-view coaching cue telling the pilot what to adjust right now. */
export interface LiveCue {
  /** Locale key under `training.liveCues`. */
  key: string;
  /** Optional directional indicator (e.g. '▲', '▼', '◄', '►', '↑', '↓'). */
  dir?: string;
  tone: LiveCueTone;
  /** The stick move the cue asks for, to show on the controller (the rings' steering). */
  hint?: ControlHint;
}

export interface ScoreItem {
  labelKey: string;
  earned: number;
  possible: number;
}

export interface LessonGrade {
  /** Overall percentage score 0..100. */
  score: number;
  /** Minimum score required to pass this lesson. */
  passScore: number;
  passed: boolean;
  breakdown: readonly ScoreItem[];
}

export interface LessonStep {
  id: string;
  /** Locale key under `training.steps.<lessonId>.<stepId>` (or explicit key). */
  promptKey: string;
  /**
   * Where the RC pilot stands for this step, near the aircraft to watch it closely (its
   * surfaces move): [right, eye height, forward] (m) from the lesson's spawn anchor. Steps
   * without it stand at the anchor's pilot spot.
   */
  pilot?: Vec3;
  /**
   * Meeting the controls (which stick moves which surface), at the lesson's start: left out
   * when the pilot asks (TrainingRunner.skipIntro), and then not graded.
   */
  intro?: boolean;
  /** Optional per-step camera view override on flat screens (e.g. 'chase' to inspect surfaces). */
  view?: StepView;
  /** Optional 3D arrow/glow highlighting a moving surface or prop on the aircraft. */
  callout?: PartCallout;
  /** Controls held neutral while on this step (e.g. ['throttle'] during ground control checks). */
  lockControls?: readonly ControlHintName[];
  controlHint?: ControlHint;
  /**
   * Passes only once the player has moved controlHint's control its way: a light airplane also lifts off and climbs by
   * itself. Rings missed without it: the step fails, and is flown again.
   */
  byHand?: boolean;
  /** Other controls the step uses beside controlHint, shown with it (a turn: a little rudder with the bank). */
  alsoHints?: readonly ControlHint[];
  /** Optional tutorial speed guide: highlights when target speed is reached or exceeded. */
  speedGuide?: SpeedGuide;
  /** Optional lateral centerline guide for rudder/roll steering cues. */
  trackGuide?: TrackGuide;
  /** Score weight for completing this step (default 10; gateSequence may override via goal.weight). */
  scoreWeight?: number;
  /** Score breakdown label key for this step (e.g. 'controls', 'stopBox', 'landing'). */
  scoreLabelKey?: string;
  /** Seconds on this step without completing before showing its hint. */
  hintAfter?: number;
  checkpoint?: SpawnPose;
  /** Automatically reset the aircraft to `checkpoint` upon entering this step. */
  teleportOnEnter?: boolean;
  /** Optional anchor-local waypoints [right, agl, forward] (m) for a smooth 3D glowing guide line. */
  guidePath?: readonly Vec3[];
  markers?: readonly StepMarkerSpec[];
  goal: StepGoal;
  fail?: readonly StepFail[];
  // "Your controller" (TRAINING.md): a beat of show, try, apply, notice.
  /** i18n key of the big message shown while the step runs. */
  banner?: string;
  /**
   * The world is paused during the step, and during its `after`: the flight model is not stepped, but
   * its parts follow the sticks all the way (FlightModel.pose). No autopilot then.
   */
  freeze?: boolean;
  /** A label on a part of the aircraft. */
  tag?: StepTag;
  /** What an autopilot holds for the player while the step runs (the controls not yet taught). */
  autopilot?: readonly AutopilotHold[];
  /** Shown as the big message once the goal is met, for `seconds`, before the next step. */
  after?: { textKey: string; seconds: number };
  /** Entering the step fades out and in (with teleportOnEnter: the aircraft moved unseen). */
  fade?: boolean;
  /** A scene's first step: a failure (or timeout) in the scene goes back here, to its checkpoint. */
  sceneStart?: boolean;
  /** Only played in a headset: a flat screen says it another way (event step_left_out). Never a lesson's last. */
  headsetOnly?: boolean;
}

/** A label pointing at a part of the aircraft, textKey its i18n key. */
export interface StepTag { part: Exclude<PartCallout, 'radio'> | 'propeller'; textKey: string }
/** speed: airspeed as it was; height: as it was; wings: level; hover: a helicopter's or drone's height;
 *  straight: along the line it began on, on the ground and in the air; taxi: on the ground, a walking pace; easy: nothing, but the easy level flies whatever the player chose. */
export type AutopilotHold = 'speed' | 'height' | 'wings' | 'hover' | 'straight' | 'taxi' | 'easy';

export interface LessonDefinition {
  id: string;
  track: TutorialTrackId;
  recommendedView: 'ground' | 'cockpit';
  /** Optional required assist level (shows a warning if the player switches away). */
  requireAssist?: AssistLevel;
  /**
   * The view stays the step's (the controller lesson's chase view): the player's change is
   * undone, with a notice.
   */
  lockView?: boolean;
  /** minimal: no flight readouts (the controller lesson: the player watches the aircraft). */
  hud?: 'minimal';
  /** Minimum percentage score (0..100) to pass this lesson; defaults to DEFAULT_PASS_SCORE (70). */
  passScore?: number;
  spawn: SpawnPose;
  /** Optional perimeter around the lesson anchor, m. */
  areaRadius?: number;
  steps: readonly LessonStep[];
}

export interface TrainingMarker {
  id: string;
  kind: 'gate' | 'zone' | 'volume' | 'path' | 'guide' | 'orb' | 'pointer';
  state: 'active' | 'next' | 'passed' | 'warning';
  /** World-space metres (x right, y up, z forward). */
  position: Vec3;
  heading?: number;
  pitch?: number;
  radius?: number;
  /** True for ground-level gates whose full circle would dip underground; drawn as a standing arch. */
  arch?: boolean;
  /** Ground elevation under an arch gate, m. */
  groundY?: number;
  size?: Vec3;
  shape?: 'circle' | 'rect';
  points?: readonly Vec3[];
  /** Per-segment state for `kind: 'path'` (pending = blue, passed = green, missed = orange). */
  pointsState?: readonly ('pending' | 'passed' | 'missed')[];
  /** 0..1 continuous progress fill (e.g. hover ring, capture halo). */
  progress?: number;
}

export type TrainingPhase = 'running' | 'step_complete' | 'lesson_complete' | 'failed';

export interface TrainingSnapshot {
  tutorialId: string;
  trackId: TutorialTrackId;
  phase: TrainingPhase;
  stepIndex: number;
  stepCount: number;
  stepId: string;
  promptKey: string;
  hintKey: string | null;
  promptParams: Record<string, number | string>;
  stepProgress: number;
  view: StepView;
  partCallout: PartCallout | null;
  /** The RC pilot's eyes for this step (LessonStep.pilot), world m; null: the usual spot. */
  pilot: Vec3 | null;
  controlHint: ControlHint | null;
  /** Meeting a control, the player has not moved it as asked for HELP_SECONDS: show how, in front of them. */
  helpInFront: boolean;
  /** LessonStep.alsoHints; empty when none. */
  alsoHints: readonly ControlHint[];
  /** Tutorial speed-band feedback for steps with speedGuide; null otherwise. */
  speedState: SpeedState | null;
  /** Lateral steering nudge when drifting off the lesson centerline; null when centred. */
  steerCue: SteerCue | null;
  /** Live center-of-view coaching cue (more/less throttle, pull up, turn, hold steady); null when idle. */
  liveCue: LiveCue | null;
  warningKey: string | null;
  failKey: string | null;
  /** Whole seconds left until automatic checkpoint restart after a fail; 0 when not failed. */
  failResetIn: number;
  markers: readonly TrainingMarker[];
  elapsed: number;
  attempts: number;
  /** Lesson grade and weighted score breakdown (finalised when phase === 'lesson_complete'). */
  grade: LessonGrade;
  nextTutorialId: string | null;
  /** The big message's i18n key, or null (LessonStep.banner, then LessonStep.after). */
  banner: string | null;
  /** The world is paused: the flight model is not stepped, only its parts follow the sticks (FlightSession.update). */
  freeze: boolean;
  /** Frozen in the air after an air start, until the player raises the throttle or collective to where it hovers. */
  held: boolean;
  tag: StepTag | null;
  /** What the autopilot holds now (empty: nothing). */
  autopilot: readonly AutopilotHold[];
  /** How dark a scene change has made the view, 0 (clear) to 1 (black). */
  fade: number;
  /** The lesson is over and its last second flown (END_SECONDS): the result shows, over what is left of the view. */
  resultShown: boolean;
  /** LessonDefinition.hud. */
  hud: 'minimal' | null;
}

export type TrainingEvent =
  | { type: 'step_started'; stepIndex: number; stepId: string }
  | { type: 'gate_passed'; gateIndex: number; totalGates: number }
  | { type: 'step_completed'; stepIndex: number; stepId: string }
  /** A headset's step (LessonStep.headsetOnly), not shown on a flat screen: the next one starts. */
  | { type: 'step_left_out'; stepId: string }
  | { type: 'step_failed'; stepIndex: number; reasonKey: string }
  | { type: 'lesson_completed'; tutorialId: string; elapsed: number; attempts: number; grade: LessonGrade }
  | { type: 'spawn_requested'; spawn: ResolvedSpawn };

/** Wraps an angle in radians into (-π, π]. */
export function wrapAngle(rad: number): number {
  let a = (rad + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

/** Extracts the aircraft's level heading (rad, 0 = +z, positive toward +x) from its orientation. */
export function aircraftHeading(state: AircraftState): number {
  const nose = rotate(state.orientation, [0, 0, 1]);
  return Math.atan2(nose[0], nose[2]);
}

function readControlValue(controls: Controls, name: ControlHintName): number | undefined {
  switch (name) {
    case 'roll': return controls.roll;
    case 'pitch': return controls.pitch;
    case 'yaw': return controls.yaw;
    case 'throttle': return controls.throttle;
    case 'collective': return controls.aux?.collective ?? controls.throttle;
    case 'flaps': return controls.aux?.flaps ?? 0;
    case 'arm': return controls.aux?.arm;
    case 'brake': return controls.aux?.brake ?? 0;
    case 'parkingBrake': return controls.aux?.parkingBrake ?? 0;
    case 'engineStop': return controls.aux?.engineStop ?? 0;
  }
}

function resolveAnchor(map: FieldMap, pose?: SpawnPose): MapAnchor {
  return mapAnchor(map, pose?.anchor);
}

/** Resolves a SpawnPose against a map and ground-height query into a world spawn. */
export function resolveSpawnPose(
  map: FieldMap,
  pose: SpawnPose,
  groundAt: (x: number, z: number) => number,
): ResolvedSpawn {
  const anchor = resolveAnchor(map, pose);
  const offset = pose.offset ?? [0, 0, 0];
  const world = anchorToWorld(anchor, [offset[0], 0, offset[2]], groundAt);
  const heading = wrapAngle(anchor.heading + (pose.headingOffset ?? 0));
  const agl = offset[1];
  const options: SpawnOptions | undefined = agl > 0
    ? { agl, ...(pose.speed !== undefined ? { speed: pose.speed } : {}) }
    : undefined;
  return {
    at: world,
    heading,
    ...(options ? { options } : {}),
    ...(anchor.pilot ? { pilot: anchor.pilot } : {}),
  };
}

function insideZone(
  pos: Vec3,
  zone: ZoneSpec,
  anchor: MapAnchor,
  groundAt: (x: number, z: number) => number,
): { inside: boolean; worldCenter: Vec3; heading: number; localRight: number; localForward: number } {
  const worldCenter = anchorToWorld(anchor, zone.center, groundAt);
  const heading = wrapAngle(anchor.heading + (zone.headingOffset ?? 0));
  const dx = pos[0] - worldCenter[0];
  const dz = pos[2] - worldCenter[2];
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  // Transform world delta into zone's local [right, forward] frame.
  const localRight = dx * cos - dz * sin;
  const localForward = dx * sin + dz * cos;
  if (zone.shape === 'circle') {
    const r = zone.size[0];
    return { inside: dx * dx + dz * dz <= r * r, worldCenter, heading, localRight, localForward };
  }
  const inside = Math.abs(localRight) <= zone.size[0] / 2 && Math.abs(localForward) <= zone.size[2] / 2;
  return { inside, worldCenter, heading, localRight, localForward };
}

/**
 * Checks whether the segment prev -> curr crosses a ring gate centred on center (core gates.ts).
 * Returns 'passed' if within radius, 'missed' if crossed forward within 5 radii when forgiving, else null.
 */
function gateCrossResult(
  prev: Vec3,
  curr: Vec3,
  center: Vec3,
  heading: number,
  pitch: number,
  radius: number,
  directional: boolean,
  forgiving: boolean,
): 'passed' | 'missed' | null {
  const { up } = gateAxes({ heading, pitch });
  const position: Vec3 = [center[0] - up[0] * radius, center[1] - up[1] * radius, center[2] - up[2] * radius];
  const gate: Gate = { kind: 'ring', position, heading, pitch, width: 2 * radius, height: 2 * radius };
  return gateCrossing(prev, curr, gate, { directional, forgiving })?.result ?? null;
}

/** Evaluates a uniform Catmull-Rom spline at normalized parameter t in [0, count) (looping or clamped). */
function sampleSpline(pts: readonly Vec3[], loop: boolean, u: number): Vec3 {
  const n = pts.length;
  if (n === 0) return [0, 0, 0];
  if (n === 1) return pts[0];
  const segCount = loop ? n : n - 1;
  const wrapped = loop ? ((u % segCount) + segCount) % segCount : Math.max(0, Math.min(segCount - 1e-6, u));
  const i = Math.floor(wrapped);
  const t = wrapped - i;
  const idx = (k: number) => (loop ? ((k % n) + n) % n : Math.max(0, Math.min(n - 1, k)));
  const p0 = pts[idx(i - 1)], p1 = pts[idx(i)], p2 = pts[idx(i + 1)], p3 = pts[idx(i + 2)];
  const t2 = t * t, t3 = t2 * t;
  const axis = (c: 0 | 1 | 2) => 0.5 * (
    (2 * p1[c])
    + (-p0[c] + p2[c]) * t
    + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2
    + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3
  );
  return [axis(0), axis(1), axis(2)];
}

/** Signed lateral offset (m, positive = right of travel) from `pos` to the nearest segment of an XZ polyline. */
function lateralOffsetFromPolyline(pos: Vec3, pts: readonly Vec3[]): number {
  let bestDistSq = Infinity;
  let bestRight = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const sx = b[0] - a[0], sz = b[2] - a[2];
    const lenSq = sx * sx + sz * sz;
    if (lenSq < 1e-6) continue;
    const t = clamp01(((pos[0] - a[0]) * sx + (pos[2] - a[2]) * sz) / lenSq);
    const qx = a[0] + t * sx;
    const qz = a[2] + t * sz;
    const dSq = (pos[0] - qx) * (pos[0] - qx) + (pos[2] - qz) * (pos[2] - qz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      const invLen = 1 / Math.sqrt(lenSq);
      const tx = sx * invLen, tz = sz * invLen;
      bestRight = (pos[0] - qx) * tz - (pos[2] - qz) * tx;
    }
  }
  return bestRight;
}

/** Approximate chord length of a waypoint polyline/loop, m. */
function pathLength(pts: readonly Vec3[], loop: boolean): number {
  const n = pts.length;
  if (n < 2) return 1;
  const count = loop ? n : n - 1;
  let total = 0;
  for (let i = 0; i < count; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return Math.max(1, total);
}

/** Per-node mutable runtime state for a StepGoal tree (reset on each step start / retry). */
interface GoalRuntime {
  hold: number;
  /** A control goal's bothWays: seconds so far to the + and to the - side. */
  sides: [number, number];
  gateIndex: number;
  gateStatus?: ('pending' | 'passed' | 'missed')[];
  gateFlash?: number[];
  orbDist: number;
  orbCaptured: number;
  seqIndex: number;
  turnAccum: number;
  lastHeading?: number;
  touchedDown: boolean;
  wasOnGround: boolean;
  children?: GoalRuntime[];
}

function createGoalRuntime(goal: StepGoal): GoalRuntime {
  const rt: GoalRuntime = {
    hold: 0,
    sides: [0, 0],
    gateIndex: 0,
    orbDist: 0,
    orbCaptured: 0,
    seqIndex: 0,
    turnAccum: 0,
    touchedDown: false,
    wasOnGround: true,
  };
  if (goal.kind === 'gateSequence') {
    rt.gateStatus = goal.gates.map(() => 'pending');
    rt.gateFlash = goal.gates.map(() => 0);
  }
  if (goal.kind === 'all' || goal.kind === 'any') {
    rt.children = goal.goals.map(createGoalRuntime);
  }
  return rt;
}

/** Past a gate's plane already, and as near it as a miss counts. */
function isBehind(pos: Vec3, g: GateSpec, anchor: MapAnchor, groundAt: (x: number, z: number) => number): boolean {
  const [x, , z] = anchorToWorld(anchor, g.at, groundAt), heading = anchor.heading + (g.headingOffset ?? 0);
  const dx = pos[0] - x, dz = pos[2] - z;
  return dx * Math.sin(heading) + dz * Math.cos(heading) > 0
    && Math.abs(dx * Math.cos(heading) - dz * Math.sin(heading)) <= MISS_FACTOR * g.radius;
}

interface EvalContext {
  dt: number;
  state: AircraftState;
  prevPos: Vec3;
  /** The step's first frame: where the aircraft begins it. */
  first: boolean;
  controls: Controls;
  anchor: MapAnchor;
  map: FieldMap;
  groundAt: (x: number, z: number) => number;
  markers: TrainingMarker[];
  params: Record<string, number | string>;
  onGatePassed: (index: number, total: number) => void;
  paused: boolean;
}

function makeGateMarker(
  id: string,
  state: TrainingMarker['state'],
  g: GateSpec,
  anchor: MapAnchor,
  groundAt: (x: number, z: number) => number,
): TrainingMarker {
  const center = anchorToWorld(anchor, g.at, groundAt);
  const gy = groundAt(center[0], center[2]);
  const arch = center[1] - g.radius < gy + 0.05;
  return {
    id,
    kind: 'gate',
    state,
    position: center,
    heading: wrapAngle(anchor.heading + (g.headingOffset ?? 0)),
    pitch: g.pitch ?? 0,
    radius: g.radius,
    ...(arch ? { arch: true, groundY: gy } : {}),
  };
}

interface EvalResult {
  done: boolean;
  progress: number;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function evaluateGoal(goal: StepGoal, rt: GoalRuntime, ctx: EvalContext, idPrefix: string): EvalResult {
  const { dt, state, prevPos, controls, anchor, map, groundAt, markers, params } = ctx;
  const pos = state.position;
  const agl = pos[1] - groundAt(pos[0], pos[2]);
  const groundSpeed = Math.hypot(state.velocity[0], state.velocity[2]);
  const airSpeed = Math.hypot(state.velocity[0], state.velocity[1], state.velocity[2]);

  const holdCheck = (satisfied: boolean, holdSeconds?: number): EvalResult => {
    const req = holdSeconds ?? 0;
    if (req <= 0) return { done: satisfied, progress: satisfied ? 1 : 0 };
    if (satisfied) rt.hold = Math.min(req, rt.hold + dt);
    else rt.hold = Math.max(0, rt.hold - dt * 0.5);
    const remaining = Math.max(0, Math.ceil((req - rt.hold) * 10) / 10);
    params.holdLeft = remaining.toFixed(1);
    return { done: rt.hold >= req - 1e-6, progress: clamp01(rt.hold / req) };
  };

  switch (goal.kind) {
    case 'wait': return holdCheck(true, goal.seconds);
    case 'pause': return { done: ctx.paused, progress: ctx.paused ? 1 : 0 };

    case 'control': {
      const value = readControlValue(controls, goal.control);
      if (value === undefined) return { done: false, progress: 0 };
      if (goal.bothWays !== undefined) {
        const need = goal.holdSeconds ?? 0, { sides } = rt;
        if (Math.abs(value) >= goal.bothWays) sides[value > 0 ? 0 : 1] += dt;
        const seen = (s: number) => (need > 0 ? clamp01(s / need) : s > 0 ? 1 : 0);
        const progress = (seen(sides[0]) + seen(sides[1])) / 2;
        return { done: progress >= 1 - 1e-6, progress };
      }
      const okMin = goal.min === undefined || value >= goal.min;
      const okMax = goal.max === undefined || value <= goal.max;
      const okAbs = goal.absMin === undefined || Math.abs(value) >= goal.absMin;
      const okAgl = goal.maxAgl === undefined || agl <= goal.maxAgl;
      return holdCheck(okMin && okMax && okAbs && okAgl, goal.holdSeconds);
    }

    case 'takeoff': {
      const minAgl = goal.minAgl ?? 0.5;
      const ok = !state.onGround && !state.crashed && agl >= minAgl;
      return holdCheck(ok, goal.holdSeconds);
    }

    case 'zone': {
      const { inside, worldCenter, heading } = insideZone(pos, goal.zone, anchor, groundAt);
      const okMinAgl = goal.minAgl === undefined || agl >= goal.minAgl;
      const okMaxAgl = goal.maxAgl === undefined || agl <= goal.maxAgl;
      const okGround = goal.onGround === undefined || state.onGround === goal.onGround;
      const okSpeed = goal.maxSpeed === undefined || groundSpeed <= goal.maxSpeed;
      const res = holdCheck(inside && okMinAgl && okMaxAgl && okGround && okSpeed, goal.holdSeconds);
      markers.push({
        id: `${idPrefix}-zone`,
        kind: 'zone',
        state: res.done ? 'passed' : 'active',
        position: worldCenter,
        heading,
        shape: goal.zone.shape,
        size: goal.zone.size,
        radius: goal.zone.shape === 'circle' ? goal.zone.size[0] : undefined,
        progress: res.progress,
      });
      return res;
    }

    case 'gateSequence': {
      const total = goal.gates.length;
      if (total === 0) return { done: true, progress: 1 };
      const directional = goal.directional ?? true;
      const forgiving = goal.forgiving ?? false;
      const status = rt.gateStatus!;
      const flash = rt.gateFlash!;
      for (let i = 0; i < total; i++) {
        if (flash[i] > 0) flash[i] = Math.max(0, flash[i] - dt);
      }
      // Gates already behind where the step begins are gone by: it can't fly through them any more.
      if (ctx.first && forgiving) {
        while (rt.gateIndex < total && isBehind(pos, goal.gates[rt.gateIndex], anchor, groundAt)) status[rt.gateIndex++] = 'missed';
      }
      if (rt.gateIndex < total) {
        const g = goal.gates[rt.gateIndex];
        const center = anchorToWorld(anchor, g.at, groundAt);
        const heading = wrapAngle(anchor.heading + (g.headingOffset ?? 0));
        const pitch = g.pitch ?? 0;
        const result = gateCrossResult(prevPos, pos, center, heading, pitch, g.radius, directional, forgiving);
        if (result === 'passed') {
          const passedIndex = rt.gateIndex;
          status[passedIndex] = 'passed';
          flash[passedIndex] = GATE_FLASH_SECONDS;
          rt.gateIndex++;
          ctx.onGatePassed(passedIndex, total);
        } else if (result === 'missed') {
          status[rt.gateIndex] = 'missed';
          flash[rt.gateIndex] = 1.2;
          rt.gateIndex++;
        }
      }
      const passedCount = status.filter((s) => s === 'passed').length;
      params.gatesDone = passedCount;
      params.gatesTotal = total;
      for (let i = 0; i < total; i++) {
        const g = goal.gates[i];
        if (i < rt.gateIndex) {
          if (flash[i] <= 0) continue;
          markers.push(makeGateMarker(`${idPrefix}-gate-${i}`, status[i] === 'passed' ? 'passed' : 'warning', g, anchor, groundAt));
          continue;
        }
        if (i > rt.gateIndex + 1) continue;
        markers.push(makeGateMarker(`${idPrefix}-gate-${i}`, i === rt.gateIndex ? 'active' : 'next', g, anchor, groundAt));
      }
      return { done: rt.gateIndex >= total, progress: clamp01(rt.gateIndex / total) };
    }

    case 'altitude': {
      const okMin = (goal.minAgl === undefined || agl >= goal.minAgl) && (goal.onGround === undefined || state.onGround === goal.onGround);
      const okMax = goal.maxAgl === undefined || agl <= goal.maxAgl;
      params.agl = Math.round(agl);
      return holdCheck(okMin && okMax, goal.holdSeconds);
    }

    case 'speed': {
      const v = (goal.speedKind ?? 'ground') === 'air' ? airSpeed : groundSpeed;
      const okMin = goal.min === undefined || v >= goal.min;
      const okMax = goal.max === undefined || v <= goal.max;
      return holdCheck(okMin && okMax, goal.holdSeconds);
    }

    case 'heading': {
      const h = aircraftHeading(state);
      if (goal.turnDelta !== undefined) {
        if (rt.lastHeading !== undefined) {
          const delta = wrapAngle(h - rt.lastHeading);
          // Accumulate progress along the requested turn direction.
          if (Math.sign(delta) === Math.sign(goal.turnDelta)) rt.turnAccum += delta;
        }
        rt.lastHeading = h;
        const progress = clamp01(Math.abs(rt.turnAccum) / Math.max(1e-6, Math.abs(goal.turnDelta)));
        return { done: Math.abs(rt.turnAccum) >= Math.abs(goal.turnDelta) - 1e-3, progress };
      }
      const target = wrapAngle(anchor.heading + (goal.targetOffset ?? 0));
      const tol = goal.tolerance ?? (15 * Math.PI / 180);
      const ok = Math.abs(wrapAngle(h - target)) <= tol;
      return holdCheck(ok, goal.holdSeconds);
    }

    case 'hover': {
      const center = anchorToWorld(anchor, goal.center, groundAt);
      const dx = pos[0] - center[0];
      const dz = pos[2] - center[2];
      const inRadius = dx * dx + dz * dz <= goal.radius * goal.radius;
      const inAlt = agl >= goal.minAgl && agl <= goal.maxAgl;
      const slowH = groundSpeed <= goal.maxSpeed;
      const slowV = goal.maxVerticalSpeed === undefined || Math.abs(state.velocity[1]) <= goal.maxVerticalSpeed;
      let okYaw = true;
      if (goal.yawRelativeToPilot !== undefined) {
        const pilot = anchor.pilot ?? map.pilot;
        const fromPilot = Math.atan2(pos[0] - pilot[0], pos[2] - pilot[2]);
        const desired = wrapAngle(fromPilot + goal.yawRelativeToPilot);
        const tol = goal.yawTolerance ?? (30 * Math.PI / 180);
        okYaw = Math.abs(wrapAngle(aircraftHeading(state) - desired)) <= tol;
      }
      const res = holdCheck(!state.onGround && inRadius && inAlt && slowH && slowV && okYaw, goal.holdSeconds);
      const midY = groundAt(center[0], center[2]) + (goal.minAgl + goal.maxAgl) / 2;
      markers.push({
        id: `${idPrefix}-hover`,
        kind: 'volume',
        state: res.done ? 'passed' : 'active',
        position: [center[0], midY, center[2]],
        radius: goal.radius,
        size: [goal.radius * 2, goal.maxAgl - goal.minAgl, goal.radius * 2],
        progress: res.progress,
      });
      return res;
    }

    case 'landing': {
      const { inside, worldCenter, heading } = insideZone(pos, goal.zone, anchor, groundAt);
      const maxSink = goal.maxSinkRate ?? 3.5;
      const stopSpeed = goal.stopSpeed ?? 1.5;
      const maxThrottle = goal.maxThrottle ?? 0.15;
      // Detect a clean touchdown inside the zone (or already gently rolling inside).
      if (!rt.wasOnGround && state.onGround && !state.crashed && inside && -state.velocity[1] <= maxSink) {
        rt.touchedDown = true;
      } else if (state.onGround && !state.crashed && inside && groundSpeed <= stopSpeed) {
        rt.touchedDown = true;
      }
      rt.wasOnGround = state.onGround;
      const ok = rt.touchedDown && state.onGround && !state.crashed && inside
        && groundSpeed <= stopSpeed && controls.throttle <= maxThrottle;
      const res = holdCheck(ok, goal.holdSeconds ?? 0.8);
      markers.push({
        id: `${idPrefix}-landing`,
        kind: 'zone',
        state: res.done ? 'passed' : 'active',
        position: worldCenter,
        heading,
        shape: goal.zone.shape,
        size: goal.zone.size,
        radius: goal.zone.shape === 'circle' ? goal.zone.size[0] : undefined,
        progress: res.progress,
      });
      return res;
    }

    case 'pursuit': {
      const loop = goal.loop ?? true;
      const worldPts = goal.waypoints.map((w) => anchorToWorld(anchor, w, groundAt));
      const totalLen = pathLength(worldPts, loop);
      const segCount = Math.max(1, loop ? worldPts.length : worldPts.length - 1);
      const distToU = (d: number) => (d / totalLen) * segCount;

      const orbPos = sampleSpline(worldPts, loop, distToU(rt.orbDist));
      const aheadPos = sampleSpline(worldPts, loop, distToU(rt.orbDist + 2));
      const tx = aheadPos[0] - orbPos[0], ty = aheadPos[1] - orbPos[1], tz = aheadPos[2] - orbPos[2];
      const tLen = Math.hypot(tx, ty, tz) || 1;
      const nx = tx / tLen, ny = ty / tLen, nz = tz / tLen;

      const dx = orbPos[0] - pos[0], dy = orbPos[1] - pos[1], dz = orbPos[2] - pos[2];
      const dist = Math.hypot(dx, dy, dz);
      const lead = dx * nx + dy * ny + dz * nz;
      const inRange = !state.crashed && dist <= goal.captureRadius;
      if (inRange) rt.orbCaptured = Math.min(goal.targetSeconds, rt.orbCaptured + dt);

      // Adaptive rubber-banding: slow down if the pilot falls behind, pull ahead if overtaken.
      const minSpeed = goal.minSpeed ?? goal.baseSpeed * 0.72;
      const maxSpeed = goal.maxSpeed ?? goal.baseSpeed * 1.35;
      let orbSpeed = goal.baseSpeed;
      if (lead > goal.captureRadius * 1.3) orbSpeed = minSpeed;
      else if (lead < goal.captureRadius * 0.25) orbSpeed = maxSpeed;
      rt.orbDist += orbSpeed * dt;
      if (loop) rt.orbDist = ((rt.orbDist % totalLen) + totalLen) % totalLen;
      else rt.orbDist = Math.min(totalLen, rt.orbDist);

      const progress = clamp01(rt.orbCaptured / Math.max(1e-6, goal.targetSeconds));
      const remaining = Math.max(0, Math.ceil((goal.targetSeconds - rt.orbCaptured) * 10) / 10);
      params.holdLeft = remaining.toFixed(1);

      // Emit the 3D orb + a short preview ribbon trail along the upcoming curve.
      markers.push({
        id: `${idPrefix}-orb`,
        kind: 'orb',
        state: inRange ? 'passed' : 'active',
        position: orbPos,
        radius: Math.max(1.1, Math.min(3.2, goal.captureRadius * 0.14)),
        progress,
      });
      // Emit a smooth hazy glowing 3D guide line along the upcoming pursuit spline.
      const guideAhead = Math.max(24, goal.baseSpeed * 4.5);
      const guideBehind = Math.max(8, goal.baseSpeed * 1.2);
      const guideSamples = 22;
      const guidePts: Vec3[] = [];
      for (let k = 0; k <= guideSamples; k++) {
        const d = rt.orbDist - guideBehind + (k / guideSamples) * (guideBehind + guideAhead);
        guidePts.push(sampleSpline(worldPts, loop, distToU(d)));
      }
      markers.push({
        id: `${idPrefix}-orb-guide`,
        kind: 'guide',
        state: inRange ? 'passed' : 'active',
        position: orbPos,
        points: guidePts,
      });

      return { done: rt.orbCaptured >= goal.targetSeconds - 1e-6, progress };
    }

    case 'all': {
      const children = rt.children!;
      if (goal.goals.length === 0) return { done: true, progress: 1 };
      if (goal.sequential) {
        if (rt.seqIndex < goal.goals.length) {
          const cur = evaluateGoal(goal.goals[rt.seqIndex], children[rt.seqIndex], ctx, `${idPrefix}-${rt.seqIndex}`);
          if (cur.done) rt.seqIndex++;
          const prog = (rt.seqIndex + (!cur.done && rt.seqIndex < goal.goals.length ? cur.progress : 0)) / goal.goals.length;
          return { done: rt.seqIndex >= goal.goals.length, progress: clamp01(prog) };
        }
        return { done: true, progress: 1 };
      }
      let allDone = true;
      let sum = 0;
      for (let i = 0; i < goal.goals.length; i++) {
        const res = evaluateGoal(goal.goals[i], children[i], ctx, `${idPrefix}-${i}`);
        if (!res.done) allDone = false;
        sum += res.progress;
      }
      if (goal.holdSeconds) return holdCheck(allDone, goal.holdSeconds);
      return { done: allDone, progress: clamp01(sum / goal.goals.length) };
    }

    case 'any': {
      const children = rt.children!;
      if (goal.goals.length === 0) return { done: true, progress: 1 };
      let anyDone = false;
      let best = 0;
      for (let i = 0; i < goal.goals.length; i++) {
        const res = evaluateGoal(goal.goals[i], children[i], ctx, `${idPrefix}-${i}`);
        if (res.done) anyDone = true;
        if (res.progress > best) best = res.progress;
      }
      if (goal.holdSeconds) return holdCheck(anyDone, goal.holdSeconds);
      return { done: anyDone, progress: best };
    }
  }
}

export class TrainingRunner {
  readonly lesson: LessonDefinition;
  readonly map: FieldMap;
  private readonly groundAt: (x: number, z: number) => number;
  private readonly nextTutorialId: string | null;
  private readonly listeners = new Set<(e: TrainingEvent) => void>();

  private phase: TrainingPhase = 'running';
  private stepIndex = 0;
  private stepTime = 0;
  private phaseTimer = 0;
  /** Seconds the control asked for has not been moved that way (helpInFront). */
  private idleTime = 0;
  private elapsed = 0;
  private attempts = 1;
  private stepRetries = 0;
  private goalRt!: GoalRuntime;
  private pathStates: ('pending' | 'passed' | 'missed')[][] = [];
  private stepScores: ScoreItem[][] = [];
  private prevPos: Vec3 | undefined;
  private failKey: string | null = null;
  /** Seconds since the scene began (LessonStep.sceneStart), for the timeout fail. */
  private sceneTime = 0;
  /** The scene began dark: seconds so, frames in a row that were steady, and seconds of its fade in, which its next steps don't cut. */
  private fadingIn: { dark: number; steady: number; clear: number } | null = null;
  /** Put in the air where nothing holds it up yet (a drone, a helicopter): the world stands still until the lever does. Seconds so. */
  private heldFor: number | null = null;
  /** The player asked to go elsewhere: done once the view is dark, `left` seconds from now. */
  private leaving: { to: 'next' | 'retry' | 'start'; left: number } | null = null;
  private lastSnapshot!: TrainingSnapshot;
  private readonly autopilot = new Autopilot();
  /** The pause menu was opened during the step (the 'pause' goal). */
  private pausedInStep = false;
  /** A byHand step: seconds the player moved its control so far. */
  private handTime = 0;

  constructor(
    lesson: LessonDefinition,
    map: FieldMap,
    groundAt: (x: number, z: number) => number,
    nextTutorialId: string | null = null,
  ) {
    if (lesson.steps.length === 0) throw new Error(`Lesson ${lesson.id} has no steps`);
    this.lesson = lesson;
    this.map = map;
    this.groundAt = groundAt;
    this.nextTutorialId = nextTutorialId;
    this.stepScores = lesson.steps.map(() => []);
    this.enterStep(0, false);
  }

  on(listener: (e: TrainingEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit(event: TrainingEvent) {
    for (const l of this.listeners) l(event);
  }

  get currentStep(): LessonStep {
    return this.lesson.steps[this.stepIndex];
  }

  /** World spawn for the current step's checkpoint (or lesson spawn). */
  currentCheckpoint(): ResolvedSpawn {
    return resolveSpawnPose(this.map, this.currentStep.checkpoint ?? this.lesson.spawn, this.groundAt);
  }

  /** Starts (or restarts) the lesson from step 0 and requests the initial spawn. */
  /** Leave out the lesson's opening intro steps (meeting the controls): the pilot knows them. */
  skipIntro = false;

  start(): ResolvedSpawn {
    this.elapsed = 0;
    this.sceneTime = 0;
    this.attempts = 1;
    this.stepRetries = 0;
    const steps = this.lesson.steps;
    let first = 0;
    while (this.skipIntro && first < steps.length - 1 && steps[first].intro) first++;
    // Left out, not failed: nothing to earn there.
    this.stepScores = steps.map((step, i) => (i < first ? [{ labelKey: step.scoreLabelKey ?? 'step', earned: 0, possible: 0 }] : []));
    this.enterStep(first, false);
    return this.requestSpawn();
  }

  /** Asks for the aircraft at the step's checkpoint. A drone or helicopter in the air waits there for its throttle, but in a step that only shows. */
  private requestSpawn(): ResolvedSpawn {
    const spawn = this.currentCheckpoint();
    this.heldFor = HOVERING.has(this.lesson.track) && !this.currentStep.freeze && (spawn.options?.agl ?? 0) > 0 ? 0 : null;
    this.emit({ type: 'spawn_requested', spawn });
    this.lastSnapshot = { ...this.lastSnapshot, ...this.heldNow() };
    return spawn;
  }

  /** What the snapshot says of an air start's wait: not in its first moment, so a lever already up shows nothing. */
  private heldNow(): Pick<TrainingSnapshot, 'freeze' | 'held' | 'banner' | 'controlHint' | 'alsoHints'> {
    const held = this.heldFor !== null, asked = held && this.heldFor! >= HELD_ASKS;
    return {
      freeze: held || this.still(),
      held,
      banner: asked ? 'raiseToFly' : this.bannerNow(),
      controlHint: asked ? { control: this.lesson.track === 'fpvDrone' ? 'throttle' : 'collective', direction: 1 } : this.hintNow(),
      alsoHints: asked ? [] : this.currentStep.alsoHints ?? [],
    };
  }

  /** The air start still waits: the lever is below the hover. One the step locks is not the player's to raise. */
  private waits(controls: Controls, hoverLever: number): boolean {
    if (this.currentStep.lockControls?.some((c) => c === 'throttle' || c === 'collective')) return false;
    return (controls.aux?.collective ?? controls.throttle) < hoverLever * HOVER_SHARE;
  }

  /** Resets only the current step back to its checkpoint. */
  restartStep(): ResolvedSpawn {
    this.attempts++;
    this.stepRetries++;
    const scene = this.sceneStartOf(this.stepIndex);
    const faded = this.lessonFades();
    this.enterStep(scene ?? this.stepIndex, false, true);
    if (faded) this.fadeIn();
    return this.requestSpawn();
  }

  /** The player opened the pause menu (the 'pause' goal passes on the next update). */
  notePause() {
    if (this.phase === 'running') this.pausedInStep = true;
  }

  /** The first step of the scene the step is in, or null in a lesson without scenes. */
  private sceneStartOf(index: number): number | null {
    for (let i = index; i >= 0; i--) if (this.lesson.steps[i].sceneStart) return i;
    return null;
  }

  /** Whether the lesson changes scenes with fades (so its resets fade too). */
  private lessonFades(): boolean {
    return this.lesson.steps.some((step) => step.fade);
  }

  /**
   * The player skips the step, tries it again or starts the lesson over: at once, or once the
   * view has gone dark where that changes the scene.
   */
  goTo(to: 'next' | 'retry' | 'start') {
    if (this.leaving) return;
    const next = this.lesson.steps.find((step, i) => i > this.stepIndex && (this.headset || !step.headsetOnly));
    if (this.phase === 'lesson_complete' || !(to === 'next' ? next?.fade : this.lessonFades())) this.arrive(to);
    else this.leaving = { to, left: FADE_SECONDS * (1 - this.darkness()) };
  }

  private arrive(to: 'next' | 'retry' | 'start') {
    this.leaving = null;
    if (to === 'next') this.skipStep();
    else if (to === 'retry') this.restartStep();
    else {
      this.start();
      if (this.lessonFades()) this.fadeIn();
    }
  }

  private fadeIn() {
    this.fadingIn = { dark: 0, steady: 0, clear: 0 };
    this.lastSnapshot = { ...this.lastSnapshot, fade: 1 };
  }

  private stepFadeIn(dt: number) {
    const f = this.fadingIn;
    if (!f) return;
    f.dark += dt;
    f.steady = dt <= STEADY_FRAME ? f.steady + 1 : 0;
    if (f.clear > 0 || f.dark >= DARK_MOST || (f.dark >= FADE_HOLD_SECONDS && f.steady >= STEADY_FRAMES)) f.clear += Math.min(dt, FADE_STEP);
    if (f.clear >= FADE_SECONDS) this.fadingIn = null;
  }

  /** The seconds left of a wait that ends in the dark, dt later: its last frame, at 0, is drawn black before anything moves. */
  private fadeOut(left: number, dt: number): number {
    return Math.max(0, left - dt, Math.min(left, FADE_SECONDS) - FADE_STEP);
  }

  /** How dark the view is now (TrainingSnapshot.fade): slow to begin and to end. */
  private fadeNow(): number {
    const x = this.darkness();
    return x * x * (3 - 2 * x) * (this.phase === 'lesson_complete' ? END_DARK : 1);
  }

  /** The lesson's last second (END_SECONDS): graded already, only the view darkens. */
  private stepEnding(dt: number) {
    if (this.phaseTimer <= 0) return;
    this.phaseTimer = Math.max(0, this.phaseTimer - Math.min(dt, FADE_STEP));
    this.lastSnapshot = { ...this.lastSnapshot, fade: this.fadeNow(), resultShown: this.phaseTimer <= 0 };
  }

  /** The same, even over time. */
  private darkness(): number {
    const out = (left: number) => Math.min(1, Math.max(0, 1 - left / FADE_SECONDS));
    if (this.leaving) return out(this.leaving.left);
    if (this.phase === 'lesson_complete') return 1 - this.phaseTimer / END_SECONDS;
    const clearing = this.fadingIn ? 1 - this.fadingIn.clear / FADE_SECONDS : 0;
    const goes = this.phase === 'step_complete' ? this.lesson.steps[this.stepIndex + 1]?.fade : this.phase === 'failed' && this.lessonFades();
    return goes ? Math.max(clearing, out(this.phaseTimer)) : clearing;
  }

  /** The big message now. */
  private bannerNow(): string | null {
    const step = this.currentStep;
    if (this.phase === 'running') return step.banner ?? null;
    if (this.phase === 'step_complete') return step.after?.textKey ?? null;
    return null;
  }

  /** Played in a headset (LessonStep.headsetOnly); left out: the one just passed over. */
  private headset = false;
  private leftOut: number | null = null;

  /** Into the headset or out of it. One entered right after a headset's step was left out goes back to it. */
  setHeadset(on: boolean) {
    if (on === this.headset) return;
    this.headset = on;
    if (this.phase !== 'running') return;
    if (on && this.leftOut === this.stepIndex - 1) this.enterStep(this.leftOut, false);
    else if (!on && this.currentStep.headsetOnly) this.enterStep(this.stepIndex, true);
  }

  /** Advances to the next step (awards 0 points for the skipped step). */
  skipStep() {
    if (this.phase === 'lesson_complete') return;
    this.recordStepScore(this.stepIndex, true);
    if (this.stepIndex + 1 < this.lesson.steps.length) {
      this.enterStep(this.stepIndex + 1, true);
    } else {
      this.completeLesson();
    }
  }

  snapshot(): TrainingSnapshot {
    return this.lastSnapshot;
  }

  /** Neutralises any controls locked by the current step (e.g. throttle during pre-flight checks). */
  /**
   * The controls the aircraft flies on this step: the locked ones neutral, and the ones the
   * step's autopilot holds flown by it (given the aircraft's state and the frame's seconds).
   */
  filterControls(controls: Controls, state?: AircraftState, dt = 0): Controls {
    if (this.phase === 'lesson_complete') return state ? this.flyEnding(controls, state, dt) : controls;
    // Locked first: the autopilot then flies what it holds, locked or not. Nothing flies while
    // the aircraft stands still: only the part taught moves.
    const holds = this.still() ? undefined : this.currentStep.autopilot;
    const free = this.lockedOut(controls);
    return holds?.length && state ? this.autopilot.apply(holds, free, state, dt) : free;
  }

  /** In the lesson's last second nobody has to fly: in the air the autopilot holds it level, so it does not crash. */
  private flyEnding(controls: Controls, state: AircraftState, dt: number): Controls {
    if (state.onGround) return controls;
    const plane = this.lesson.track === 'rcPlane' || this.lesson.track === 'realPlane';
    return plane
      ? this.autopilot.apply(['wings', 'height', 'speed'], { ...controls, yaw: 0 }, state, dt)
      : this.autopilot.apply(['hover'], { ...controls, roll: 0, pitch: 0, yaw: 0 }, state, dt);
  }

  /** The aircraft stands still now: a step with freeze, and its `after` line. */
  private still(): boolean {
    const step = this.currentStep;
    return !!step.freeze && (this.phase === 'running' || (this.phase === 'step_complete' && !!step.after));
  }

  /** The step's control hint; when it asks for both ways and one is done, the other. */
  private hintNow(): ControlHint | null {
    const { goal, controlHint } = this.currentStep;
    if (!controlHint || this.phase !== 'running' || goal.kind !== 'control' || goal.bothWays === undefined) return controlHint ?? null;
    const [plus, minus] = this.goalRt.sides.map((s) => s > 0 && s >= (goal.holdSeconds ?? 0));
    return plus === minus ? controlHint : { ...controlHint, direction: plus ? -1 : 1 };
  }

  /** The player moves the step's control the way asked, as far as its goal wants. */
  private moving(step: LessonStep, hint: ControlHint | null | undefined, controls: Controls): boolean {
    const { goal } = step;
    const far = goal.kind !== 'control' ? MEET_THROW : goal.bothWays ?? goal.absMin ?? Math.abs(goal.min ?? goal.max ?? MEET_THROW);
    return this.movedBy(hint, controls, far);
  }

  /** The hint's control is at least this far its way. */
  private movedBy(hint: ControlHint | null | undefined, controls: Controls, far: number): boolean {
    const value = hint && readControlValue(controls, hint.control);
    if (!hint || typeof value !== 'number') return false;
    return (hint.direction === 0 ? Math.abs(value) : value * hint.direction) >= far;
  }

  /** A byHand step whose control the player has not moved yet. */
  private waitsForHand(): boolean {
    return !!this.currentStep.byHand && this.handTime < HAND_SECONDS;
  }

  /** The step's line has been read and the player already makes the next step's move: no need to wait it out. */
  private movingOn(controls: Controls): boolean {
    const next = this.lesson.steps[this.stepIndex + 1], { after } = this.currentStep;
    if (!next?.intro || next.fade || !next.controlHint) return false;
    const shown = (after?.seconds ?? STEP_COMPLETE_PAUSE) - this.phaseTimer;
    return shown >= (after ? READ_SECONDS : MOVING_ON_SECONDS) && this.moving(next, next.controlHint, controls);
  }

  /** The controls with the step's locked ones neutral. */
  private lockedOut(controls: Controls): Controls {
    const locked = this.currentStep.lockControls;
    if (!locked?.length) return controls;
    const out: Controls = {
      roll: controls.roll,
      pitch: controls.pitch,
      yaw: controls.yaw,
      throttle: controls.throttle,
      ...(controls.aux ? { aux: { ...controls.aux } } : {}),
    };
    for (const name of locked) {
      if (name === 'roll' || name === 'pitch' || name === 'yaw' || name === 'throttle') {
        out[name] = 0;
      } else if (out.aux && name in out.aux) {
        out.aux[name] = 0;
      }
    }
    return out;
  }

  private courseGuideCache = new Map<string, TrainingMarker | null>();

  private enterStep(index: number, allowTeleport: boolean, keepRetries = false) {
    this.leftOut = null;
    if (this.lesson.steps[index].headsetOnly && !this.headset) {
      this.emit({ type: 'step_left_out', stepId: this.lesson.steps[index].id });
      this.leftOut = index++;
    }
    this.stepIndex = index;
    this.phase = 'running';
    this.stepTime = 0;
    this.phaseTimer = 0;
    this.idleTime = 0;
    this.failKey = null;
    this.prevPos = undefined;
    if (!keepRetries) this.stepRetries = 0;
    const step = this.lesson.steps[index];
    this.pausedInStep = false;
    this.handTime = 0;
    if (step.sceneStart) this.sceneTime = 0;
    this.leaving = null;
    if (step.fade) this.fadingIn = { dark: 0, steady: 0, clear: 0 };
    // Moved by the lesson: the autopilot's aims are taken again where it now is.
    if (step.sceneStart || step.teleportOnEnter || index === 0) this.autopilot.reset();
    this.goalRt = createGoalRuntime(step.goal);
    this.pathStates = (step.markers ?? []).map((m) =>
      m.kind === 'path' ? Array.from({ length: Math.max(0, m.points.length - 1) }, () => 'pending') : []);
    this.emit({ type: 'step_started', stepIndex: index, stepId: step.id });
    if (allowTeleport && step.teleportOnEnter && step.checkpoint) this.requestSpawn();
    const initMarkers = this.previewMarkersForStep(index, false);
    const courseGuide = this.buildCourseGuide(index);
    if (courseGuide) initMarkers.push(courseGuide);
    this.appendUpcomingMarkers(index, initMarkers);
    this.lastSnapshot = this.buildSnapshot(0, initMarkers, {}, null);
  }

  /** Gate guide anchor point: wheel height for ground strip gates, gate center for sky gates. */
  private gateGuidePoint(anchor: MapAnchor, g: GateSpec): Vec3 {
    const w = anchorToWorld(anchor, g.at, this.groundAt);
    const gy = this.groundAt(w[0], w[2]);
    return g.at[1] <= 3.5 && g.at[1] <= g.radius ? [w[0], gy + 0.18, w[2]] : w;
  }

  /**
   * Builds ONE continuous, static 3D guide spline across the entire contiguous flight segment
   * containing `forStepIndex` (between teleport/control/pursuit boundaries), so the neon guide
   * tube never changes shape or disappears behind the aircraft as you pass gates.
   */
  private buildCourseGuide(forStepIndex: number): TrainingMarker | null {
    const cur = this.lesson.steps[forStepIndex];
    if (!cur || cur.goal.kind === 'control' || cur.goal.kind === 'pursuit') return null;

    let segStart = forStepIndex;
    while (segStart > 0) {
      const prev = this.lesson.steps[segStart - 1];
      const here = this.lesson.steps[segStart];
      if (here.teleportOnEnter || prev.goal.kind === 'control' || prev.goal.kind === 'pursuit') break;
      segStart--;
    }
    let segEnd = forStepIndex;
    while (segEnd + 1 < this.lesson.steps.length) {
      const next = this.lesson.steps[segEnd + 1];
      if (next.teleportOnEnter || next.goal.kind === 'control' || next.goal.kind === 'pursuit') break;
      segEnd++;
    }

    const cacheKey = `${segStart}-${segEnd}`;
    if (this.courseGuideCache.has(cacheKey)) return this.courseGuideCache.get(cacheKey)!;

    let hasGuideData = false;
    for (let k = segStart; k <= segEnd; k++) {
      const s = this.lesson.steps[k];
      if ((s.guidePath && s.guidePath.length >= 2) || (s.goal.kind === 'gateSequence' && s.goal.gates.length > 0)) {
        hasGuideData = true;
        break;
      }
    }
    if (!hasGuideData) {
      this.courseGuideCache.set(cacheKey, null);
      return null;
    }

    const ctrl: Vec3[] = [];
    const pushDedup = (pt: Vec3) => {
      const prev = ctrl[ctrl.length - 1];
      if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]) > 4) {
        ctrl.push(pt);
      }
    };

    // Start 1 m in front of the aircraft's initial spawn (wheel height on ground, slightly below in air)
    // so the tube never intersects the nose, gear, or cockpit camera.
    const firstStep = this.lesson.steps[segStart];
    const startPose = resolveSpawnPose(this.map, firstStep.checkpoint ?? this.lesson.spawn, this.groundAt);
    const startX = startPose.at[0] + Math.sin(startPose.heading);
    const startZ = startPose.at[2] + Math.cos(startPose.heading);
    const startGround = this.groundAt(startX, startZ);
    const startAgl = startPose.options?.agl ?? 0;
    const startY = startAgl > 1
      ? Math.max(startGround + 0.18, startPose.at[1] + startAgl - 0.25)
      : startGround + 0.16;
    pushDedup([startX, startY, startZ]);

    let lastGate: { anchor: MapAnchor; gate: GateSpec } | null = null;
    for (let k = segStart; k <= segEnd; k++) {
      const s = this.lesson.steps[k];
      const a = resolveAnchor(this.map, s.checkpoint ?? this.lesson.spawn);
      if (s.guidePath && s.guidePath.length >= 2) {
        for (const p of s.guidePath) pushDedup(anchorToWorld(a, p, this.groundAt));
        lastGate = null;
      } else if (s.goal.kind === 'gateSequence' && s.goal.gates.length > 0) {
        for (const g of s.goal.gates) {
          pushDedup(this.gateGuidePoint(a, g));
          lastGate = { anchor: a, gate: g };
        }
      } else if (s.goal.kind === 'zone' && s.goal.onGround) {
        // Lead ground taxi guides cleanly into the center of the stop box.
        const zc = anchorToWorld(a, s.goal.zone.center, this.groundAt);
        pushDedup([zc[0], this.groundAt(zc[0], zc[2]) + 0.16, zc[2]]);
        lastGate = null;
      }
    }

    // Add a short clean exit tail past the final gate so the beam exits straight through the last ring.
    if (lastGate && ctrl.length >= 2) {
      const wLast = ctrl[ctrl.length - 1];
      const hLast = wrapAngle(lastGate.anchor.heading + (lastGate.gate.headingOffset ?? 0));
      const tail = Math.min(30, Math.max(12, lastGate.gate.radius * 1.6));
      const tx = wLast[0] + Math.sin(hLast) * tail;
      const tz = wLast[2] + Math.cos(hLast) * tail;
      pushDedup([tx, Math.max(wLast[1], this.groundAt(tx, tz) + 0.18), tz]);
    }

    if (ctrl.length < 2) {
      this.courseGuideCache.set(cacheKey, null);
      return null;
    }

    const samples = Math.min(48, Math.max(18, (ctrl.length - 1) * 8));
    const pts: Vec3[] = [];
    for (let s = 0; s <= samples; s++) {
      pts.push(sampleSpline(ctrl, false, (s / samples) * (ctrl.length - 1)));
    }
    const marker: TrainingMarker = {
      id: `course-guide-${cacheKey}`,
      kind: 'guide',
      state: 'active',
      position: pts[0],
      points: pts,
    };
    this.courseGuideCache.set(cacheKey, marker);
    return marker;
  }

  /** Appends upcoming contiguous steps' gates/zones ('next') so the pilot sees the course ahead. */
  private appendUpcomingMarkers(fromIndex: number, markers: TrainingMarker[]) {
    const current = this.lesson.steps[fromIndex];
    if (!current || current.goal.kind === 'control' || current.goal.kind === 'pursuit') return;

    const maxLookahead = Math.min(this.lesson.steps.length - 1, fromIndex + 2);
    for (let k = fromIndex + 1; k <= maxLookahead; k++) {
      const next = this.lesson.steps[k];
      if (next.teleportOnEnter || next.goal.kind === 'control' || next.goal.kind === 'pursuit') break;
      const nextAnchor = resolveAnchor(this.map, next.checkpoint ?? this.lesson.spawn);

      const goal = next.goal;
      if (goal.kind === 'gateSequence' && goal.gates.length > 0) {
        for (let i = 0; i < goal.gates.length; i++) {
          markers.push(makeGateMarker(`${next.id}-ahead-gate-${i}`, 'next', goal.gates[i], nextAnchor, this.groundAt));
        }
      } else if (goal.kind === 'zone' || goal.kind === 'landing') {
        const z = goal.zone;
        markers.push({
          id: `${next.id}-ahead-zone`,
          kind: 'zone',
          state: 'next',
          position: anchorToWorld(nextAnchor, z.center, this.groundAt),
          heading: wrapAngle(nextAnchor.heading + (z.headingOffset ?? 0)),
          shape: z.shape,
          size: z.size,
          radius: z.shape === 'circle' ? z.size[0] : undefined,
        });
      } else if (goal.kind === 'hover') {
        const c = anchorToWorld(nextAnchor, goal.center, this.groundAt);
        markers.push({
          id: `${next.id}-ahead-hover`,
          kind: 'volume',
          state: 'next',
          position: [c[0], this.groundAt(c[0], c[2]) + (goal.minAgl + goal.maxAgl) / 2, c[2]],
          radius: goal.radius,
          size: [goal.radius * 2, goal.maxAgl - goal.minAgl, goal.radius * 2],
          progress: 0,
        });
      }
    }
  }

  /** Builds static preview markers for a step so transitions never leave an empty sky. */
  private previewMarkersForStep(index: number, asNext: boolean): TrainingMarker[] {
    const step = this.lesson.steps[index];
    if (!step) return [];
    const anchor = resolveAnchor(this.map, step.checkpoint ?? this.lesson.spawn);
    const out: TrainingMarker[] = [];

    const goal = step.goal;
    if (goal.kind === 'gateSequence' && goal.gates.length > 0) {
      const count = Math.min(2, goal.gates.length);
      for (let i = 0; i < count; i++) {
        out.push(makeGateMarker(`${step.id}-preview-gate-${i}`, asNext || i > 0 ? 'next' : 'active', goal.gates[i], anchor, this.groundAt));
      }
    } else if (goal.kind === 'zone' || goal.kind === 'landing') {
      const z = goal.zone;
      out.push({
        id: `${step.id}-preview-zone`,
        kind: 'zone',
        state: asNext ? 'next' : 'active',
        position: anchorToWorld(anchor, z.center, this.groundAt),
        heading: wrapAngle(anchor.heading + (z.headingOffset ?? 0)),
        shape: z.shape,
        size: z.size,
        radius: z.shape === 'circle' ? z.size[0] : undefined,
      });
    } else if (goal.kind === 'hover') {
      const c = anchorToWorld(anchor, goal.center, this.groundAt);
      out.push({
        id: `${step.id}-preview-hover`,
        kind: 'volume',
        state: asNext ? 'next' : 'active',
        position: [c[0], this.groundAt(c[0], c[2]) + (goal.minAgl + goal.maxAgl) / 2, c[2]],
        radius: goal.radius,
        size: [goal.radius * 2, goal.maxAgl - goal.minAgl, goal.radius * 2],
        progress: 0,
      });
    }
    return out;
  }

  private recordStepScore(index: number, skipped: boolean) {
    const step = this.lesson.steps[index];
    const items: ScoreItem[] = [];
    // Gentle retry penalty: -15% per extra retry on this step, floored at 50% when completed.
    const retryFactor = skipped ? 0 : Math.max(0.5, 1 - 0.15 * this.stepRetries);

    // Path boxes (e.g. strip markers): scored proportionally to boxes hit.
    if (step.markers) {
      for (let i = 0; i < step.markers.length; i++) {
        const m = step.markers[i];
        if (m.kind === 'path' && m.weight && m.weight > 0) {
          const states = this.pathStates[i] ?? [];
          const total = Math.max(1, states.length);
          const count = skipped ? 0 : states.filter((s) => s === 'passed').length;
          items.push({
            labelKey: m.labelKey ?? 'boxes',
            earned: m.weight * (count / total) * retryFactor,
            possible: m.weight,
          });
        }
      }
    }

    // Main step goal: gateSequence scores proportionally to gates passed cleanly; other steps award full weight.
    if (step.goal.kind === 'gateSequence') {
      const possible = step.goal.weight ?? step.scoreWeight ?? 10;
      const total = Math.max(1, step.goal.gates.length);
      const passed = skipped ? 0 : (this.goalRt.gateStatus ?? []).filter((s) => s === 'passed').length;
      items.push({
        labelKey: step.goal.labelKey ?? step.scoreLabelKey ?? 'rings',
        earned: possible * (passed / total) * retryFactor,
        possible,
      });
    } else if (step.goal.kind === 'pursuit') {
      const possible = step.goal.weight ?? step.scoreWeight ?? 25;
      items.push({
        labelKey: step.goal.labelKey ?? step.scoreLabelKey ?? 'pursuit',
        earned: skipped ? 0 : possible * retryFactor,
        possible,
      });
    } else {
      const possible = step.scoreWeight ?? 10;
      items.push({
        labelKey: step.scoreLabelKey ?? 'step',
        earned: skipped ? 0 : possible * retryFactor,
        possible,
      });
    }
    this.stepScores[index] = items;
  }

  private computeGrade(): LessonGrade {
    const passScore = this.lesson.passScore ?? DEFAULT_PASS_SCORE;
    const grouped = new Map<string, { earned: number; possible: number }>();
    const add = (labelKey: string, earned: number, possible: number) => {
      const cur = grouped.get(labelKey);
      if (cur) { cur.earned += earned; cur.possible += possible; }
      else grouped.set(labelKey, { earned, possible });
    };
    for (let i = 0; i < this.lesson.steps.length; i++) {
      const recorded = this.stepScores[i];
      if (recorded.length > 0) {
        for (const item of recorded) add(item.labelKey, item.earned, item.possible);
      } else {
        // Upcoming or in-progress step: include its possible weight so live percentage stays grounded.
        const step = this.lesson.steps[i];
        if (step.markers) {
          for (const m of step.markers) {
            if (m.kind === 'path' && m.weight && m.weight > 0) add(m.labelKey ?? 'boxes', 0, m.weight);
          }
        }
        if (step.goal.kind === 'gateSequence') {
          add(step.goal.labelKey ?? step.scoreLabelKey ?? 'rings', 0, step.goal.weight ?? step.scoreWeight ?? 10);
        } else if (step.goal.kind === 'pursuit') {
          add(step.goal.labelKey ?? step.scoreLabelKey ?? 'pursuit', 0, step.goal.weight ?? step.scoreWeight ?? 25);
        } else {
          add(step.scoreLabelKey ?? 'step', 0, step.scoreWeight ?? 10);
        }
      }
    }
    let totalEarned = 0, totalPossible = 0;
    const breakdown: ScoreItem[] = [];
    for (const [labelKey, { earned, possible }] of grouped) {
      if (possible <= 0) continue; // ungraded steps (a checklist walk-through)
      totalEarned += earned;
      totalPossible += possible;
      breakdown.push({ labelKey, earned: Math.round(earned), possible: Math.round(possible) });
    }
    const score = totalPossible > 0 ? Math.round((100 * totalEarned) / totalPossible) : 100;
    return { score, passScore, passed: score >= passScore, breakdown };
  }

  /** Graded at once; the result shows after END_SECONDS. markers: those in view, which stay. */
  private completeLesson(markers: readonly TrainingMarker[] = []) {
    this.phase = 'lesson_complete';
    this.phaseTimer = END_SECONDS;
    this.heldFor = null;
    this.leaving = this.fadingIn = null;
    this.autopilot.reset();
    this.failKey = null;
    const grade = this.computeGrade();
    this.emit({
      type: 'lesson_completed',
      tutorialId: this.lesson.id,
      elapsed: this.elapsed,
      attempts: this.attempts,
      grade,
    });
    this.lastSnapshot = this.buildSnapshot(1, markers, {}, null);
  }

  private triggerFail(reasonKey: string) {
    if (this.phase !== 'running') return;
    this.phase = 'failed';
    this.failKey = reasonKey;
    this.phaseTimer = FAIL_RESET_DELAY;
    this.emit({ type: 'step_failed', stepIndex: this.stepIndex, reasonKey });
  }

  /**
   * Advances the lesson by `dt` seconds against the latest aircraft state and controls. hoverLever: the
   * model's (FlightModel.hoverLever), to end an air start's wait.
   */
  update(dt: number, state: AircraftState, controls: Controls, assist?: AssistLevel, hoverLever = 0.5): TrainingSnapshot {
    const step = this.currentStep;
    const anchor = resolveAnchor(this.map, step.checkpoint ?? this.lesson.spawn);

    if (this.phase === 'lesson_complete') {
      this.stepEnding(dt);
      return this.lastSnapshot;
    }

    if (this.leaving) {
      if (this.leaving.left <= 0) this.arrive(this.leaving.to);
      else {
        this.leaving.left = this.fadeOut(this.leaving.left, dt);
        this.lastSnapshot = { ...this.lastSnapshot, fade: this.fadeNow() };
      }
      return this.lastSnapshot;
    }

    this.stepFadeIn(dt);

    if (this.phase === 'step_complete') {
      const fades = this.lesson.steps[this.stepIndex + 1]?.fade, dark = this.phaseTimer <= 0;
      this.phaseTimer = fades ? this.fadeOut(this.phaseTimer, dt) : this.phaseTimer - dt;
      if ((fades ? dark : this.phaseTimer <= 0) || this.movingOn(controls)) {
        if (this.stepIndex + 1 < this.lesson.steps.length) {
          this.enterStep(this.stepIndex + 1, true);
        } else {
          this.completeLesson();
        }
      } else {
        this.lastSnapshot = { ...this.lastSnapshot, fade: this.fadeNow(), banner: this.bannerNow() };
      }
      return this.lastSnapshot;
    }

    if (this.phase === 'failed') {
      const fades = this.lessonFades(), dark = this.phaseTimer <= 0;
      this.phaseTimer = fades ? this.fadeOut(this.phaseTimer, dt) : this.phaseTimer - dt;
      if (fades ? dark : this.phaseTimer <= 0) {
        this.restartStep();
      } else {
        this.lastSnapshot = this.buildSnapshot(0, this.lastSnapshot.markers, {}, null);
      }
      return this.lastSnapshot;
    }

    // phase === 'running'
    // Held in the air: no clock, no fail and no goal until the player holds it up.
    if (this.heldFor !== null) {
      this.heldFor = this.waits(controls, hoverLever) ? this.heldFor + dt : null;
      this.lastSnapshot = { ...this.lastSnapshot, ...this.heldNow(), fade: this.fadeNow() };
      return this.lastSnapshot;
    }
    this.elapsed += dt;
    this.stepTime += dt;
    this.sceneTime += dt;

    const first = !this.prevPos;
    const prevPos: Vec3 = this.prevPos ?? [...state.position];
    this.prevPos = [...state.position];

    // Hard fail on crash.
    if (state.crashed) {
      this.triggerFail(state.inWater ? 'crashedWater' : 'crashed');
      this.lastSnapshot = this.buildSnapshot(0, this.lastSnapshot.markers, {}, null);
      return this.lastSnapshot;
    }

    // Soft step fail checks (e.g. straying outside lesson area, overshooting a stop box).
    if (step.fail) {
      for (const f of step.fail) {
        if (f.kind === 'maxDistance') {
          const d = Math.hypot(state.position[0] - anchor.position[0], state.position[2] - anchor.position[2]);
          if (d > f.radius) {
            this.triggerFail(f.reasonKey ?? 'outOfArea');
            this.lastSnapshot = this.buildSnapshot(0, this.lastSnapshot.markers, {}, null);
            return this.lastSnapshot;
          }
        } else if (f.kind === 'offGround' && !state.onGround) {
          this.triggerFail(f.reasonKey ?? 'leftGround');
          this.lastSnapshot = this.buildSnapshot(0, this.lastSnapshot.markers, {}, null);
          return this.lastSnapshot;
        } else if (f.kind === 'onGround' && state.onGround) {
          this.triggerFail(f.reasonKey ?? 'touchedGround');
          this.lastSnapshot = this.buildSnapshot(0, this.lastSnapshot.markers, {}, null);
          return this.lastSnapshot;
        } else if (f.kind === 'timeout' && this.sceneTime >= f.seconds) {
          this.triggerFail(f.reasonKey ?? 'timeout');
          this.lastSnapshot = this.buildSnapshot(0, this.lastSnapshot.markers, {}, null);
          return this.lastSnapshot;
        } else if (f.kind === 'overshoot') {
          const { localForward } = insideZone(state.position, f.zone, anchor, this.groundAt);
          const halfLength = f.zone.shape === 'circle' ? f.zone.size[0] : f.zone.size[2] / 2;
          const stopped = state.onGround && Math.hypot(...state.velocity) < STOPPED;
          if (localForward > halfLength + (stopped ? 0 : f.margin ?? 4)) {
            this.triggerFail(f.reasonKey ?? 'overshotBox');
            this.lastSnapshot = this.buildSnapshot(0, this.lastSnapshot.markers, {}, null);
            return this.lastSnapshot;
          }
        }
      }
    }

    // Build explicit static step markers (updating per-box passed/missed states) + evaluate goal.
    const markers: TrainingMarker[] = [];
    if (step.markers) {
      for (let i = 0; i < step.markers.length; i++) {
        const m = step.markers[i];
        if (m.kind === 'path') {
          const pts = m.points.map((p) => anchorToWorld(anchor, p, this.groundAt));
          const states = this.pathStates[i] ?? [];
          const radius = m.hitRadius ?? 4.5;
          for (let k = 0; k < pts.length - 1; k++) {
            if (states[k] !== 'pending') continue;
            const a = pts[k], b = pts[k + 1];
            const mx = (a[0] + b[0]) * 0.5;
            const my = (a[1] + b[1]) * 0.5;
            const mz = (a[2] + b[2]) * 0.5;
            const dx = state.position[0] - mx;
            const dz = state.position[2] - mz;
            const horiz = Math.hypot(dx, dz);
            const vert = Math.abs(state.position[1] - my);
            if (horiz <= radius && vert <= radius + 3) {
              states[k] = 'passed';
              continue;
            }
            // If the aircraft moves past this box along the path direction without hitting it, mark missed (orange).
            const sx = b[0] - a[0], sz = b[2] - a[2];
            const segLen = Math.hypot(sx, sz);
            if (segLen > 1e-4) {
              const along = (dx * sx + dz * sz) / segLen;
              if (along > radius) states[k] = 'missed';
            }
          }
          markers.push({
            id: `${step.id}-path-${i}`,
            kind: 'path',
            state: 'active',
            position: pts[0] ?? anchor.position,
            points: pts,
            pointsState: [...states],
          });
        }
      }
    }

    // Persistent static course guide across the whole contiguous flight segment (never deleted as you pass).
    const courseGuide = this.buildCourseGuide(this.stepIndex);
    if (courseGuide) markers.push(courseGuide);

    const params: Record<string, number | string> = {};
    const evalRes = evaluateGoal(step.goal, this.goalRt, {
      dt,
      state,
      prevPos,
      first,
      controls,
      anchor,
      map: this.map,
      groundAt: this.groundAt,
      markers,
      params,
      onGatePassed: (gateIndex, totalGates) => this.emit({ type: 'gate_passed', gateIndex, totalGates }),
      paused: this.pausedInStep,
    }, step.id);

    if (step.byHand && this.movedBy(step.controlHint, controls, HAND_THROW)) this.handTime += dt;
    if (evalRes.done && this.waitsForHand()) {
      if (step.goal.kind !== 'gateSequence') evalRes.done = false;
      else if (this.goalRt.gateStatus!.includes('missed')) {
        this.triggerFail('notByHand');
        this.lastSnapshot = this.buildSnapshot(0, markers, {}, null);
        return this.lastSnapshot;
      }
    }

    // Show upcoming contiguous steps' gates/zones ('next') ahead of crossing the current step's gates.
    if (!evalRes.done) {
      this.appendUpcomingMarkers(this.stepIndex, markers);
    }

    // Tutorial-only speed band evaluation (green when target speed reached, warning when too fast).
    let speedState: SpeedState | null = null;
    if (step.speedGuide) {
      const sg = step.speedGuide;
      const v = (sg.speedKind ?? 'ground') === 'air'
        ? Math.hypot(state.velocity[0], state.velocity[1], state.velocity[2])
        : Math.hypot(state.velocity[0], state.velocity[2]);
      const warnAt = sg.warnAbove ?? sg.max;
      speedState = v > warnAt ? 'high' : v >= sg.min ? 'ok' : 'low';
    }

    // Tutorial-only lateral steering guide (nudge rudder/roll back toward strip/taxiway centerline).
    let steerCue: SteerCue | null = null;
    if (step.trackGuide) {
      const tg = step.trackGuide;
      const guidePts = courseGuide?.points;
      let localRight: number;
      if (guidePts && guidePts.length >= 2) {
        localRight = lateralOffsetFromPolyline(state.position, guidePts);
      } else {
        const dx = state.position[0] - anchor.position[0];
        const dz = state.position[2] - anchor.position[2];
        const cos = Math.cos(anchor.heading);
        const sin = Math.sin(anchor.heading);
        localRight = dx * cos - dz * sin;
      }
      const drift = localRight - (tg.centerRight ?? 0);
      const soft = tg.softOffset ?? 2.8;
      const warn = tg.warnOffset ?? 5.0;
      if (Math.abs(drift) > soft) {
        steerCue = {
          control: tg.control ?? 'yaw',
          direction: drift > 0 ? -1 : 1,
          severity: Math.abs(drift) > warn ? 'warn' : 'gentle',
        };
      }
    }

    // Optional soft warning (non-fatal coaching cue).
    let warningKey: string | null = null;
    if (this.lesson.requireAssist && assist && assist !== this.lesson.requireAssist) {
      warningKey = 'assistMismatch';
    } else if (state.rotor?.lowRpm) {
      warningKey = 'lowRpm';
    } else if (state.rotor?.vortexRing) {
      warningKey = 'vortexRing';
    } else if (state.rotor?.lowG) {
      warningKey = 'lowG';
    } else if (!state.onGround && state.stall !== undefined && state.stall >= 0.85) {
      warningKey = 'stall';
    } else if (speedState === 'high') {
      warningKey = 'tooFast';
    } else if (steerCue?.severity === 'warn') {
      warningKey = steerCue.direction < 0 ? 'steerLeft' : 'steerRight';
    }

    const cue = this.computeLiveCue(step, state, controls, anchor, markers, warningKey, speedState, steerCue);
    // Never a cue for a control the player does not have on this step.
    const liveCue = cue?.hint && step.lockControls?.includes(cue.hint.control) ? null : cue;

    this.idleTime = this.moving(step, this.hintNow(), controls) ? 0 : this.idleTime + dt;
    const readable = !step.intro || !step.banner || this.stepTime >= READ_SECONDS;
    if (evalRes.done && readable) {
      this.recordStepScore(this.stepIndex, false);
      this.emit({ type: 'step_completed', stepIndex: this.stepIndex, stepId: step.id });
      if (this.stepIndex + 1 >= this.lesson.steps.length) {
        this.completeLesson(markers);
        return this.lastSnapshot;
      }
      // Keep the passed markers visible AND immediately preview the next step + its lookahead
      // (unless it teleports) so markers never disappear during the step transition pause.
      const nextStep = this.lesson.steps[this.stepIndex + 1];
      let transitionMarkers = markers;
      if (nextStep && !nextStep.teleportOnEnter) {
        const nextPreview = this.previewMarkersForStep(this.stepIndex + 1, true);
        this.appendUpcomingMarkers(this.stepIndex + 1, nextPreview);
        transitionMarkers = [...markers, ...nextPreview];
      }
      this.phase = 'step_complete';
      this.phaseTimer = (step.after?.seconds ?? STEP_COMPLETE_PAUSE) + (nextStep?.fade ? FADE_SECONDS : 0);
      this.lastSnapshot = this.buildSnapshot(1, transitionMarkers, params, warningKey, speedState, null, null);
      return this.lastSnapshot;
    }

    this.lastSnapshot = this.buildSnapshot(evalRes.progress, markers, params, warningKey, speedState, steerCue, liveCue);
    return this.lastSnapshot;
  }

  /** Computes a concise, dynamic center-of-view coaching cue for any active lesson step. */
  private computeLiveCue(
    step: LessonStep,
    state: AircraftState,
    controls: Controls,
    anchor: MapAnchor,
    markers: readonly TrainingMarker[],
    warningKey: string | null,
    speedState: SpeedState | null,
    steerCue: SteerCue | null,
  ): LiveCue | null {
    // 1. Flight safety warnings take highest priority.
    if (warningKey === 'stall') return { key: 'stall', dir: '▲', tone: 'warn' };
    if (warningKey === 'lowRpm') return { key: 'lowRpm', dir: '▼', tone: 'warn' };
    if (warningKey === 'vortexRing') return { key: 'vortexRing', dir: '▲', tone: 'warn' };
    if (warningKey === 'lowG') return { key: 'lowG', tone: 'warn' };
    if (warningKey === 'assistMismatch') return { key: 'assistMismatch', tone: 'warn' };

    // 2. Tutorial speed band feedback.
    if (speedState === 'high') return { key: 'lessThrottle', dir: '▼', tone: 'warn' };
    if (speedState === 'ok' && step.controlHint?.control === 'throttle' && step.controlHint.direction > 0) {
      return { key: 'holdSpeed', tone: 'ok' };
    }
    if (speedState === 'low' && step.controlHint?.control === 'throttle' && step.controlHint.direction > 0) {
      return { key: 'moreThrottle', dir: '▲', tone: 'action' };
    }

    // 3. Lateral centerline drift feedback.
    if (steerCue) {
      return {
        key: steerCue.direction < 0 ? 'steerLeft' : 'steerRight',
        dir: steerCue.direction < 0 ? '◄' : '►',
        tone: steerCue.severity === 'warn' ? 'warn' : 'action',
      };
    }

    const pos = state.position;
    const agl = pos[1] - this.groundAt(pos[0], pos[2]);
    const groundSpeed = Math.hypot(state.velocity[0], state.velocity[2]);
    const goal = step.goal;

    const isRotor = !!state.rotor;
    const isQuad = this.lesson.track === 'fpvDrone';
    const isVtol = isRotor || isQuad;

    // 4. Goal-specific real-time coaching.
    if (goal.kind === 'takeoff') {
      if (controls.throttle < 0.72) return { key: 'moreThrottle', dir: '▲', tone: 'action' };
      if (state.onGround || this.waitsForHand()) return { key: 'pullBack', dir: '▼', tone: 'action' };
      return { key: 'holdClimb', tone: 'ok' };
    }

    if (goal.kind === 'gateSequence') {
      if (state.onGround) {
        if (!isVtol && step.controlHint?.control === 'throttle' && step.controlHint.direction > 0 && controls.throttle < 0.72) {
          return { key: 'moreThrottle', dir: '▲', tone: 'action' };
        }
        return null;
      }
      if (this.waitsForHand() && step.controlHint?.control === 'pitch') return { key: 'pullUp', dir: '▼', tone: 'action', hint: step.controlHint };
      const activeGate = markers.find((m) => m.kind === 'gate' && m.state === 'active');
      if (activeGate) {
        const dx = activeGate.position[0] - pos[0];
        const dy = activeGate.position[1] - pos[1];
        const dz = activeGate.position[2] - pos[2];
        const hd = Math.hypot(dx, dz);
        const bearingErr = wrapAngle(Math.atan2(dx, dz) - aircraftHeading(state));
        if (isVtol) {
          if (dy > 5.5) return { key: 'morePower', dir: '▲', tone: 'action' };
          if (dy < -5.5) return { key: 'lessPower', dir: '▼', tone: 'action' };
        } else {
          // Power only when the player has it (not while the autopilot holds the speed).
          const power = !step.lockControls?.includes('throttle');
          if (dy > 5.5) {
            if (power && controls.throttle < 0.6) return { key: 'moreThrottle', dir: '▲', tone: 'action', hint: { control: 'throttle', direction: 1 } };
            if (state.velocity[1] < 0.6) return { key: 'pullUp', dir: '▼', tone: 'action', hint: { control: 'pitch', direction: 1 } };
          } else if (dy < -5.5) {
            if (power && controls.throttle > 0.55) return { key: 'lessThrottle', dir: '▼', tone: 'action', hint: { control: 'throttle', direction: -1 } };
            if (state.velocity[1] > -0.2) return { key: 'noseDown', dir: '▲', tone: 'action', hint: { control: 'pitch', direction: -1 } };
          }
        }
        if (hd > 14 && Math.abs(bearingErr) > 0.32) {
          // Rotors turn the nose; an airplane banks to turn.
          const turn: ControlHint['control'] = isVtol ? 'yaw' : 'roll';
          return bearingErr < 0
            ? { key: 'turnLeft', dir: '◄', tone: 'action', hint: { control: turn, direction: -1 } }
            : { key: 'turnRight', dir: '►', tone: 'action', hint: { control: turn, direction: 1 } };
        }
      }
      return null;
    }

    if (goal.kind === 'altitude') {
      if (goal.minAgl !== undefined && agl < goal.minAgl) return { key: 'climbHigher', dir: '↑', tone: 'action' };
      if (goal.maxAgl !== undefined && agl > goal.maxAgl) return { key: 'descendLower', dir: '↓', tone: 'action' };
      return { key: 'holdLevel', tone: 'ok' };
    }

    if (goal.kind === 'heading') {
      if (goal.turnDelta !== undefined) {
        const remaining = goal.turnDelta - this.goalRt.turnAccum;
        if (Math.abs(remaining) > 0.12) {
          return remaining < 0
            ? { key: 'yawLeft', dir: '◄', tone: 'action' }
            : { key: 'yawRight', dir: '►', tone: 'action' };
        }
        return { key: 'holdHover', tone: 'ok' };
      }
      const target = wrapAngle(anchor.heading + (goal.targetOffset ?? 0));
      const err = wrapAngle(target - aircraftHeading(state));
      const tol = goal.tolerance ?? (15 * Math.PI / 180);
      if (Math.abs(err) > tol) {
        return err < 0
          ? { key: 'yawLeft', dir: '◄', tone: 'action' }
          : { key: 'yawRight', dir: '►', tone: 'action' };
      }
      return { key: 'holdLevel', tone: 'ok' };
    }

    if (goal.kind === 'hover') {
      if (agl < goal.minAgl) return { key: 'morePower', dir: '▲', tone: 'action' };
      if (agl > goal.maxAgl) return { key: 'lessPower', dir: '▼', tone: 'action' };
      if (goal.yawRelativeToPilot !== undefined) {
        const pilot = anchor.pilot ?? this.map.pilot;
        const fromPilot = Math.atan2(pos[0] - pilot[0], pos[2] - pilot[2]);
        const desired = wrapAngle(fromPilot + goal.yawRelativeToPilot);
        const tol = goal.yawTolerance ?? (30 * Math.PI / 180);
        const yawErr = wrapAngle(desired - aircraftHeading(state));
        if (Math.abs(yawErr) > tol) {
          return yawErr < 0
            ? { key: 'yawLeft', dir: '◄', tone: 'action' }
            : { key: 'yawRight', dir: '►', tone: 'action' };
        }
      }
      if (groundSpeed > goal.maxSpeed) return { key: 'slowDown', tone: 'action' };
      const center = anchorToWorld(anchor, goal.center, this.groundAt);
      if (Math.hypot(pos[0] - center[0], pos[2] - center[2]) > goal.radius) return null; // not there yet
      return { key: 'holdHover', tone: 'ok' };
    }

    if (goal.kind === 'landing' || (goal.kind === 'zone' && goal.onGround)) {
      if (isRotor) {
        const maxThr = goal.kind === 'landing' ? (goal.maxThrottle ?? 0.3) : 0.3;
        if (!state.onGround) {
          if (state.velocity[1] < -1.8) return { key: 'raiseCollective', dir: '▲', tone: 'warn' };
          if (state.velocity[1] > 0.25) return { key: 'lowerCollective', dir: '▼', tone: 'action' };
          return { key: 'descendLower', dir: '↓', tone: 'ok' };
        }
        if (controls.throttle > maxThr) return { key: 'landedHold', dir: '▼', tone: 'action' };
        return { key: 'onSkidsOk', tone: 'ok' };
      }
      if (isQuad) {
        const maxThr = goal.kind === 'landing' ? (goal.maxThrottle ?? 0.1) : 0.1;
        if (!state.onGround) {
          if (state.velocity[1] < -2.6) return { key: 'morePower', dir: '▲', tone: 'warn' };
          if (state.velocity[1] > 0.25) return { key: 'lessPower', dir: '▼', tone: 'action' };
          return { key: 'descendLower', dir: '↓', tone: 'ok' };
        }
        if (controls.throttle > maxThr) return { key: 'cutThrottle', dir: '▼', tone: 'action' };
        return { key: 'disarmedOk', tone: 'ok' };
      }
      if (!state.onGround && controls.throttle > 0.35) return { key: 'lessThrottle', dir: '▼', tone: 'action' };
      if (state.onGround && controls.throttle > 0.1) return { key: 'cutThrottle', dir: '▼', tone: 'action' };
      // Before the box it still has to roll on: nothing to hold yet.
      if (state.onGround && insideZone(pos, goal.zone, anchor, this.groundAt).inside) return { key: 'braking', tone: 'ok' };
      return null;
    }

    if (goal.kind === 'pursuit') {
      const orb = markers.find((m) => m.kind === 'orb');
      if (orb) {
        if (orb.state === 'passed') return { key: 'orbLocked', tone: 'ok' };
        const dy = orb.position[1] - pos[1];
        if (dy > 6) return { key: 'climbHigher', dir: '↑', tone: 'action' };
        if (dy < -6) return { key: 'descendLower', dir: '↓', tone: 'action' };
        return { key: 'followOrb', tone: 'action' };
      }
    }

    if (goal.kind === 'control') {
      if (goal.control === 'yaw') return { key: 'moveRudder', dir: '◄ ►', tone: 'action' };
      if (goal.control === 'pitch') return { key: 'moveElevator', dir: '▲ ▼', tone: 'action' };
      if (goal.control === 'roll') return { key: 'moveAilerons', dir: '◄ ►', tone: 'action' };
      if (goal.control === 'throttle' || goal.control === 'collective') {
        if (goal.max !== undefined && controls.throttle > goal.max) return { key: 'lessThrottle', dir: '▼', tone: 'action' };
        if (goal.max !== undefined && controls.throttle >= (goal.min ?? 0)) return null;
        return { key: 'moreThrottle', dir: '▲', tone: 'action' };
      }
    }

    // Fallback: unused anchor warning suppression.
    void anchor;
    return null;
  }

  private buildSnapshot(
    stepProgress: number,
    markers: readonly TrainingMarker[],
    promptParams: Record<string, number | string>,
    warningKey: string | null,
    speedState: SpeedState | null = null,
    steerCue: SteerCue | null = null,
    liveCue: LiveCue | null = null,
  ): TrainingSnapshot {
    const step = this.currentStep;
    const showHint = this.phase === 'running' && step.hintAfter !== undefined && this.stepTime >= step.hintAfter;
    return {
      tutorialId: this.lesson.id,
      trackId: this.lesson.track,
      phase: this.phase,
      stepIndex: this.stepIndex,
      stepCount: this.lesson.steps.length,
      stepId: step.id,
      promptKey: step.promptKey,
      hintKey: showHint ? `${step.promptKey}.hint` : null,
      promptParams,
      stepProgress,
      view: step.view ?? this.lesson.recommendedView,
      partCallout: this.phase === 'running' || this.still() ? (step.callout ?? null) : null,
      pilot: step.pilot ? anchorToWorld(resolveAnchor(this.map, this.lesson.spawn), step.pilot, this.groundAt) : null,
      helpInFront: this.phase === 'running' && !!step.intro && !!step.controlHint && this.idleTime >= HELP_SECONDS,
      speedState: this.phase === 'running' ? speedState : null,
      steerCue: this.phase === 'running' ? steerCue : null,
      liveCue: this.phase === 'running' ? liveCue : null,
      warningKey,
      failKey: this.failKey,
      failResetIn: this.phase === 'failed' ? Math.max(1, Math.ceil(this.phaseTimer)) : 0,
      markers,
      elapsed: this.elapsed,
      attempts: this.attempts,
      grade: this.computeGrade(),
      nextTutorialId: this.nextTutorialId,
      ...this.heldNow(),
      tag: this.phase === 'running' || this.still() ? (step.tag ?? null) : null,
      autopilot: this.phase === 'lesson_complete' ? [] : (step.autopilot ?? []),
      fade: this.fadeNow(),
      resultShown: false,
      hud: this.lesson.hud ?? null,
    };
  }
}
