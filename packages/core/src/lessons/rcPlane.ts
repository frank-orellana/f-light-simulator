// RC airplane training track (Cadet 140 / Kestrel 160) on the RC strip anchor.
import type { LessonDefinition, ZoneSpec } from '../training.ts';
import type { Vec3 } from '../math.ts';

// Stop box sits on the RC strip (world [0, 0, 36]), expressed relative to `rcTaxi` ([-17, 0, -30]).
const TAXI_STOP_BOX: ZoneSpec = { center: [17, 0, 66], shape: 'rect', size: [12, 0, 30] };
const LANDING_STRIP_ZONE: ZoneSpec = { center: [0, 0, 55], shape: 'rect', size: [14, 0, 145] };

/**
 * Meeting the controls, the pilot stands beside the airplane, behind its left wing, to see each
 * surface move from the ground view (VR has no chase view, and no zoom); then back to the strip.
 */
const BESIDE: Vec3 = [-2.2, 1.6, -2.2];

export const RC_PLANE_LESSONS: readonly LessonDefinition[] = [
  {
    id: 'rc-plane-controls',
    track: 'rcPlane',
    recommendedView: 'ground',
    spawn: { anchor: 'rcTaxi' },
    steps: [
      {
        id: 'meet-rudder',
        promptKey: 'rcPlaneControls.meetRudder',
        view: 'chase',
        pilot: BESIDE,
        intro: true,
        callout: 'rudder',
        lockControls: ['throttle'],
        controlHint: { control: 'yaw', direction: 0 },
        scoreWeight: 5,
        scoreLabelKey: 'controls',
        hintAfter: 10,
        goal: { kind: 'control', control: 'yaw', absMin: 0.45, holdSeconds: 0.35 },
      },
      {
        id: 'meet-elevator',
        promptKey: 'rcPlaneControls.meetElevator',
        view: 'chase',
        pilot: BESIDE,
        intro: true,
        callout: 'elevator',
        lockControls: ['throttle'],
        controlHint: { control: 'pitch', direction: 0 },
        scoreWeight: 5,
        scoreLabelKey: 'controls',
        hintAfter: 10,
        goal: { kind: 'control', control: 'pitch', absMin: 0.45, holdSeconds: 0.35 },
      },
      {
        id: 'meet-ailerons',
        promptKey: 'rcPlaneControls.meetAilerons',
        view: 'chase',
        pilot: BESIDE,
        intro: true,
        callout: 'ailerons',
        lockControls: ['throttle'],
        controlHint: { control: 'roll', direction: 0 },
        scoreWeight: 5,
        scoreLabelKey: 'controls',
        hintAfter: 10,
        goal: { kind: 'control', control: 'roll', absMin: 0.45, holdSeconds: 0.35 },
      },
      {
        id: 'taxi-gates',
        promptKey: 'rcPlaneControls.taxiGates',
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
            weight: 25,
            labelKey: 'boxes',
          },
        ],
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 30,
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
        view: 'ground',
        controlHint: { control: 'throttle', direction: -1 },
        speedGuide: { min: 0, max: 2.0, warnAbove: 5.5 },
        trackGuide: { softOffset: 3.0, warnOffset: 5.5, control: 'yaw' },
        scoreWeight: 30,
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
