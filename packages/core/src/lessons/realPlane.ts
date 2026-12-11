// Full-size airplane training track (Tourer) in cockpit view on the 700 m main runway.
import type { LessonDefinition, ZoneSpec } from '../training.ts';

// Hold-short box sits on connector A2 (world [89, 0, -180], facing west toward the main runway),
// expressed relative to `apronTaxi` ([102, 0, -68], heading Math.PI south).
const HOLD_SHORT_BOX: ZoneSpec = {
  center: [13, 0, 112],
  headingOffset: Math.PI / 2,
  shape: 'rect',
  size: [14, 0, 22],
};
const MAIN_RUNWAY_ZONE: ZoneSpec = { center: [0, 0, 300], shape: 'rect', size: [22, 0, 560] };

export const REAL_PLANE_LESSONS: readonly LessonDefinition[] = [
  {
    id: 'real-plane-cockpit',
    track: 'realPlane',
    recommendedView: 'cockpit',
    spawn: { anchor: 'apronTaxi' },
    steps: [
      {
        id: 'check-yoke',
        promptKey: 'realPlaneCockpit.checkYoke',
        lockControls: ['throttle'],
        controlHint: { control: 'roll', direction: 0 },
        scoreWeight: 20,
        scoreLabelKey: 'controls',
        hintAfter: 12,
        goal: {
          kind: 'all',
          sequential: true,
          goals: [
            { kind: 'control', control: 'roll', absMin: 0.4 },
            { kind: 'control', control: 'pitch', absMin: 0.4 },
            { kind: 'control', control: 'yaw', absMin: 0.4 },
          ],
        },
      },
      {
        id: 'taxi-runway',
        promptKey: 'realPlaneCockpit.taxiRunway',
        controlHint: { control: 'throttle', direction: 1 },
        speedGuide: { min: 3.0, max: 7.5, warnAbove: 10.5 },
        trackGuide: { softOffset: 4.0, warnOffset: 7.5, control: 'yaw' },
        hintAfter: 16,
        checkpoint: { anchor: 'apronTaxi' },
        // Follows Taxiway A south from the apron, then turns right onto connector A2 toward the main runway.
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
            points: [[0, 0, 15], [0, 0, 42], [0, 0, 70], [0, 0, 96], [6, 0, 112]],
            hitRadius: 6,
            weight: 25,
            labelKey: 'boxes',
          },
        ],
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 25,
          labelKey: 'rings',
          gates: [
            { at: [0, 2.5, 52], radius: 9 },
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
        scoreWeight: 30,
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
        goal: { kind: 'takeoff', minAgl: 5 },
      },
      {
        id: 'climb-out',
        promptKey: 'realPlaneTakeoff.climbOut',
        controlHint: { control: 'pitch', direction: 1 },
        hintAfter: 20,
        checkpoint: { anchor: 'mainRunway', offset: [0, 25, 320], speed: 36 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 50,
          labelKey: 'rings',
          gates: [
            { at: [0, 50, 560], radius: 24 },
            { at: [0, 110, 960], radius: 30 },
          ],
        },
      },
    ],
  },
  {
    id: 'real-plane-circuit',
    track: 'realPlane',
    recommendedView: 'cockpit',
    spawn: { anchor: 'mainRunway', offset: [0, 140, 600], speed: 40 },
    steps: [
      {
        id: 'crosswind',
        promptKey: 'realPlaneCircuit.crosswind',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 25,
        checkpoint: { anchor: 'mainRunway', offset: [0, 140, 600], speed: 40 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 30,
          labelKey: 'rings',
          gates: [{ at: [-240, 145, 850], headingOffset: -Math.PI / 2, radius: 36 }],
        },
      },
      {
        id: 'downwind',
        promptKey: 'realPlaneCircuit.downwind',
        controlHint: { control: 'pitch', direction: 0 },
        hintAfter: 25,
        checkpoint: { anchor: 'mainRunway', offset: [-450, 145, 720], headingOffset: Math.PI, speed: 40 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 40,
          labelKey: 'rings',
          gates: [
            { at: [-480, 145, 420], headingOffset: Math.PI, radius: 38 },
            { at: [-480, 140, -20], headingOffset: Math.PI, radius: 38 },
          ],
        },
      },
      {
        id: 'base-final',
        promptKey: 'realPlaneCircuit.baseFinal',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 25,
        checkpoint: { anchor: 'mainRunway', offset: [-460, 135, -120], headingOffset: Math.PI, speed: 38 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 30,
          labelKey: 'rings',
          gates: [
            { at: [-240, 110, -380], headingOffset: Math.PI / 2, radius: 38 },
            { at: [0, 80, -450], headingOffset: 0, radius: 36 },
          ],
        },
      },
    ],
  },
  {
    id: 'real-plane-landing',
    track: 'realPlane',
    recommendedView: 'cockpit',
    spawn: { anchor: 'mainRunway', offset: [0, 75, -620], speed: 38 },
    steps: [
      {
        id: 'set-flaps',
        promptKey: 'realPlaneLanding.setFlaps',
        controlHint: { control: 'throttle', direction: -1 },
        scoreWeight: 20,
        scoreLabelKey: 'controls',
        hintAfter: 12,
        checkpoint: { anchor: 'mainRunway', offset: [0, 75, -620], speed: 38 },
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
        speedGuide: { min: 25, max: 38, warnAbove: 46, speedKind: 'air' },
        hintAfter: 20,
        checkpoint: { anchor: 'mainRunway', offset: [0, 62, -520], speed: 34 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 40,
          labelKey: 'rings',
          gates: [
            { at: [0, 50, -380], radius: 22 },
            { at: [0, 30, -190], radius: 20 },
            { at: [0, 12, -30], radius: 18 },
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
        checkpoint: { anchor: 'mainRunway', offset: [0, 18, -90], speed: 32 },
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
