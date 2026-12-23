// RC airplane training track (Cadet 140 / Kestrel 160) on the RC strip anchor.
import {
  MEET_THROW, type AutopilotHold, type LessonDefinition, type LessonStep, type PartCallout, type StepFail, type ZoneSpec,
} from '../training.ts';
import type { Vec3 } from '../math.ts';

// Stop box sits on the RC strip (world [0, 0, 36]), expressed relative to `rcTaxi` ([-17, 0, -30]).
const TAXI_STOP_BOX: ZoneSpec = { center: [17, 0, 66], shape: 'rect', size: [12, 0, 30] };
const LANDING_STRIP_ZONE: ZoneSpec = { center: [0, 0, 55], shape: 'rect', size: [14, 0, 145] };

/**
 * Meeting the controls, the pilot stands beside the airplane, behind its left wing: VR has no
 * chase view and no zoom, and this is where the surfaces are seen moving from the ground view.
 */
const BESIDE: Vec3 = [-2.2, 1.6, -2.2];

/** The controller lesson's scenes in the air: 60 m up at a steady 15 m/s along the strip. */
const AIR = { anchor: 'rcStrip', offset: [0, 60, 0] as Vec3, speed: 15 };
/** The rings start 50 m further back, time to line up and correct before the first (Frank, 2026-12-21). */
const RINGS_START = { ...AIR, offset: [0, 60, -50] as Vec3 };
/** The RC pilot's rings: near enough to see the airplane from the pilot's spot, flying away. */
const RC_RINGS_START = { ...AIR, offset: [0, 14, 35] as Vec3 };
/** Too long (1:30), too far or down: back to the scene's start. */
const AIR_FAILS: readonly StepFail[] = [
  { kind: 'timeout', seconds: 90 },
  { kind: 'maxDistance', radius: 600 },
];

/**
 * One control met in the air: shown with the world paused (the stick moved either way passes),
 * then moved each way in turn; the autopilot flies the rest. The scene starts faded in at AIR.
 */
function airScene(
  control: 'yaw' | 'pitch' | 'roll', autopilot: readonly AutopilotHold[], callout: PartCallout, tag: string,
  moves: readonly { id: string; banner: string; direction: 1 | -1; after?: string; weight: number; hold?: number }[],
): LessonStep[] {
  const others = (['throttle', 'roll', 'pitch', 'yaw'] as const).filter((c) => c !== control);
  const shared = {
    view: 'chase' as const, intro: true, callout, tag: { part: callout, textKey: tag },
    autopilot, lockControls: others, fail: AIR_FAILS,
  };
  return [
    {
      ...shared, id: `${control}-show`, promptKey: `rcPlaneController.${control}`, banner: `${control}Show`,
      checkpoint: AIR, teleportOnEnter: true, fade: true, sceneStart: true, freeze: true,
      controlHint: { control, direction: 0 }, scoreWeight: 0,
      goal: { kind: 'control', control, absMin: MEET_THROW, holdSeconds: 0.1 },
    },
    ...moves.map((m): LessonStep => ({
      ...shared, id: m.id, promptKey: `rcPlaneController.${control}`, banner: m.banner,
      controlHint: { control, direction: m.direction },
      after: { textKey: m.after ?? 'good', seconds: m.after ? 3 : 1.5 },
      scoreWeight: m.weight, scoreLabelKey: 'controls',
      goal: m.direction > 0
        ? { kind: 'control', control, min: MEET_THROW, holdSeconds: m.hold ?? 0.5 }
        : { kind: 'control', control, max: -MEET_THROW, holdSeconds: m.hold ?? 0.5 },
    })),
  ];
}

export const RC_PLANE_LESSONS: readonly LessonDefinition[] = [
  {
    // Your controller (docs/TRAINING.md, "Your controller": the screenplay): one control at a
    // time, each shown (the world paused), tried, seen on the airplane, then the next scene.
    id: 'rc-plane-controller',
    track: 'rcPlane',
    recommendedView: 'ground',
    lockView: true,
    hud: 'minimal',
    spawn: { anchor: 'rcStrip' },
    steps: [
      // On the strip: hello, pausing, power.
      {
        id: 'start', promptKey: 'rcPlaneController.start', banner: 'start',
        view: 'chase', pilot: BESIDE, sceneStart: true, freeze: true, intro: true,
        scoreWeight: 0, goal: { kind: 'wait', seconds: 2.5 },
      },
      {
        id: 'pause', promptKey: 'rcPlaneController.pause', banner: 'pause',
        view: 'chase', pilot: BESIDE, freeze: true, intro: true,
        // Shown, never required: it moves on by itself, or at once when the player pauses.
        scoreWeight: 0, goal: { kind: 'any', goals: [{ kind: 'wait', seconds: 4 }, { kind: 'pause' }] },
      },
      {
        id: 'power-show', promptKey: 'rcPlaneController.power', banner: 'powerShow',
        view: 'chase', pilot: BESIDE, freeze: true, intro: true,
        callout: 'throttle', tag: { part: 'propeller', textKey: 'tagPower' },
        controlHint: { control: 'throttle', direction: 1 },
        scoreWeight: 5, scoreLabelKey: 'controls',
        goal: { kind: 'control', control: 'throttle', min: 0.5, holdSeconds: 0.3 },
      },
      {
        id: 'power-apply', promptKey: 'rcPlaneController.power', banner: 'powerApply',
        view: 'chase', pilot: BESIDE, intro: true, lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        after: { textKey: 'good', seconds: 1.5 },
        scoreWeight: 10, scoreLabelKey: 'controls',
        goal: { kind: 'speed', speedKind: 'ground', min: 5, holdSeconds: 0.3 },
      },
      // In the air, the autopilot flying what is not taught: the rudder.
      ...airScene('yaw', ['speed', 'height', 'wings'], 'rudder', 'tagRudder', [
        { id: 'yaw-right', banner: 'yawRight', direction: 1, after: 'yawNotice', weight: 8 },
        { id: 'yaw-left', banner: 'yawLeft', direction: -1, weight: 7 },
      ]),
      ...airScene('pitch', ['speed', 'wings'], 'elevator', 'tagElevator', [
        { id: 'pitch-up', banner: 'pitchUp', direction: 1, after: 'pitchNotice', weight: 8 },
        { id: 'pitch-down', banner: 'pitchDown', direction: -1, weight: 7 },
      ]),
      ...airScene('roll', ['speed', 'height'], 'ailerons', 'tagAilerons', [
        { id: 'bank-right', banner: 'bankRight', direction: 1, after: 'rollNotice', weight: 8, hold: 1 },
        { id: 'bank-left', banner: 'bankLeft', direction: -1, weight: 7, hold: 1 },
      ]),
      // A turn: bank and a little rudder.
      {
        id: 'turn', promptKey: 'rcPlaneController.turn', banner: 'turn',
        view: 'chase', checkpoint: AIR, teleportOnEnter: true, fade: true, sceneStart: true,
        autopilot: ['speed', 'height'], lockControls: ['throttle', 'pitch'],
        controlHint: { control: 'roll', direction: 1 },
        alsoHints: [{ control: 'yaw', direction: 1 }],
        after: { textKey: 'good', seconds: 1.5 },
        scoreWeight: 10, scoreLabelKey: 'turns',
        goal: { kind: 'heading', turnDelta: Math.PI / 2 },
        fail: AIR_FAILS,
      },
      // All together: three wide, soft rings, left then right.
      {
        id: 'rings', promptKey: 'rcPlaneController.rings', banner: 'rings',
        view: 'chase', checkpoint: RINGS_START, teleportOnEnter: true, fade: true, sceneStart: true,
        autopilot: ['speed'], lockControls: ['throttle'],
        after: { textKey: 'good', seconds: 1.5 },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 10, labelKey: 'rings',
          gates: [
            { at: [-20, 60, 80], radius: 9, headingOffset: -0.5 },
            { at: [-10, 60, 165], radius: 9, headingOffset: 0.5 },
            { at: [30, 60, 235], radius: 9, headingOffset: 0.9 },
          ],
        },
        fail: AIR_FAILS,
      },
      // As an RC pilot, from the ground: the radio's screen, full power and lift off, a turn.
      {
        id: 'rc-start', promptKey: 'rcPlaneController.rcStart', banner: 'rcStart',
        view: 'ground', checkpoint: { anchor: 'rcStrip' }, teleportOnEnter: true, fade: true, sceneStart: true,
        freeze: true, scoreWeight: 0, goal: { kind: 'wait', seconds: 2.5 },
      },
      {
        id: 'rc-screen', promptKey: 'rcPlaneController.rcStart', banner: 'rcScreen',
        view: 'ground', freeze: true, scoreWeight: 0, goal: { kind: 'wait', seconds: 6 },
      },
      {
        id: 'rc-power', promptKey: 'rcPlaneController.power', banner: 'rcPower',
        view: 'ground', lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        scoreWeight: 5, scoreLabelKey: 'controls',
        goal: { kind: 'control', control: 'throttle', min: 0.9, holdSeconds: 0.3 },
      },
      {
        id: 'rc-lift', promptKey: 'rcPlaneController.liftOff', banner: 'rcLift',
        view: 'ground',
        controlHint: { control: 'pitch', direction: 1 },
        after: { textKey: 'good', seconds: 1.5 },
        scoreWeight: 10, scoreLabelKey: 'takeoff',
        goal: { kind: 'takeoff', minAgl: 3 },
      },
      // Already flying away from the pilot: three wide rings, turning right. Only the turn is
      // theirs, and a missed ring counts as gone by, so it always ends.
      {
        id: 'rc-rings', promptKey: 'rcPlaneController.rcRings', banner: 'rcRings',
        view: 'ground', checkpoint: RC_RINGS_START, teleportOnEnter: true, fade: true, sceneStart: true,
        autopilot: ['speed', 'height'], lockControls: ['throttle', 'pitch'],
        controlHint: { control: 'roll', direction: 1 },
        after: { textKey: 'flew', seconds: 2.5 },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 5, labelKey: 'rings',
          gates: [
            { at: [2, 14, 80], radius: 9, headingOffset: 0.15 },
            { at: [14, 14, 118], radius: 9, headingOffset: 0.5 },
            { at: [40, 14, 148], radius: 9, headingOffset: 0.95 },
          ],
        },
        fail: AIR_FAILS,
      },
    ],
  },
  {
    id: 'rc-plane-controls',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcTaxi' },
    steps: [
      // First seen from behind the airplane, then a second time from the ground, as an RC pilot.
      {
        id: 'taxi-gates',
        promptKey: 'rcPlaneControls.taxiGates',
        view: 'chase',
        controlHint: { control: 'throttle', direction: 1 },
        speedGuide: { min: 2.0, max: 5.0, warnAbove: 6.0 },
        trackGuide: { softOffset: 2.8, warnOffset: 4.8, control: 'yaw' },
        hintAfter: 15,
        checkpoint: { anchor: 'rcTaxi' },
        // Follows the RC parallel taxiway north, curves right across the mid connector, and joins the RC strip.
        guidePath: [
          [0, 0.16, 12],
          [0, 0.16, 24],
          [0, 0.16, 35],
          [3, 0.16, 41.5],
          [8.5, 0.16, 42],
          [15, 0.16, 43.5],
          [17, 0.16, 50],
        ],
        markers: [
          {
            kind: 'path',
            points: [[0, 0, 8], [0, 0, 20], [0, 0, 32], [4, 0, 42], [11, 0, 42]],
            hitRadius: 4.5,
            weight: 15,
            labelKey: 'boxes',
          },
        ],
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 15,
          labelKey: 'rings',
          gates: [
            { at: [0, 1.8, 24], radius: 5.5 },
            { at: [8.5, 1.8, 42], radius: 5.5, headingOffset: Math.PI / 2 },
          ],
        },
        fail: [
          { kind: 'offGround', reasonKey: 'leftGround' },
          { kind: 'overshoot', zone: TAXI_STOP_BOX, margin: 8, reasonKey: 'overshotBox' },
        ],
      },
      {
        id: 'stop-in-box',
        promptKey: 'rcPlaneControls.stopInBox',
        view: 'chase',
        controlHint: { control: 'throttle', direction: -1 },
        speedGuide: { min: 0, max: 2.0, warnAbove: 5.5 },
        trackGuide: { softOffset: 3.0, warnOffset: 5.5, control: 'yaw' },
        scoreWeight: 20,
        scoreLabelKey: 'stopBox',
        hintAfter: 12,
        checkpoint: { anchor: 'rcTaxi', offset: [17, 0, 42] },
        goal: {
          kind: 'zone',
          zone: TAXI_STOP_BOX,
          onGround: true,
          maxSpeed: 1.5,
          holdSeconds: 0.8,
        },
        fail: [
          { kind: 'overshoot', zone: TAXI_STOP_BOX, margin: 5, reasonKey: 'overshotBox' },
          { kind: 'offGround', reasonKey: 'leftGround' },
        ],
      },
      {
        id: 'taxi-gates-rc',
        promptKey: 'rcPlaneControls.taxiGatesRc',
        teleportOnEnter: true,
        view: 'ground',
        controlHint: { control: 'throttle', direction: 1 },
        speedGuide: { min: 2.0, max: 5.0, warnAbove: 6.0 },
        trackGuide: { softOffset: 2.8, warnOffset: 4.8, control: 'yaw' },
        hintAfter: 15,
        checkpoint: { anchor: 'rcTaxi' },
        // Follows the RC parallel taxiway north, curves right across the mid connector, and joins the RC strip.
        guidePath: [
          [0, 0.16, 12],
          [0, 0.16, 24],
          [0, 0.16, 35],
          [3, 0.16, 41.5],
          [8.5, 0.16, 42],
          [15, 0.16, 43.5],
          [17, 0.16, 50],
        ],
        markers: [
          {
            kind: 'path',
            points: [[0, 0, 8], [0, 0, 20], [0, 0, 32], [4, 0, 42], [11, 0, 42]],
            hitRadius: 4.5,
            weight: 15,
            labelKey: 'boxes',
          },
        ],
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 15,
          labelKey: 'rings',
          gates: [
            { at: [0, 1.8, 24], radius: 5.5 },
            { at: [8.5, 1.8, 42], radius: 5.5, headingOffset: Math.PI / 2 },
          ],
        },
        fail: [
          { kind: 'offGround', reasonKey: 'leftGround' },
          { kind: 'overshoot', zone: TAXI_STOP_BOX, margin: 8, reasonKey: 'overshotBox' },
        ],
      },
      {
        id: 'stop-in-box-rc',
        promptKey: 'rcPlaneControls.stopInBoxRc',
        view: 'ground',
        controlHint: { control: 'throttle', direction: -1 },
        speedGuide: { min: 0, max: 2.0, warnAbove: 5.5 },
        trackGuide: { softOffset: 3.0, warnOffset: 5.5, control: 'yaw' },
        scoreWeight: 20,
        scoreLabelKey: 'stopBox',
        hintAfter: 12,
        checkpoint: { anchor: 'rcTaxi', offset: [17, 0, 42] },
        goal: {
          kind: 'zone',
          zone: TAXI_STOP_BOX,
          onGround: true,
          maxSpeed: 1.5,
          holdSeconds: 0.8,
        },
        fail: [
          { kind: 'overshoot', zone: TAXI_STOP_BOX, margin: 5, reasonKey: 'overshotBox' },
          { kind: 'offGround', reasonKey: 'leftGround' },
        ],
      },
    ],
  },
  {
    id: 'rc-plane-takeoff',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip' },
    steps: [
      {
        id: 'roll-out',
        promptKey: 'rcPlaneTakeoff.rollOut',
        controlHint: { control: 'throttle', direction: 1 },
        trackGuide: { softOffset: 2.8, warnOffset: 5.0, control: 'yaw' },
        hintAfter: 10,
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 20,
          labelKey: 'rings',
          gates: [{ at: [0, 1.4, 30], radius: 5.5 }],
        },
      },
      {
        id: 'liftoff',
        promptKey: 'rcPlaneTakeoff.liftoff',
        controlHint: { control: 'pitch', direction: 1 },
        scoreWeight: 20,
        scoreLabelKey: 'takeoff',
        hintAfter: 10,
        guidePath: [[0, 0.2, 22], [0, 0.6, 42], [0, 3.5, 65], [0, 9, 85], [0, 14, 100]],
        goal: { kind: 'takeoff', minAgl: 2.5 },
      },
      {
        id: 'climb-gates',
        promptKey: 'rcPlaneTakeoff.climbGates',
        controlHint: { control: 'pitch', direction: 1 },
        hintAfter: 18,
        checkpoint: { anchor: 'rcStrip', offset: [0, 10, 55], speed: 14 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 40,
          labelKey: 'rings',
          gates: [
            { at: [0, 14, 100], radius: 11 },
            { at: [0, 28, 180], radius: 13 },
          ],
        },
      },
      {
        id: 'level-out',
        promptKey: 'rcPlaneTakeoff.levelOut',
        controlHint: { control: 'pitch', direction: 0 },
        scoreWeight: 20,
        scoreLabelKey: 'levelOut',
        hintAfter: 15,
        checkpoint: { anchor: 'rcStrip', offset: [0, 30, 180], speed: 14 },
        goal: { kind: 'altitude', minAgl: 20, maxAgl: 55, holdSeconds: 3 },
      },
    ],
  },
  {
    id: 'rc-plane-turns',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip', offset: [0, 30, 0], speed: 14 },
    steps: [
      {
        id: 'turn-away',
        promptKey: 'rcPlaneTurns.turnAway',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 20,
        checkpoint: { anchor: 'rcStrip', offset: [0, 30, 0], speed: 14 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 35,
          labelKey: 'rings',
          gates: [
            { at: [0, 30, 70], headingOffset: 0, radius: 15 },
            { at: [-50, 30, 120], headingOffset: -Math.PI / 2, radius: 17 },
          ],
        },
      },
      {
        id: 'fly-back',
        promptKey: 'rcPlaneTurns.flyBack',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 22,
        checkpoint: { anchor: 'rcStrip', offset: [-70, 30, 110], headingOffset: -Math.PI * 0.75, speed: 14 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 40,
          labelKey: 'rings',
          gates: [
            { at: [-90, 30, 40], headingOffset: Math.PI, radius: 17 },
            { at: [-65, 30, -35], headingOffset: Math.PI * 0.75, radius: 17 },
          ],
        },
      },
      {
        id: 'complete-oval',
        promptKey: 'rcPlaneTurns.completeOval',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 20,
        checkpoint: { anchor: 'rcStrip', offset: [-65, 30, -35], headingOffset: Math.PI * 0.75, speed: 14 },
        goal: {
          kind: 'pursuit',
          // Starts right ahead of fly-back's final gate [-65, 30, -35] (heading +135°) so the orb is immediately in view.
          waypoints: [
            [-40, 30, -52],
            [-6, 30, -24],
            [0, 30, 42],
            [-20, 32, 102],
            [-75, 32, 95],
            [-92, 30, 32],
            [-70, 30, -32],
          ],
          baseSpeed: 13,
          minSpeed: 10,
          maxSpeed: 17,
          captureRadius: 24,
          targetSeconds: 6,
          weight: 25,
          labelKey: 'pursuit',
        },
      },
    ],
  },
  {
    id: 'rc-plane-landing',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcStrip', offset: [0, 34, -185], speed: 13 },
    steps: [
      {
        id: 'approach-gates',
        promptKey: 'rcPlaneLanding.approachGates',
        controlHint: { control: 'throttle', direction: -1 },
        speedGuide: { min: 9, max: 14, warnAbove: 17, speedKind: 'air' },
        hintAfter: 22,
        checkpoint: { anchor: 'rcStrip', offset: [0, 34, -185], speed: 13 },
        markers: [
          {
            kind: 'path',
            points: [[0, 28, -155], [0, 22, -120], [0, 15, -80], [0, 9.5, -45], [0, 5.5, -18]],
            hitRadius: 7,
            weight: 20,
            labelKey: 'boxes',
          },
        ],
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 35,
          labelKey: 'rings',
          gates: [
            { at: [0, 21, -115], radius: 12 },
            { at: [0, 8, -35], radius: 10 },
          ],
        },
      },
      {
        id: 'touchdown',
        promptKey: 'rcPlaneLanding.touchdown',
        controlHint: { control: 'pitch', direction: 1 },
        trackGuide: { softOffset: 3.5, warnOffset: 6.5, control: 'yaw' },
        scoreWeight: 45,
        scoreLabelKey: 'stopBox',
        hintAfter: 18,
        checkpoint: { anchor: 'rcStrip', offset: [0, 10, -45], speed: 12 },
        // Continues monotonically past gate 2 (-35) down onto the strip with no backward bend.
        guidePath: [[0, 3.2, -5], [0, 0.5, 30], [0, 0.2, 80]],
        goal: {
          kind: 'landing',
          zone: LANDING_STRIP_ZONE,
          maxSinkRate: 4,
          stopSpeed: 2,
          maxThrottle: 0.2,
          holdSeconds: 0.6,
        },
        fail: [
          { kind: 'overshoot', zone: LANDING_STRIP_ZONE, margin: 15, reasonKey: 'overshotRunway' },
        ],
      },
    ],
  },
];
