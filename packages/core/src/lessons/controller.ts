// "Your controller", the first lesson of every track (docs/TRAINING.md, "Your controller"): what
// moves what on the player's own controller, one control at a time, each shown (the world
// paused), tried, seen on the aircraft, then the next scene. Here: the scenes every track shares,
// and the helicopters' and the drone's whole lesson. The airplanes' are in rcPlane.ts, realPlane.ts.
import {
  LOOK_SECONDS, LOOK_THROW, MEET_THROW, type AutopilotHold, type ControlHintName, type LessonDefinition, type LessonStep, type SpawnPose, type StepFail, type StepTag, type StepView,
} from '../training.ts';
import type { Vec3 } from '../math.ts';
import type { TutorialTrackId } from '../tutorials.ts';

/** One way to move a control in its scene. */
export interface Move {
  id: string;
  banner: string;
  direction: 1 | -1;
  /** What to notice, once done ('Good!' when none). */
  after?: string;
  weight: number;
}

/** One control's scene in the air: where it starts, what the autopilot flies, and its words. */
export interface ControlScene {
  control: 'yaw' | 'pitch' | 'roll';
  at: SpawnPose;
  fail: readonly StepFail[];
  autopilot: readonly AutopilotHold[];
  /** The part of the aircraft it moves, labelled. */
  tag?: StepTag;
  promptKey: string;
  /** The big message while it is shown, paused. */
  banner: string;
  /**
   * The aircraft's part follows the stick while paused (an airplane's surfaces, a helicopter's rotor
   * disc), and this line says so once it has gone all the way both ways: only then does it fly.
   * None: no part to see moving (the drone; a helicopter's pedals), and any clear move goes on.
   */
  seen?: string;
  moves: readonly Move[];
}

/**
 * One control met in the air: shown with the world paused (ControlScene.seen: its part watched
 * both ways first), then moved each way in turn; the autopilot flies the rest. The scene starts faded in.
 */
export function controlScene({ control, at, fail, autopilot, tag, promptKey, banner, seen, moves }: ControlScene): LessonStep[] {
  const shared = {
    view: 'chase' as const, intro: true, promptKey, autopilot, fail,
    lockControls: (['throttle', 'roll', 'pitch', 'yaw'] as const).filter((c) => c !== control),
    ...(tag && { tag, ...(tag.part !== 'propeller' && { callout: tag.part }) }),
  };
  return [
    {
      ...shared, id: `${control}-show`, banner,
      checkpoint: at, teleportOnEnter: true, fade: true, sceneStart: true, freeze: true,
      controlHint: { control, direction: 0 }, scoreWeight: 0,
      ...(seen && { after: { textKey: seen, seconds: 2.5 } }),
      goal: seen
        ? { kind: 'control', control, bothWays: LOOK_THROW, holdSeconds: LOOK_SECONDS }
        : { kind: 'control', control, absMin: MEET_THROW, holdSeconds: 0.1 },
    },
    ...moves.map((m): LessonStep => ({
      ...shared, id: m.id, banner: m.banner,
      controlHint: { control, direction: m.direction },
      after: { textKey: m.after ?? 'good', seconds: m.after ? 3 : 1 },
      scoreWeight: m.weight, scoreLabelKey: 'controls',
      goal: m.direction > 0
        ? { kind: 'control', control, min: MEET_THROW, holdSeconds: 0.5 }
        : { kind: 'control', control, max: -MEET_THROW, holdSeconds: 0.5 },
    })),
  ];
}

/** An airplane's turn, right and then left: bank and a little rudder; the autopilot holds the speed and the height. */
export function turnScenes(at: SpawnPose, fail: readonly StepFail[]): LessonStep[] {
  return ([['turn', 'turn', 1], ['turn-left', 'turnLeft', -1]] as const).map(([id, banner, direction]) => ({
    id, promptKey: 'rcPlaneController.turn', banner,
    view: 'chase', checkpoint: at, teleportOnEnter: true, fade: true, sceneStart: true,
    autopilot: ['speed', 'height'], lockControls: ['throttle', 'pitch'],
    controlHint: { control: 'roll', direction },
    alsoHints: [{ control: 'yaw', direction }],
    after: { textKey: 'good', seconds: 1.5 },
    scoreWeight: 5, scoreLabelKey: 'turns',
    goal: { kind: 'heading', turnDelta: direction * Math.PI / 2 },
    fail,
  }));
}

/** Hello, and how to pause: the start of every one, on the ground, the world still. */
export function openingSteps(pilot?: LessonStep['pilot']): LessonStep[] {
  const shared = { view: 'chase' as const, freeze: true, intro: true, scoreWeight: 0, ...(pilot && { pilot }) };
  return [
    { ...shared, id: 'start', promptKey: 'rcPlaneController.start', banner: 'start', sceneStart: true, goal: { kind: 'wait', seconds: 2.5 } },
    // Shown, never required: it moves on by itself, or at once when the player pauses. A flat screen has a
    // note at the button instead, over the next step.
    {
      ...shared, id: 'pause', headsetOnly: true, promptKey: 'rcPlaneController.pause', banner: 'pause',
      goal: { kind: 'any', goals: [{ kind: 'wait', seconds: 4 }, { kind: 'pause' }] },
    },
  ];
}

/** Too long (1:30) or too far: back to the scene's start. */
const HOVER_FAILS: readonly StepFail[] = [{ kind: 'timeout', seconds: 90 }, { kind: 'maxDistance', radius: 600 }];

export interface RotorLesson {
  id: string;
  track: TutorialTrackId;
  spawn: SpawnPose;
  /** What raises it: a helicopter's collective, a drone's throttle. */
  lift: ControlHintName;
  /** The scenes in the air: where they hover (anchor-local, clear ahead), and how far apart the rings are (1: an RC model's). */
  hover: SpawnPose;
  size: number;
  /** The end, flown as this aircraft's pilot sees it, and the big message that says so. */
  pilot: { view: StepView; banner: string; promptKey: string; /** Where they stand, seen from the ground (LessonStep.pilot). */ at?: Vec3 };
}

/** A helicopter's or a drone's: lift off, meet each control in a hover, three rings, then again as its pilot. */
export function rotorController({ id, track, spawn, lift, hover, size, pilot }: RotorLesson): LessonDefinition {
  const [x, height, z] = hover.offset ?? [0, 0, 0];
  const seen = { view: pilot.view, ...(pilot.at && { pilot: pilot.at }) };
  const scene = { at: hover, fail: HOVER_FAILS, autopilot: ['hover'] as const };
  // A helicopter's cyclic leans the rotor disc, watched first; a drone has nothing that leans.
  const disc = lift === 'collective';
  const ring = (side: number, ahead: number, headingOffset: number) =>
    ({ at: [x + side * size, height, z + ahead * size] as Vec3, radius: 4 * size, headingOffset });
  return {
    id,
    track,
    recommendedView: 'ground',
    lockView: true,
    hud: 'minimal',
    spawn,
    steps: [
      ...openingSteps(),
      {
        id: 'lift-show', promptKey: 'rotorController.lift', banner: 'liftShow',
        view: 'chase', freeze: true, intro: true,
        controlHint: { control: lift, direction: 1 },
        scoreWeight: 5, scoreLabelKey: 'controls',
        goal: { kind: 'control', control: lift === 'collective' ? 'collective' : 'throttle', min: 0.5, holdSeconds: 0.3 },
      },
      {
        id: 'lift-apply', promptKey: 'rotorController.lift', banner: 'liftApply',
        view: 'chase', intro: true, autopilot: ['easy'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: lift, direction: 1 },
        after: { textKey: 'good', seconds: 1 },
        scoreWeight: 10, scoreLabelKey: 'takeoff',
        goal: { kind: 'takeoff', minAgl: size > 1 ? 2.5 : 1 },
      },
      ...controlScene({
        ...scene, control: 'yaw', promptKey: 'rotorController.yaw', banner: 'yawShow', moves: [
          { id: 'yaw-right', banner: 'yawRight', direction: 1, after: 'spinNotice', weight: 8 },
          { id: 'yaw-left', banner: 'yawLeft', direction: -1, weight: 7 },
        ],
      }),
      ...controlScene({
        ...scene, control: 'pitch', promptKey: 'rotorController.pitch', ...(disc ? { banner: 'discShow', seen: 'discSeen' } : { banner: 'tiltShow' }), moves: [
          { id: 'tilt-forward', banner: 'tiltForward', direction: -1, after: 'tiltNotice', weight: 8 },
          { id: 'tilt-back', banner: 'tiltBack', direction: 1, weight: 7 },
        ],
      }),
      ...controlScene({
        ...scene, control: 'roll', promptKey: 'rotorController.roll', ...(disc ? { banner: 'discShow', seen: 'discSideSeen' } : { banner: 'slideShow' }), moves: [
          { id: 'slide-right', banner: 'slideRight', direction: 1, after: 'slideNotice', weight: 8 },
          { id: 'slide-left', banner: 'slideLeft', direction: -1, weight: 7 },
        ],
      }),
      // All together: three wide rings, its height held.
      {
        id: 'rings', promptKey: 'rcPlaneController.rings', banner: 'rings',
        view: 'chase', checkpoint: hover, teleportOnEnter: true, fade: true, sceneStart: true,
        autopilot: ['hover'], lockControls: ['throttle'],
        controlHint: { control: 'pitch', direction: -1 },
        after: { textKey: 'good', seconds: 1.5 },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 20, labelKey: 'rings',
          gates: [ring(0, 18, 0), ring(4, 36, 0.35), ring(14, 52, 0.7)],
        },
        fail: HOVER_FAILS,
      },
      // As its pilot, from the ground: up and down again.
      {
        id: 'pilot-start', promptKey: pilot.promptKey, banner: pilot.banner,
        ...seen, checkpoint: spawn, teleportOnEnter: true, fade: true, sceneStart: true,
        freeze: true, scoreWeight: 0, goal: { kind: 'wait', seconds: 3 },
      },
      {
        id: 'pilot-lift', promptKey: 'rotorController.lift', banner: 'pilotLift',
        ...seen, autopilot: ['easy'], controlHint: { control: lift, direction: 1 },
        after: { textKey: 'good', seconds: 1 },
        scoreWeight: 10, scoreLabelKey: 'takeoff',
        goal: { kind: 'takeoff', minAgl: size > 1 ? 2.5 : 1 },
      },
      {
        id: 'set-down', promptKey: 'rotorController.setDown', banner: 'setDown',
        ...seen, autopilot: ['easy'], controlHint: { control: lift, direction: -1 },
        after: { textKey: 'flew', seconds: 2.5 },
        scoreWeight: 10, scoreLabelKey: 'landing',
        goal: { kind: 'altitude', onGround: true, holdSeconds: 1 },
      },
    ],
  };
}
