// RC airplane training track (Cadet 140 / Kestrel 160) on the RC strip anchor.
import type { GateSpec, LessonDefinition, LessonStep, StepFail, StepView, ZoneSpec } from '../training.ts';
import type { Vec3 } from '../math.ts';
import { controlScene, openingSteps } from './controller.ts';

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

// The lessons after the first practise one thing a step, the rest held for the player, and end with
// all of it flown alone: only that part is graded (docs/TRAINING.md, "Principles").
/** How long the line that hands a control over shows, s: the held ones are still held. */
const HAND_OVER = 2.5;

/** Follows the RC parallel taxiway north, curves right across the mid connector, and joins the RC strip. */
const TAXI_GUIDE: readonly Vec3[] = [
  [0, 0.16, 12], [0, 0.16, 24], [0, 0.16, 35], [3, 0.16, 41.5], [8.5, 0.16, 42], [15, 0.16, 43.5], [17, 0.16, 50],
];
const TAXI_GATES: readonly GateSpec[] = [
  { at: [0, 1.8, 24], radius: 5.5 },
  { at: [8.5, 1.8, 42], radius: 5.5, headingOffset: Math.PI / 2 },
];
const TAXI_SPEED = { min: 2.0, max: 5.0, warnAbove: 6.0 };
const TAXI_TRACK = { softOffset: 2.8, warnOffset: 4.8, control: 'yaw' } as const;
const TAXI_FAILS: readonly StepFail[] = [
  { kind: 'offGround', reasonKey: 'leftGround' },
  { kind: 'overshoot', zone: TAXI_STOP_BOX, margin: 8, reasonKey: 'overshotBox' },
];
const stopInBox = (view: StepView) => ({
  view,
  controlHint: { control: 'throttle', direction: -1 },
  speedGuide: { min: 0, max: 2.0, warnAbove: 5.5 },
  trackGuide: { softOffset: 3.0, warnOffset: 5.5, control: 'yaw' },
  hintAfter: 12,
  checkpoint: { anchor: 'rcTaxi', offset: [17, 0, 42] },
  goal: { kind: 'zone', zone: TAXI_STOP_BOX, onGround: true, maxSpeed: 1.5, holdSeconds: 0.8 },
  fail: [
    { kind: 'overshoot', zone: TAXI_STOP_BOX, margin: 5, reasonKey: 'overshotBox' },
    { kind: 'offGround', reasonKey: 'leftGround' },
  ],
} as const satisfies Partial<LessonStep>);

const CLIMB_GUIDE: readonly Vec3[] = [[0, 0.2, 22], [0, 0.6, 42], [0, 3.5, 65], [0, 9, 85], [0, 14, 100]];
const CLIMB_GATES: readonly GateSpec[] = [{ at: [0, 14, 100], radius: 11 }, { at: [0, 28, 180], radius: 13 }];

const OVAL_START = { anchor: 'rcStrip', offset: [0, 30, 0] as Vec3, speed: 14 };
const OVAL_GATES: readonly GateSpec[] = [
  { at: [0, 30, 70], headingOffset: 0, radius: 15 },
  { at: [-50, 30, 120], headingOffset: -Math.PI / 2, radius: 17 },
  { at: [-90, 30, 40], headingOffset: Math.PI, radius: 17 },
  { at: [-65, 30, -35], headingOffset: Math.PI * 0.75, radius: 17 },
];

const APPROACH_START = { anchor: 'rcStrip', offset: [0, 34, -185] as Vec3, speed: 13 };
const SHORT_FINAL = { anchor: 'rcStrip', offset: [0, 6, -55] as Vec3, speed: 12 };
const APPROACH_GATES: readonly GateSpec[] = [{ at: [0, 21, -115], radius: 12 }, { at: [0, 8, -35], radius: 10 }];
/** What less power alone does with the nose level: a shallower way down than the approach's. */
const DESCENT_GATES: readonly GateSpec[] = [{ at: [0, 27, -115], radius: 12 }, { at: [0, 19, -35], radius: 12 }];
const LAND = {
  controlHint: { control: 'pitch', direction: 1 },
  hintAfter: 18,
  checkpoint: SHORT_FINAL,
  // Continues monotonically past gate 2 (-35) down onto the strip with no backward bend.
  guidePath: [[0, 3.2, -5], [0, 0.5, 30], [0, 0.2, 80]],
  goal: { kind: 'landing', zone: LANDING_STRIP_ZONE, maxSinkRate: 4, stopSpeed: 2, maxThrottle: 0.2, holdSeconds: 0.6 },
  fail: [{ kind: 'overshoot', zone: LANDING_STRIP_ZONE, margin: 15, reasonKey: 'overshotRunway' }],
} as const satisfies Partial<LessonStep>;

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
      ...openingSteps(BESIDE),
      {
        id: 'power-show', promptKey: 'rcPlaneController.power', banner: 'powerShow',
        view: 'chase', pilot: BESIDE, freeze: true, intro: true, lockControls: ['roll', 'pitch', 'yaw'],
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
      ...controlScene({
        control: 'yaw', at: AIR, fail: AIR_FAILS, autopilot: ['speed', 'height', 'wings'], tag: { part: 'rudder', textKey: 'tagRudder' },
        promptKey: 'rcPlaneController.yaw', banner: 'rudderShow', seen: 'rudderSeen', moves: [
          { id: 'yaw-right', banner: 'noseRight', direction: 1, after: 'noseNotice', weight: 8, hold: 1 },
          { id: 'yaw-left', banner: 'noseLeft', direction: -1, weight: 7, hold: 1 },
        ],
      }),
      ...controlScene({
        control: 'pitch', at: AIR, fail: AIR_FAILS, autopilot: ['speed', 'wings'], tag: { part: 'elevator', textKey: 'tagElevator' },
        promptKey: 'rcPlaneController.pitch', banner: 'elevatorShow', seen: 'elevatorSeen', moves: [
          { id: 'pitch-up', banner: 'pitchUp', direction: 1, after: 'pitchNotice', weight: 8, hold: 1 },
          { id: 'pitch-down', banner: 'pitchDown', direction: -1, weight: 7, hold: 1 },
        ],
      }),
      ...controlScene({
        control: 'roll', at: AIR, fail: AIR_FAILS, autopilot: ['speed', 'height'], tag: { part: 'ailerons', textKey: 'tagAilerons' },
        promptKey: 'rcPlaneController.roll', banner: 'aileronsShow', seen: 'aileronsSeen', moves: [
          { id: 'bank-right', banner: 'bankRight', direction: 1, after: 'rollNotice', weight: 8, hold: 1 },
          { id: 'bank-left', banner: 'bankLeft', direction: -1, weight: 7, hold: 1 },
        ],
      }),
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
      // Seen from behind the airplane: power, then steering, then both to stop.
      {
        id: 'roll-ahead', promptKey: 'rcPlaneControls.rollAhead', view: 'chase',
        autopilot: ['straight'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        speedGuide: TAXI_SPEED,
        after: { textKey: 'steerYours', seconds: HAND_OVER },
        hintAfter: 15,
        checkpoint: { anchor: 'rcTaxi' },
        guidePath: TAXI_GUIDE.slice(0, 3),
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [TAXI_GATES[0]] },
        fail: TAXI_FAILS,
      },
      {
        id: 'steer', promptKey: 'rcPlaneControls.steer', view: 'chase',
        autopilot: ['taxi'], lockControls: ['throttle', 'roll', 'pitch'],
        controlHint: { control: 'yaw', direction: 1 },
        trackGuide: TAXI_TRACK,
        after: { textKey: 'powerYours', seconds: HAND_OVER },
        hintAfter: 15,
        checkpoint: { anchor: 'rcTaxi', offset: [0, 0, 24] },
        guidePath: TAXI_GUIDE.slice(3),
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [TAXI_GATES[1]] },
        fail: TAXI_FAILS,
      },
      {
        ...stopInBox('chase'), id: 'stop-in-box', promptKey: 'rcPlaneControls.stopInBox',
        scoreWeight: 0, after: { textKey: 'allYours', seconds: HAND_OVER },
      },
      // The whole of it, from the ground, as an RC pilot: what the lesson is graded on.
      {
        id: 'taxi-gates-rc', promptKey: 'rcPlaneControls.taxiGatesRc', view: 'ground',
        checkpoint: { anchor: 'rcTaxi' }, teleportOnEnter: true, fade: true,
        controlHint: { control: 'throttle', direction: 1 },
        speedGuide: TAXI_SPEED,
        trackGuide: TAXI_TRACK,
        hintAfter: 15,
        guidePath: TAXI_GUIDE,
        markers: [
          {
            kind: 'path',
            points: [[0, 0, 8], [0, 0, 20], [0, 0, 32], [4, 0, 42], [11, 0, 42]],
            hitRadius: 4.5,
            weight: 20,
            labelKey: 'boxes',
          },
        ],
        goal: { kind: 'gateSequence', forgiving: true, weight: 40, labelKey: 'rings', gates: TAXI_GATES },
        fail: TAXI_FAILS,
      },
      {
        ...stopInBox('ground'), id: 'stop-in-box-rc', promptKey: 'rcPlaneControls.stopInBoxRc',
        scoreWeight: 40, scoreLabelKey: 'stopBox',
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
        id: 'roll-out', promptKey: 'rcPlaneTakeoff.rollOut',
        autopilot: ['straight'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        hintAfter: 10,
        after: { textKey: 'noseYours', seconds: 1 },
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [{ at: [0, 1.4, 20], radius: 5.5 }] },
      },
      {
        id: 'liftoff', promptKey: 'rcPlaneTakeoff.liftoff',
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'pitch', direction: 1 },
        scoreWeight: 0,
        hintAfter: 10,
        guidePath: CLIMB_GUIDE,
        goal: { kind: 'takeoff', minAgl: 2.5 },
      },
      {
        id: 'climb-gates', promptKey: 'rcPlaneTakeoff.climbGates',
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'pitch', direction: 1 },
        hintAfter: 18,
        checkpoint: { anchor: 'rcStrip', offset: [0, 10, 55], speed: 14 },
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: CLIMB_GATES },
      },
      {
        id: 'level-out', promptKey: 'rcPlaneTakeoff.levelOut',
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'pitch', direction: -1 },
        scoreWeight: 0,
        hintAfter: 15,
        checkpoint: { anchor: 'rcStrip', offset: [0, 30, 180], speed: 14 },
        // The stick let go, not only a height it climbs through.
        goal: {
          kind: 'all', holdSeconds: 2,
          goals: [{ kind: 'altitude', minAgl: 15, maxAgl: 70 }, { kind: 'control', control: 'pitch', min: -0.15, max: 0.15 }],
        },
      },
      {
        id: 'power-back', promptKey: 'rcPlaneTakeoff.powerBack',
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'throttle', direction: -1 },
        scoreWeight: 0,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'rcStrip', offset: [0, 30, 180], speed: 14 },
        goal: { kind: 'control', control: 'throttle', min: 0.35, max: 0.7, holdSeconds: 1.5 },
      },
      // The whole of it, alone: what the lesson is graded on.
      {
        id: 'solo-takeoff', promptKey: 'rcPlaneTakeoff.soloTakeoff',
        checkpoint: { anchor: 'rcStrip' }, teleportOnEnter: true, fade: true,
        controlHint: { control: 'throttle', direction: 1 },
        trackGuide: { softOffset: 2.8, warnOffset: 5.0, control: 'yaw' },
        hintAfter: 25,
        guidePath: CLIMB_GUIDE,
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 75, labelKey: 'takeoff',
          gates: [{ at: [0, 1.4, 20], radius: 5.5 }, ...CLIMB_GATES],
        },
      },
      {
        id: 'solo-level', promptKey: 'rcPlaneTakeoff.soloLevel',
        controlHint: { control: 'pitch', direction: 0 },
        scoreWeight: 25,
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
    spawn: OVAL_START,
    steps: [
      {
        id: 'turn-away', promptKey: 'rcPlaneTurns.turnAway',
        autopilot: ['speed', 'height'], lockControls: ['throttle', 'pitch', 'yaw'],
        controlHint: { control: 'roll', direction: -1 },
        after: { textKey: 'heightYours', seconds: HAND_OVER },
        hintAfter: 20,
        checkpoint: OVAL_START,
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: OVAL_GATES.slice(0, 2) },
      },
      {
        id: 'turn-height', promptKey: 'rcPlaneTurns.turnHeight',
        autopilot: ['speed'], lockControls: ['throttle', 'yaw'],
        controlHint: { control: 'roll', direction: -1 },
        alsoHints: [{ control: 'pitch', direction: 1 }],
        after: { textKey: 'sidesSwap', seconds: HAND_OVER },
        hintAfter: 20,
        checkpoint: { anchor: 'rcStrip', offset: [-50, 30, 120], headingOffset: -Math.PI / 2, speed: 14 },
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: OVAL_GATES.slice(2, 3) },
      },
      {
        id: 'fly-back', promptKey: 'rcPlaneTurns.flyBack',
        autopilot: ['speed'], lockControls: ['throttle', 'yaw'],
        controlHint: { control: 'roll', direction: -1 },
        after: { textKey: 'allYours', seconds: HAND_OVER },
        hintAfter: 22,
        checkpoint: { anchor: 'rcStrip', offset: [-90, 30, 40], headingOffset: Math.PI, speed: 14 },
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: OVAL_GATES.slice(3) },
      },
      // The whole oval, alone: what the lesson is graded on.
      {
        id: 'solo-oval', promptKey: 'rcPlaneTurns.soloOval',
        checkpoint: OVAL_START, teleportOnEnter: true, fade: true,
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 25,
        goal: { kind: 'gateSequence', forgiving: true, weight: 60, labelKey: 'rings', gates: OVAL_GATES },
      },
      {
        id: 'complete-oval',
        promptKey: 'rcPlaneTurns.completeOval',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 20,
        checkpoint: { anchor: 'rcStrip', offset: [-65, 30, -35], headingOffset: Math.PI * 0.75, speed: 14 },
        goal: {
          kind: 'pursuit',
          // Starts right ahead of the oval's final gate [-65, 30, -35] (heading +135°) so the orb is immediately in view.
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
          weight: 40,
          labelKey: 'pursuit',
        },
      },
    ],
  },
  {
    id: 'rc-plane-landing',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: APPROACH_START,
    steps: [
      // Power alone brings it down, the nose level by itself.
      {
        id: 'descend', promptKey: 'rcPlaneLanding.descend',
        autopilot: ['straight'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: -1 },
        hintAfter: 15,
        checkpoint: APPROACH_START,
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: DESCENT_GATES },
      },
      // Low, whatever height the rings were left at.
      {
        id: 'cut-power', promptKey: 'rcPlaneLanding.cutPower',
        autopilot: ['straight'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: -1 },
        scoreWeight: 0,
        after: { textKey: 'flareYours', seconds: 1 },
        checkpoint: SHORT_FINAL, teleportOnEnter: true, fade: true,
        goal: { kind: 'control', control: 'throttle', max: 0.1, holdSeconds: 0.2 },
      },
      {
        ...LAND, id: 'flare', promptKey: 'rcPlaneLanding.flare',
        autopilot: ['straight'], lockControls: ['throttle', 'roll', 'yaw'],
        scoreWeight: 0, after: { textKey: 'allYours', seconds: HAND_OVER },
      },
      // The whole landing, alone: what the lesson is graded on.
      {
        id: 'approach-gates',
        promptKey: 'rcPlaneLanding.approachGates',
        controlHint: { control: 'throttle', direction: -1 },
        speedGuide: { min: 9, max: 14, warnAbove: 17, speedKind: 'air' },
        hintAfter: 22,
        checkpoint: APPROACH_START, teleportOnEnter: true, fade: true,
        markers: [
          {
            kind: 'path',
            points: [[0, 28, -155], [0, 22, -120], [0, 15, -80], [0, 9.5, -45], [0, 5.5, -18]],
            hitRadius: 7,
            weight: 20,
            labelKey: 'boxes',
          },
        ],
        goal: { kind: 'gateSequence', forgiving: true, weight: 35, labelKey: 'rings', gates: APPROACH_GATES },
      },
      {
        ...LAND, id: 'touchdown', promptKey: 'rcPlaneLanding.touchdown',
        trackGuide: { softOffset: 3.5, warnOffset: 6.5, control: 'yaw' },
        scoreWeight: 45,
        scoreLabelKey: 'stopBox',
      },
    ],
  },
];
