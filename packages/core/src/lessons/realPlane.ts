// Full-size airplane training track (Tourer) in cockpit view on the 700 m main runway.
import type { Vec3 } from '../math.ts';
import type { GateSpec, LessonDefinition, LessonStep, StepFail, ZoneSpec } from '../training.ts';
import { checklistSteps } from './checklist.ts';
import { controlScene, openingSteps, turnScenes } from './controller.ts';
import { HAND_OVER, HAND_OVER_NOW } from './practice.ts';

// Hold-short box sits on connector A2 (world [89, 0, -180], facing west toward the main runway),
// expressed relative to `apronTaxi` ([102, 0, -68], heading Math.PI south).
const HOLD_SHORT_BOX: ZoneSpec = {
  center: [13, 0, 112],
  headingOffset: Math.PI / 2,
  shape: 'rect',
  size: [14, 0, 22],
};
const MAIN_RUNWAY_ZONE: ZoneSpec = { center: [0, 0, 300], shape: 'rect', size: [22, 0, 600] };
// The practice's, before the connector north of the apron: its taxiway turns left to the runway
// (world [89, 0, 180], from `apron`, [100, 0, -15] heading north).
const PRACTICE_BOX: ZoneSpec = { center: [-11, 0, 195], headingOffset: -Math.PI / 2, shape: 'rect', size: [14, 0, 22] };
const PRACTICE_TAXI = { anchor: 'apron', offset: [2, 0, 95] as Vec3 };
const TAXI_SPEED = { min: 3, max: 7.5, warnAbove: 10.5 };
const TAXI_TRACK = { softOffset: 4, warnOffset: 7.5, control: 'yaw' } as const;
const taxiFails = (zone: ZoneSpec): readonly StepFail[] => [
  { kind: 'offGround', reasonKey: 'leftGround' },
  { kind: 'overshoot', zone, margin: 8, reasonKey: 'overshotBox' },
  // Straight on, past the turn to the box: the box's own end is never reached there.
  { kind: 'maxDistance', radius: Math.abs(zone.center[2]) + 25, reasonKey: 'missedTurn' },
];
const stopBefore = (zone: ZoneSpec) => ({
  controlHint: { control: 'throttle', direction: -1 },
  speedGuide: { min: 0, max: 2.5, warnAbove: 8.5 },
  trackGuide: { softOffset: 4.5, warnOffset: 8, control: 'yaw' },
  hintAfter: 14,
  goal: { kind: 'zone', zone, onGround: true, maxSpeed: 1.8, holdSeconds: 0.8 },
  fail: taxiFails(zone),
} as const satisfies Partial<LessonStep>);

// It runs about 270 m, then climbs about 3 m/s at 34 m/s (aircraft.ts, TOURER).
const RUNWAY_GATE: GateSpec = { at: [0, 3, 130], radius: 10 };
const LIFT_OFF_GUIDE: readonly Vec3[] = [[0, 0.2, 260], [0, 5, 400], [0, 14, 520]];
const CLIMB_GATES: readonly GateSpec[] = [{ at: [0, 25, 640], radius: 21 }, { at: [0, 52, 960], radius: 28 }];
const CLIMB_SPEED = { min: 27, max: 38, warnAbove: 46, speedKind: 'air' } as const;
const AFTER_CLIMB = { anchor: 'mainRunway', offset: [0, 60, 900] as Vec3, speed: 36 };

// Every corner of the circuit is a 90° turn of 300 m radius: a 28° bank at 40 m/s. The practice's are wider.
const CIRCUIT_START = { anchor: 'mainRunway', offset: [0, 140, 500] as Vec3, speed: 40 };
const TURNS_START = { anchor: 'mainRunway', offset: [0, 140, -250] as Vec3, speed: 40 };

// About 4.8° down with flaps onto the main runway; further out, time for the flaps first.
const FINAL_START = { anchor: 'mainRunway', offset: [0, 74, -1050] as Vec3, speed: 36 };
const SLOPE_GATES: readonly GateSpec[] = [
  { at: [0, 48, -500], radius: 24 }, { at: [0, 29, -270], radius: 22 }, { at: [0, 11, -55], radius: 20 },
];
const SLOPE_SPEED = { min: 26, max: 35, warnAbove: 42, speedKind: 'air' } as const;
const SET_FLAPS = {
  controlHint: { control: 'flaps', direction: 1 },
  hintAfter: 12,
  checkpoint: FINAL_START,
  goal: {
    kind: 'any',
    goals: [{ kind: 'control', control: 'flaps', min: 0.25 }, { kind: 'speed', speedKind: 'air', max: 35 }],
  },
} as const satisfies Partial<LessonStep>;
const LAND = {
  controlHint: { control: 'pitch', direction: 1 },
  hintAfter: 20,
  checkpoint: { anchor: 'mainRunway', offset: [0, 20, -140], speed: 31 },
  // On from the last gate down onto the runway's centre line, with no bend back up.
  guidePath: [[0, 4, 25], [0, 0.8, 120], [0, 0.2, 290]],
  goal: { kind: 'landing', zone: MAIN_RUNWAY_ZONE, maxSinkRate: 4.5, stopSpeed: 3, maxThrottle: 0.15, holdSeconds: 0.6 },
  fail: [{ kind: 'overshoot', zone: MAIN_RUNWAY_ZONE, margin: 30, reasonKey: 'overshotRunway' }],
} as const satisfies Partial<LessonStep>;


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
          { id: 'yaw-right', banner: 'noseRight', direction: 1, after: 'noseNotice', weight: 8 },
          { id: 'yaw-left', banner: 'noseLeft', direction: -1, weight: 7 },
        ],
      }),
      ...controlScene({
        control: 'pitch', at: AIR, fail: AIR_FAILS, autopilot: ['speed', 'wings'], tag: { part: 'elevator', textKey: 'tagElevator' },
        promptKey: 'rcPlaneController.pitch', banner: 'elevatorShow', seen: 'elevatorSeen', moves: [
          { id: 'pitch-up', banner: 'pitchUp', direction: 1, after: 'pitchNotice', weight: 8 },
          { id: 'pitch-down', banner: 'pitchDown', direction: -1, weight: 7 },
        ],
      }),
      ...controlScene({
        control: 'roll', at: AIR, fail: AIR_FAILS, autopilot: ['speed', 'height'], tag: { part: 'ailerons', textKey: 'tagAilerons' },
        promptKey: 'rcPlaneController.roll', banner: 'aileronsShow', seen: 'aileronsSeen', moves: [
          { id: 'bank-right', banner: 'bankRight', direction: 1, after: 'rollNotice', weight: 8 },
          { id: 'bank-left', banner: 'bankLeft', direction: -1, weight: 7 },
        ],
      }),
      ...turnScenes(AIR, AIR_FAILS),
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
        scoreWeight: 15, scoreLabelKey: 'takeoff', byHand: true,
        goal: { kind: 'takeoff', minAgl: 3 },
      },
    ],
  },
  {
    id: 'real-plane-cockpit',
    track: 'realPlane',
    recommendedView: 'cockpit',
    spawn: PRACTICE_TAXI,
    steps: [
      // Practice, north of the apron: power alone, then the rudder alone and a turn left, then stopping.
      {
        id: 'roll-ahead', promptKey: 'realPlaneCockpit.rollAhead',
        autopilot: ['straight'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        speedGuide: TAXI_SPEED,
        hintAfter: 12,
        after: { textKey: 'steerYours', seconds: HAND_OVER },
        checkpoint: PRACTICE_TAXI,
        guidePath: [[2, 0.16, 105], [2, 0.16, 118]],
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [{ at: [2, 2.5, 118], radius: 9 }] },
        fail: taxiFails(PRACTICE_BOX),
      },
      {
        id: 'steer', promptKey: 'realPlaneCockpit.steer',
        autopilot: ['taxi'], lockControls: ['throttle', 'roll', 'pitch'],
        controlHint: { control: 'yaw', direction: -1 },
        trackGuide: TAXI_TRACK,
        hintAfter: 16,
        after: { textKey: 'powerYours', seconds: HAND_OVER },
        checkpoint: { ...PRACTICE_TAXI, offset: [2, 0, 118] },
        guidePath: [[2, 0.16, 135], [2, 0.16, 155], [2, 0.16, 178], [0.5, 0.16, 187], [-3, 0.16, 193]],
        // The last ring looks left, beside the line: rolling straight on does not go through it.
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 0,
          gates: [{ at: [2, 2.5, 158], radius: 9 }, { at: [0, 2.5, 190], radius: 9, headingOffset: -Math.PI / 4 }, { at: [-1.5, 2.5, 194], radius: 9, headingOffset: -Math.PI / 2 }],
        },
        fail: taxiFails(PRACTICE_BOX),
      },
      {
        id: 'stop', promptKey: 'realPlaneCockpit.stop',
        ...stopBefore(PRACTICE_BOX),
        scoreWeight: 0,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: { ...PRACTICE_TAXI, offset: [2, 0, 170] },
      },
      // Alone, south of the apron: the other way, and a turn right.
      {
        id: 'taxi-runway', promptKey: 'realPlaneCockpit.taxiRunway',
        controlHint: { control: 'throttle', direction: 1 },
        speedGuide: TAXI_SPEED,
        trackGuide: TAXI_TRACK,
        hintAfter: 16,
        checkpoint: { anchor: 'apronTaxi' }, teleportOnEnter: true, fade: true,
        // Down Taxiway A from the apron, then right onto connector A2 towards the main runway.
        guidePath: [[0, 0.16, 20], [0, 0.16, 52], [0, 0.16, 84], [0, 0.16, 102], [5, 0.16, 111]],
        markers: [{
          kind: 'path', points: [[0, 0, 14], [0, 0, 34], [0, 0, 54], [0, 0, 74], [0, 0, 92]],
          hitRadius: 6, weight: 30, labelKey: 'boxes',
        }],
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 30, labelKey: 'rings',
          gates: [{ at: [0, 2.5, 50], radius: 9 }, { at: [0, 2.5, 92], radius: 9 }],
        },
        fail: taxiFails(HOLD_SHORT_BOX),
      },
      {
        id: 'hold-short', promptKey: 'realPlaneCockpit.holdShort',
        ...stopBefore(HOLD_SHORT_BOX),
        scoreWeight: 40, scoreLabelKey: 'stopBox',
        checkpoint: { anchor: 'apronTaxi', offset: [0, 0, 90] },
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
      // Practice, one takeoff: power, then the nose, then level flight; kept straight for them.
      {
        id: 'full-power', promptKey: 'realPlaneTakeoff.fullPower',
        autopilot: ['straight'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        hintAfter: 12,
        after: { textKey: 'noseYours', seconds: HAND_OVER_NOW },
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [RUNWAY_GATE] },
      },
      {
        id: 'rotate', promptKey: 'realPlaneTakeoff.rotate',
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'pitch', direction: 1 },
        scoreWeight: 0, byHand: true,
        hintAfter: 14,
        checkpoint: { anchor: 'mainRunway' },
        guidePath: LIFT_OFF_GUIDE,
        goal: { kind: 'takeoff', minAgl: 5 },
      },
      {
        id: 'climb-out', promptKey: 'realPlaneTakeoff.climbOut',
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'pitch', direction: 1 },
        speedGuide: CLIMB_SPEED,
        hintAfter: 20, byHand: true,
        checkpoint: { anchor: 'mainRunway', offset: [0, 16, 440], speed: 34 },
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: CLIMB_GATES },
      },
      {
        id: 'level-out', promptKey: 'realPlaneTakeoff.levelOut',
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'pitch', direction: -1 },
        scoreWeight: 0,
        hintAfter: 15,
        checkpoint: AFTER_CLIMB,
        // The yoke let go, not only a height it climbs through.
        goal: {
          kind: 'all', holdSeconds: 2,
          goals: [{ kind: 'altitude', minAgl: 25, maxAgl: 120 }, { kind: 'control', control: 'pitch', min: -0.15, max: 0.15 }],
        },
      },
      {
        id: 'power-back', promptKey: 'realPlaneTakeoff.powerBack',
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'throttle', direction: -1 },
        scoreWeight: 0,
        hintAfter: 12,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: AFTER_CLIMB,
        goal: { kind: 'control', control: 'throttle', min: 0.6, max: 0.9, holdSeconds: 1.5 },
      },
      // Alone, from the runway.
      {
        id: 'solo-takeoff', promptKey: 'realPlaneTakeoff.soloTakeoff',
        controlHint: { control: 'throttle', direction: 1 },
        trackGuide: { softOffset: 4.5, warnOffset: 8, control: 'yaw' },
        hintAfter: 20,
        checkpoint: { anchor: 'mainRunway' }, teleportOnEnter: true, fade: true,
        guidePath: [[0, 0.2, 130], ...LIFT_OFF_GUIDE, ...CLIMB_GATES.map((g) => g.at)],
        goal: { kind: 'gateSequence', forgiving: true, weight: 75, labelKey: 'rings', gates: [RUNWAY_GATE, ...CLIMB_GATES] },
      },
      {
        id: 'solo-level', promptKey: 'realPlaneTakeoff.soloLevel',
        controlHint: { control: 'pitch', direction: 0 },
        scoreWeight: 25, scoreLabelKey: 'levelOut',
        hintAfter: 15,
        checkpoint: AFTER_CLIMB,
        goal: { kind: 'altitude', minAgl: 40, maxAgl: 100, holdSeconds: 4 },
      },
    ],
  },
  {
    id: 'real-plane-circuit',
    track: 'realPlane',
    recommendedView: 'cockpit',
    spawn: TURNS_START,
    steps: [
      // Practice, one flight: the bank alone to the left, the height too to the right, then down by the power.
      {
        id: 'turn-left', promptKey: 'realPlaneCircuit.turnLeft',
        autopilot: ['speed', 'height'], lockControls: ['throttle', 'pitch', 'yaw'],
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 20,
        after: { textKey: 'heightYours', seconds: HAND_OVER },
        checkpoint: TURNS_START,
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 0,
          gates: [
            { at: [0, 140, -80], radius: 30 },
            { at: [-105, 140, 175], headingOffset: -Math.PI / 4, radius: 40 },
            { at: [-360, 140, 280], headingOffset: -Math.PI / 2, radius: 45 },
          ],
        },
      },
      {
        id: 'turn-right', promptKey: 'realPlaneCircuit.turnRight',
        autopilot: ['speed'], lockControls: ['throttle', 'yaw'],
        controlHint: { control: 'roll', direction: 1 },
        alsoHints: [{ control: 'pitch', direction: 1 }],
        hintAfter: 20,
        after: { textKey: 'powerYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'mainRunway', offset: [-380, 140, 280], headingOffset: -Math.PI / 2, speed: 40 },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 0,
          gates: [
            { at: [-785, 140, 395], headingOffset: -Math.PI / 4, radius: 45 },
            { at: [-890, 140, 650], headingOffset: 0, radius: 45 },
          ],
        },
      },
      {
        id: 'descend', promptKey: 'realPlaneCircuit.descend',
        autopilot: ['wings'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'throttle', direction: -1 },
        scoreWeight: 0,
        hintAfter: 15,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'mainRunway', offset: [-890, 138, 660], speed: 40 },
        goal: { kind: 'altitude', minAgl: 60, maxAgl: 115 },
      },
      // Alone: the circuit, all left turns, down to final.
      {
        id: 'crosswind', promptKey: 'realPlaneCircuit.crosswind',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 25,
        checkpoint: CIRCUIT_START, teleportOnEnter: true, fade: true,
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 30, labelKey: 'rings',
          gates: [{ at: [-300, 140, 860], headingOffset: -Math.PI / 2, radius: 40 }],
        },
      },
      {
        id: 'downwind', promptKey: 'realPlaneCircuit.downwind',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 25,
        checkpoint: { anchor: 'mainRunway', offset: [-420, 140, 860], headingOffset: -Math.PI / 2, speed: 40 }, // before the turn
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 40, labelKey: 'rings',
          gates: [
            { at: [-720, 140, 500], headingOffset: Math.PI, radius: 42 },
            { at: [-720, 140, -160], headingOffset: Math.PI, radius: 42 },
          ],
        },
      },
      {
        id: 'base-final', promptKey: 'realPlaneCircuit.baseFinal',
        controlHint: { control: 'roll', direction: -1 },
        alsoHints: [{ control: 'throttle', direction: -1 }],
        hintAfter: 25,
        checkpoint: { anchor: 'mainRunway', offset: [-720, 138, -200], headingOffset: Math.PI, speed: 38 },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 30, labelKey: 'rings',
          gates: [
            { at: [-380, 110, -490], headingOffset: Math.PI / 2, radius: 42 },
            { at: [0, 75, -180], headingOffset: 0, radius: 40 },
          ],
        },
      },
    ],
  },
  {
    id: 'real-plane-landing',
    track: 'realPlane',
    recommendedView: 'cockpit',
    spawn: FINAL_START,
    steps: [
      // Practice, one landing from the approach to a stop; kept on the runway's line for them.
      {
        id: 'practice-flaps', promptKey: 'realPlaneLanding.setFlaps',
        ...SET_FLAPS,
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        scoreWeight: 0,
      },
      {
        id: 'practice-slope', promptKey: 'realPlaneLanding.followDown',
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'throttle', direction: -1 },
        speedGuide: SLOPE_SPEED,
        hintAfter: 20,
        checkpoint: { ...FINAL_START, offset: [0, 70, -840], speed: 34 },
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: SLOPE_GATES },
      },
      {
        id: 'practice-flare', promptKey: 'realPlaneLanding.flare',
        ...LAND,
        autopilot: ['straight'], lockControls: ['roll', 'yaw'],
        alsoHints: [{ control: 'throttle', direction: -1 }],
        scoreWeight: 0,
        after: { textKey: 'allYours', seconds: HAND_OVER },
      },
      // Alone: the same landing.
      {
        id: 'set-flaps', promptKey: 'realPlaneLanding.soloFlaps',
        ...SET_FLAPS,
        alsoHints: [{ control: 'throttle', direction: -1 }],
        teleportOnEnter: true, fade: true,
        scoreWeight: 20, scoreLabelKey: 'controls',
      },
      {
        id: 'glideslope', promptKey: 'realPlaneLanding.glideslope',
        controlHint: { control: 'throttle', direction: -1 },
        speedGuide: SLOPE_SPEED,
        hintAfter: 20,
        checkpoint: { ...FINAL_START, offset: [0, 70, -840], speed: 34 },
        goal: { kind: 'gateSequence', forgiving: true, weight: 40, labelKey: 'rings', gates: SLOPE_GATES },
      },
      {
        id: 'touchdown', promptKey: 'realPlaneLanding.touchdown',
        ...LAND,
        trackGuide: { softOffset: 5.5, warnOffset: 9, control: 'yaw' },
        scoreWeight: 40, scoreLabelKey: 'stopBox',
      },
    ],
  },
];
