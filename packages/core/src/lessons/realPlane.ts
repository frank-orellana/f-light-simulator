// Full-size airplane training track (Tourer) in cockpit view on the 700 m main runway.
import { MEET_THROW, type LessonDefinition, type ZoneSpec } from '../training.ts';
import { checklistSteps } from './checklist.ts';

// Hold-short box sits on connector A2 (world [89, 0, -180], facing west toward the main runway),
// expressed relative to `apronTaxi` ([102, 0, -68], heading Math.PI south).
const HOLD_SHORT_BOX: ZoneSpec = {
  center: [13, 0, 112],
  headingOffset: Math.PI / 2,
  shape: 'rect',
  size: [14, 0, 22],
};
const MAIN_RUNWAY_ZONE: ZoneSpec = { center: [0, 0, 300], shape: 'rect', size: [22, 0, 600] };

export const REAL_PLANE_LESSONS: readonly LessonDefinition[] = [
  {
    // Your controller (docs/TRAINING.md, "Your controller"): the controls met from behind the
    // airplane on the runway, the view held; then power and a lift-off.
    id: 'real-plane-controller',
    track: 'realPlane',
    recommendedView: 'cockpit',
    lockView: true,
    spawn: { anchor: 'mainRunway' },
    steps: [
      {
        id: 'check-roll',
        intro: true,
        view: 'chase',
        promptKey: 'realPlaneCockpit.checkRoll',
        lockControls: ['throttle'],
        controlHint: { control: 'roll', direction: 0 },
        scoreWeight: 15,
        scoreLabelKey: 'controls',
        hintAfter: 10,
        goal: { kind: 'control', control: 'roll', absMin: MEET_THROW, holdSeconds: 0.3 },
      },
      {
        id: 'check-pitch',
        intro: true,
        view: 'chase',
        promptKey: 'realPlaneCockpit.checkPitch',
        lockControls: ['throttle'],
        controlHint: { control: 'pitch', direction: 0 },
        scoreWeight: 15,
        scoreLabelKey: 'controls',
        hintAfter: 10,
        goal: { kind: 'control', control: 'pitch', absMin: MEET_THROW, holdSeconds: 0.3 },
      },
      {
        id: 'check-rudder',
        intro: true,
        view: 'chase',
        promptKey: 'realPlaneCockpit.checkRudder',
        lockControls: ['throttle'],
        controlHint: { control: 'yaw', direction: 0 },
        scoreWeight: 15,
        scoreLabelKey: 'controls',
        hintAfter: 10,
        goal: { kind: 'control', control: 'yaw', absMin: MEET_THROW, holdSeconds: 0.3 },
      },
      {
        id: 'power',
        promptKey: 'rcPlaneController.power',
        view: 'chase',
        controlHint: { control: 'throttle', direction: 1 },
        scoreWeight: 20,
        scoreLabelKey: 'controls',
        hintAfter: 10,
        goal: { kind: 'speed', speedKind: 'ground', min: 8, holdSeconds: 0.5 },
      },
      {
        id: 'lift-off',
        promptKey: 'rcPlaneController.liftOff',
        view: 'chase',
        controlHint: { control: 'pitch', direction: 1 },
        scoreWeight: 35,
        scoreLabelKey: 'takeoff',
        hintAfter: 15,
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
        controlHint: { control: 'throttle', direction: -1 },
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
