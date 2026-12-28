// Full-size airplane training track (Tourer) in cockpit view on the 700 m main runway.
import type { Vec3 } from '../math.ts';
import type { LessonDefinition, StepFail, ZoneSpec } from '../training.ts';
import { checklistSteps } from './checklist.ts';
import { controlScene, openingSteps } from './controller.ts';

// Hold-short box sits on connector A2 (world [89, 0, -180], facing west toward the main runway),
// expressed relative to `apronTaxi` ([102, 0, -68], heading Math.PI south).
const HOLD_SHORT_BOX: ZoneSpec = {
  center: [13, 0, 112],
  headingOffset: Math.PI / 2,
  shape: 'rect',
  size: [14, 0, 22],
};
const MAIN_RUNWAY_ZONE: ZoneSpec = { center: [0, 0, 300], shape: 'rect', size: [22, 0, 600] };

/** The controller lesson's scenes in the air: 300 m up along the runway, at a cruise. */
const AIR = { anchor: 'mainRunway', offset: [0, 300, 0] as Vec3, speed: 50 };
/** Further back: time to line up before the first ring. */
const RINGS_START = { ...AIR, offset: [0, 300, -50] as Vec3 };
/** Too long (1:30) or too far: back to the scene's start. */
const AIR_FAILS: readonly StepFail[] = [
  { kind: 'timeout', seconds: 90 },
  { kind: 'maxDistance', radius: 3000 },
];

export const REAL_PLANE_LESSONS: readonly LessonDefinition[] = [
  {
    // Your controller (docs/TRAINING.md, "Your controller"): the RC airplane's scenes, in a bigger
    // airplane and more sky, and the end from its cockpit.
    id: 'real-plane-controller',
    track: 'realPlane',
    recommendedView: 'cockpit',
    lockView: true,
    hud: 'minimal',
    spawn: { anchor: 'mainRunway' },
    steps: [
      ...openingSteps(),
      {
        id: 'power-show', promptKey: 'rcPlaneController.power', banner: 'powerShow',
        view: 'chase', freeze: true, intro: true, lockControls: ['roll', 'pitch', 'yaw'],
        callout: 'throttle', tag: { part: 'propeller', textKey: 'tagPower' },
        controlHint: { control: 'throttle', direction: 1 },
        scoreWeight: 5, scoreLabelKey: 'controls',
        goal: { kind: 'control', control: 'throttle', min: 0.5, holdSeconds: 0.3 },
      },
      {
        id: 'power-apply', promptKey: 'rcPlaneController.power', banner: 'powerApply',
        view: 'chase', intro: true, lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        after: { textKey: 'good', seconds: 1.5 },
        scoreWeight: 10, scoreLabelKey: 'controls',
        goal: { kind: 'speed', speedKind: 'ground', min: 8, holdSeconds: 0.3 },
      },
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
            { at: [-50, 300, 400], radius: 45, headingOffset: -0.2 },
            { at: [-60, 300, 900], radius: 45, headingOffset: 0.1 },
            { at: [60, 300, 1400], radius: 45, headingOffset: 0.4 },
          ],
        },
        fail: AIR_FAILS,
      },
      // From the cockpit: full power and lift off.
      {
        id: 'cockpit-start', promptKey: 'rcPlaneController.cockpit', banner: 'cockpitStart',
        view: 'cockpit', checkpoint: { anchor: 'mainRunway' }, teleportOnEnter: true, fade: true, sceneStart: true,
        freeze: true, scoreWeight: 0, goal: { kind: 'wait', seconds: 3 },
      },
      {
        id: 'cockpit-power', promptKey: 'rcPlaneController.power', banner: 'rcPower',
        view: 'cockpit', lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        scoreWeight: 5, scoreLabelKey: 'controls',
        goal: { kind: 'control', control: 'throttle', min: 0.9, holdSeconds: 0.3 },
      },
      {
        id: 'cockpit-lift', promptKey: 'rcPlaneController.liftOff', banner: 'cockpitLift',
        view: 'cockpit',
        controlHint: { control: 'pitch', direction: 1 },
        after: { textKey: 'flew', seconds: 2.5 },
        scoreWeight: 15, scoreLabelKey: 'takeoff',
        goal: { kind: 'takeoff', minAgl: 3 },
      },
    ],
  },
  {
    id: 'real-plane-cockpit',
    track: 'realPlane',
    recommendedView: 'cockpit',
    spawn: { anchor: 'apronTaxi' },
    steps: [
      {
        id: 'taxi-runway',
        promptKey: 'realPlaneCockpit.taxiRunway',
        controlHint: { control: 'throttle', direction: 1 },
        speedGuide: { min: 3.0, max: 7.5, warnAbove: 10.5 },
        trackGuide: { softOffset: 4.0, warnOffset: 7.5, control: 'yaw' },
        hintAfter: 16,
        checkpoint: { anchor: 'apronTaxi' },
        // Follows Taxiway A south from the apron, then curves right onto connector A2 toward the main runway.
        guidePath: [
          [0, 0.16, 20],
          [0, 0.16, 52],
          [0, 0.16, 84],
          [0, 0.16, 102],
          [5, 0.16, 111],
        ],
        markers: [
          {
            kind: 'path',
            points: [[0, 0, 14], [0, 0, 34], [0, 0, 54], [0, 0, 74], [0, 0, 92]],
            hitRadius: 6,
            weight: 30,
            labelKey: 'boxes',
          },
        ],
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 30,
          labelKey: 'rings',
          gates: [
            { at: [0, 2.5, 50], radius: 9 },
            { at: [0, 2.5, 92], radius: 9 },
          ],
        },
        fail: [
          { kind: 'offGround', reasonKey: 'leftGround' },
          { kind: 'overshoot', zone: HOLD_SHORT_BOX, margin: 8, reasonKey: 'overshotBox' },
        ],
      },
      {
        id: 'hold-short',
        promptKey: 'realPlaneCockpit.holdShort',
        controlHint: { control: 'throttle', direction: -1 },
        speedGuide: { min: 0, max: 2.5, warnAbove: 8.5 },
        trackGuide: { softOffset: 4.5, warnOffset: 8.0, control: 'yaw' },
        scoreWeight: 40,
        scoreLabelKey: 'stopBox',
        hintAfter: 14,
        checkpoint: { anchor: 'apronTaxi', offset: [0, 0, 90] },
        goal: {
          kind: 'zone',
          zone: HOLD_SHORT_BOX,
          onGround: true,
          maxSpeed: 1.8,
          holdSeconds: 0.8,
        },
        fail: [
          { kind: 'overshoot', zone: HOLD_SHORT_BOX, margin: 6, reasonKey: 'overshotBox' },
          { kind: 'offGround', reasonKey: 'leftGround' },
        ],
      },
    ],
  },
  {
    id: 'real-plane-takeoff',
    track: 'realPlane',
    recommendedView: 'cockpit',
    spawn: { anchor: 'mainRunway' },
    steps: [
      // The checklist first, as a pilot reads it before the takeoff.
      ...checklistSteps('airplane', 'beforeTakeoff'),
      {
        id: 'full-power',
        promptKey: 'realPlaneTakeoff.fullPower',
        controlHint: { control: 'throttle', direction: 1 },
        trackGuide: { softOffset: 4.5, warnOffset: 8.0, control: 'yaw' },
        hintAfter: 12,
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 25,
          labelKey: 'rings',
          gates: [{ at: [0, 3, 130], radius: 10 }],
        },
      },
      {
        id: 'rotate',
        promptKey: 'realPlaneTakeoff.rotate',
        controlHint: { control: 'pitch', direction: 1 },
        scoreWeight: 25,
        scoreLabelKey: 'takeoff',
        hintAfter: 14,
        // Smooth transition off the 700 m runway into the Tourer's ~10:1 climb gradient.
        guidePath: [[0, 0.2, 260], [0, 8, 410], [0, 22, 530]],
        goal: { kind: 'takeoff', minAgl: 5 },
      },
      {
        id: 'climb-out',
        promptKey: 'realPlaneTakeoff.climbOut',
        controlHint: { control: 'pitch', direction: 1 },
        speedGuide: { min: 27, max: 38, warnAbove: 46, speedKind: 'air' },
        hintAfter: 20,
        checkpoint: { anchor: 'mainRunway', offset: [0, 20, 440], speed: 33 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 50,
          labelKey: 'rings',
          gates: [
            { at: [0, 36, 640], radius: 26 },
            { at: [0, 72, 1020], radius: 30 },
          ],
        },
      },
    ],
  },
  {
    id: 'real-plane-circuit',
    track: 'realPlane',
    recommendedView: 'cockpit',
    // Every corner is a 240 m radius 90° left turn matching the Tourer's trainer-mode bank at 40 m/s.
    spawn: { anchor: 'mainRunway', offset: [0, 140, 560], speed: 40 },
    steps: [
      {
        id: 'crosswind',
        promptKey: 'realPlaneCircuit.crosswind',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 25,
        checkpoint: { anchor: 'mainRunway', offset: [0, 140, 560], speed: 40 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 30,
          labelKey: 'rings',
          gates: [{ at: [-240, 145, 800], headingOffset: -Math.PI / 2, radius: 38 }],
        },
      },
      {
        id: 'downwind',
        promptKey: 'realPlaneCircuit.downwind',
        controlHint: { control: 'pitch', direction: 0 },
        hintAfter: 25,
        checkpoint: { anchor: 'mainRunway', offset: [-460, 145, 720], headingOffset: Math.PI, speed: 40 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 40,
          labelKey: 'rings',
          gates: [
            { at: [-480, 145, 560], headingOffset: Math.PI, radius: 40 },
            { at: [-480, 140, -180], headingOffset: Math.PI, radius: 40 },
          ],
        },
      },
      {
        id: 'base-final',
        promptKey: 'realPlaneCircuit.baseFinal',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 25,
        checkpoint: { anchor: 'mainRunway', offset: [-480, 138, -220], headingOffset: Math.PI, speed: 38 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 30,
          labelKey: 'rings',
          gates: [
            { at: [-240, 110, -420], headingOffset: Math.PI / 2, radius: 40 },
            { at: [0, 75, -180], headingOffset: 0, radius: 38 },
          ],
        },
      },
    ],
  },
  {
    id: 'real-plane-landing',
    track: 'realPlane',
    recommendedView: 'cockpit',
    // Steady ~4.8° Tourer glideslope with flaps onto the 700 m main runway.
    spawn: { anchor: 'mainRunway', offset: [0, 74, -840], speed: 36 },
    steps: [
      {
        id: 'set-flaps',
        promptKey: 'realPlaneLanding.setFlaps',
        controlHint: { control: 'flaps', direction: 1 },
        alsoHints: [{ control: 'throttle', direction: -1 }],
        scoreWeight: 20,
        scoreLabelKey: 'controls',
        hintAfter: 12,
        checkpoint: { anchor: 'mainRunway', offset: [0, 74, -840], speed: 36 },
        goal: {
          kind: 'any',
          goals: [
            { kind: 'control', control: 'flaps', min: 0.25 },
            { kind: 'speed', speedKind: 'air', max: 35 },
          ],
        },
      },
      {
        id: 'glideslope',
        promptKey: 'realPlaneLanding.glideslope',
        controlHint: { control: 'throttle', direction: -1 },
        speedGuide: { min: 26, max: 35, warnAbove: 42, speedKind: 'air' },
        hintAfter: 20,
        checkpoint: { anchor: 'mainRunway', offset: [0, 62, -680], speed: 33 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 40,
          labelKey: 'rings',
          gates: [
            { at: [0, 48, -500], radius: 24 },
            { at: [0, 29, -270], radius: 22 },
            { at: [0, 11, -55], radius: 20 },
          ],
        },
      },
      {
        id: 'touchdown',
        promptKey: 'realPlaneLanding.touchdown',
        controlHint: { control: 'pitch', direction: 1 },
        trackGuide: { softOffset: 5.5, warnOffset: 9.0, control: 'yaw' },
        scoreWeight: 40,
        scoreLabelKey: 'stopBox',
        hintAfter: 20,
        checkpoint: { anchor: 'mainRunway', offset: [0, 20, -140], speed: 31 },
        // Continues monotonically from the final approach gate down onto the main runway centerline.
        guidePath: [[0, 4.0, 25], [0, 0.8, 120], [0, 0.2, 290]],
        goal: {
          kind: 'landing',
          zone: MAIN_RUNWAY_ZONE,
          maxSinkRate: 4.5,
          stopSpeed: 3.0,
          maxThrottle: 0.15,
          holdSeconds: 0.6,
        },
        fail: [
          { kind: 'overshoot', zone: MAIN_RUNWAY_ZONE, margin: 30, reasonKey: 'overshotRunway' },
        ],
      },
    ],
  },
];
