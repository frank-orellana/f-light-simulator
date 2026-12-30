// FPV drone training track (Whoop 75 / Racer 5) in FPV cockpit view at rcPad.
import type { GateSpec, LessonDefinition, SpawnPose, ZoneSpec } from '../training.ts';
import { rotorController } from './controller.ts';
import { HAND_OVER, HAND_OVER_NOW } from './practice.ts';

const DRONE_PAD: ZoneSpec = { center: [0, 0, 0], shape: 'circle', size: [7, 0, 7] };

const ON_PAD: SpawnPose = { anchor: 'rcPad' };
const HOVERING: SpawnPose = { anchor: 'rcPad', offset: [0, 5, 0] };
const FORWARD_START: SpawnPose = { anchor: 'rcPad', offset: [0, 3.5, 0] };
const ACRO_START: SpawnPose = { anchor: 'rcPad', offset: [0, 14, 0], speed: 5 };
/** A long shallow final, so the tilted camera keeps the glowing pad ring in view all the way in. */
const LANDING_START: SpawnPose = { anchor: 'rcPad', offset: [0, 10, -44], speed: 4 };
/** The practice starts farther back, level: one thing at a time before the descent. */
const LANDING_PRACTICE_START: SpawnPose = { anchor: 'rcPad', offset: [0, 10, -66], speed: 4 };
const LANDING_GATES: readonly GateSpec[] = [{ at: [0, 7.5, -24], radius: 7.5 }, { at: [0, 4, -10], radius: 7.5 }];

export const FPV_DRONE_LESSONS: readonly LessonDefinition[] = [
  rotorController({
    id: 'fpv-drone-controller', track: 'fpvDrone', lift: 'throttle',
    spawn: { anchor: 'rcPad' },
    hover: { anchor: 'rcStrip', offset: [0, 5, 20] }, size: 1,
    pilot: { view: 'cockpit', banner: 'gogglesStart', promptKey: 'rotorController.goggles' },
  }),
  {
    id: 'fpv-drone-hover',
    track: 'fpvDrone',
    recommendedView: 'cockpit',
    spawn: ON_PAD,
    steps: [
      // Practice, one flight: the throttle alone, then the turn each way, then the tilt.
      {
        id: 'lift', promptKey: 'fpvHover.lift',
        autopilot: ['wings'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        scoreWeight: 0, hintAfter: 14,
        goal: { kind: 'hover', center: [0, 0, 0], radius: 6, minAgl: 1, maxAgl: 4, maxSpeed: 2.5, maxVerticalSpeed: 0.8, holdSeconds: 1 },
      },
      {
        id: 'higher', promptKey: 'fpvHover.higher',
        autopilot: ['wings'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'turnYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'rcPad', offset: [0, 2, 0] },
        goal: { kind: 'hover', center: [0, 0, 0], radius: 7, minAgl: 4, maxAgl: 8.5, maxSpeed: 2.5, maxVerticalSpeed: 0.8, holdSeconds: 1.5 },
      },
      {
        id: 'look-right', promptKey: 'fpvHover.lookRight',
        autopilot: ['hover'], lockControls: ['throttle', 'roll', 'pitch'],
        controlHint: { control: 'yaw', direction: 1 },
        scoreWeight: 0, hintAfter: 14,
        checkpoint: HOVERING,
        goal: { kind: 'heading', turnDelta: Math.PI / 2 },
      },
      {
        id: 'look-left', promptKey: 'fpvHover.lookLeft',
        autopilot: ['hover'], lockControls: ['throttle', 'roll', 'pitch'],
        controlHint: { control: 'yaw', direction: -1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'tiltYours', seconds: HAND_OVER },
        checkpoint: { ...HOVERING, headingOffset: Math.PI / 2 },
        goal: { kind: 'heading', targetOffset: 0, tolerance: 0.26, holdSeconds: 0.7 },
      },
      {
        id: 'ahead', promptKey: 'fpvHover.ahead',
        autopilot: ['hover'], lockControls: ['throttle'],
        controlHint: { control: 'pitch', direction: -1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: HOVERING,
        goal: { kind: 'hover', center: [0, 0, 12], radius: 4, minAgl: 1, maxAgl: 11, maxSpeed: 1.5, holdSeconds: 1.5 },
      },
      // Alone: up in two stages, and a half turn each way.
      {
        id: 'low-hover', promptKey: 'fpvHover.lowHover',
        controlHint: { control: 'throttle', direction: 1 },
        scoreWeight: 35, scoreLabelKey: 'hover', hintAfter: 14,
        checkpoint: ON_PAD, teleportOnEnter: true, fade: true,
        goal: { kind: 'hover', center: [0, 0, 0], radius: 6, minAgl: 1, maxAgl: 4, maxSpeed: 2.5, holdSeconds: 2.5 },
      },
      {
        id: 'high-hover', promptKey: 'fpvHover.highHover',
        controlHint: { control: 'throttle', direction: 1 },
        scoreWeight: 35, scoreLabelKey: 'hover', hintAfter: 14,
        checkpoint: { anchor: 'rcPad', offset: [0, 2, 0] },
        goal: { kind: 'hover', center: [0, 0, 0], radius: 7, minAgl: 4, maxAgl: 8.5, maxSpeed: 2.5, holdSeconds: 2.5 },
      },
      {
        id: 'turn-right', promptKey: 'fpvHover.turnRight',
        controlHint: { control: 'yaw', direction: 1 },
        scoreWeight: 15, scoreLabelKey: 'turns', hintAfter: 14,
        checkpoint: HOVERING,
        goal: { kind: 'heading', turnDelta: Math.PI },
      },
      {
        id: 'turn-left', promptKey: 'fpvHover.turnLeft',
        controlHint: { control: 'yaw', direction: -1 },
        scoreWeight: 15, scoreLabelKey: 'turns', hintAfter: 14,
        checkpoint: { ...HOVERING, headingOffset: Math.PI },
        goal: { kind: 'heading', turnDelta: -Math.PI },
      },
    ],
  },
  {
    id: 'fpv-drone-forward',
    track: 'fpvDrone',
    recommendedView: 'cockpit',
    spawn: FORWARD_START,
    steps: [
      // Practice, one flight: the pitch alone, then the turns each way, then the height too.
      {
        id: 'pitch-down', promptKey: 'fpvForward.pitchDown',
        autopilot: ['hover'], lockControls: ['throttle', 'roll', 'yaw'],
        controlHint: { control: 'pitch', direction: -1 },
        hintAfter: 14,
        after: { textKey: 'turnsYours', seconds: HAND_OVER },
        checkpoint: FORWARD_START,
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [{ at: [0, 3.5, 25], radius: 7 }, { at: [0, 3.5, 45], radius: 7 }] },
      },
      {
        id: 'turn-right', promptKey: 'fpvForward.turnRight',
        autopilot: ['hover'], lockControls: ['throttle'],
        controlHint: { control: 'roll', direction: 1 },
        hintAfter: 16,
        checkpoint: { anchor: 'rcPad', offset: [0, 3.5, 48], speed: 4 },
        alsoHints: [{ control: 'yaw', direction: 1 }],
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [{ at: [7, 3.5, 74], radius: 7 }, { at: [17, 3.5, 92], radius: 7 }] },
      },
      {
        id: 'turn-left', promptKey: 'fpvForward.turnLeft',
        autopilot: ['hover'], lockControls: ['throttle'],
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 16,
        after: { textKey: 'heightYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'rcPad', offset: [17, 3.5, 94], speed: 4 },
        alsoHints: [{ control: 'yaw', direction: -1 }],
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [{ at: [15, 3.5, 116], radius: 7 }, { at: [2, 3.5, 134], radius: 7 }] },
      },
      {
        id: 'climb', promptKey: 'fpvForward.climb',
        autopilot: ['easy'],
        controlHint: { control: 'throttle', direction: 1 },
        hintAfter: 16,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'rcPad', offset: [0, 3.5, 137], headingOffset: -0.6, speed: 4 },
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [{ at: [-13, 7, 156], radius: 7 }, { at: [-26, 11, 176], radius: 7 }] },
      },
      // Alone: off the pad, turns both ways, and the orb.
      {
        id: 'pitch-forward', promptKey: 'fpvForward.pitchForward',
        controlHint: { control: 'pitch', direction: -1 },
        hintAfter: 14,
        checkpoint: ON_PAD, teleportOnEnter: true, fade: true,
        goal: { kind: 'gateSequence', forgiving: true, weight: 25, labelKey: 'rings', gates: [{ at: [0, 3, 25], radius: 7 }] },
      },
      {
        id: 'slalom', promptKey: 'fpvForward.slalom',
        controlHint: { control: 'roll', direction: 0 },
        hintAfter: 18,
        checkpoint: { anchor: 'rcPad', offset: [0, 3.5, 28], speed: 4 },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 40, labelKey: 'rings',
          gates: [{ at: [8, 4, 55], radius: 8 }, { at: [-8, 4, 85], radius: 8 }, { at: [0, 4, 115], radius: 8 }],
        },
      },
      {
        id: 'orb-chase', promptKey: 'fpvForward.orbChase',
        controlHint: { control: 'roll', direction: -1 },
        hintAfter: 20,
        checkpoint: { anchor: 'rcPad', offset: [0, 4.5, 115], speed: 4 },
        goal: {
          kind: 'pursuit',
          // Starts 17 m ahead of slalom's final gate [0, 4, 115] and curves smoothly forward-left (no hairpin).
          waypoints: [[0, 5, 132], [-18, 6, 146], [-34, 6, 122], [-26, 6, 78], [-6, 5, 58], [16, 6, 82], [16, 6, 116]],
          baseSpeed: 6, minSpeed: 4, maxSpeed: 9, captureRadius: 12, targetSeconds: 5, weight: 35, labelKey: 'pursuit',
        },
      },
    ],
  },
  {
    id: 'fpv-drone-acro',
    track: 'fpvDrone',
    recommendedView: 'cockpit',
    requireAssist: 'acro',
    spawn: ACRO_START,
    steps: [
      // Practice, one flight. Nothing levels it in Acro, so no autopilot helps: the sticks not in use stay
      // centred, which keeps the attitude. The throttle is the player's all along: held at 0 it would fall.
      {
        id: 'hold-height', promptKey: 'fpvAcro.holdHeight',
        lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'throttle', direction: 1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'rollYours', seconds: HAND_OVER },
        checkpoint: ACRO_START,
        goal: { kind: 'altitude', minAgl: 9, maxAgl: 22, holdSeconds: 4 },
      },
      {
        id: 'bank-right', promptKey: 'fpvAcro.bankRight',
        lockControls: ['pitch'],
        controlHint: { control: 'roll', direction: 1 },
        scoreWeight: 0, hintAfter: 18,
        checkpoint: ACRO_START,
        alsoHints: [{ control: 'yaw', direction: 1 }],
        goal: { kind: 'heading', turnDelta: Math.PI / 2 },
      },
      {
        id: 'bank-left', promptKey: 'fpvAcro.bankLeft',
        lockControls: ['pitch'],
        controlHint: { control: 'roll', direction: -1 },
        scoreWeight: 0, hintAfter: 18,
        after: { textKey: 'pitchYours', seconds: HAND_OVER },
        checkpoint: ACRO_START,
        alsoHints: [{ control: 'yaw', direction: -1 }],
        goal: { kind: 'heading', turnDelta: -Math.PI / 2 },
      },
      {
        id: 'nose-down', promptKey: 'fpvAcro.noseDown',
        controlHint: { control: 'pitch', direction: -1 },
        scoreWeight: 0, hintAfter: 16,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: ACRO_START,
        goal: {
          kind: 'all', holdSeconds: 2.5,
          goals: [{ kind: 'altitude', minAgl: 6, maxAgl: 30 }, { kind: 'speed', min: 4 }],
        },
      },
      // Alone, one flight again: level, through the air gates (left, then right), and a quarter turn each way.
      {
        id: 'hold-level', promptKey: 'fpvAcro.holdLevel',
        controlHint: { control: 'pitch', direction: 0 },
        scoreWeight: 30, scoreLabelKey: 'levelOut', hintAfter: 15,
        checkpoint: ACRO_START, teleportOnEnter: true, fade: true,
        goal: { kind: 'altitude', minAgl: 7, maxAgl: 30, holdSeconds: 3 },
      },
      {
        id: 'air-gates', promptKey: 'fpvAcro.airGates',
        controlHint: { control: 'roll', direction: 0 },
        hintAfter: 20,
        checkpoint: { anchor: 'rcPad', offset: [0, 15, 15], speed: 5 },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 40, labelKey: 'rings',
          gates: [{ at: [0, 15, 55], radius: 12 }, { at: [-22, 16, 95], radius: 13 }, { at: [-22, 16, 145], radius: 13 }],
        },
      },
      {
        id: 'turn-left', promptKey: 'fpvAcro.turnLeft',
        controlHint: { control: 'roll', direction: -1 },
        scoreWeight: 15, scoreLabelKey: 'turns', hintAfter: 18,
        checkpoint: { anchor: 'rcPad', offset: [-22, 16, 145], speed: 5 },
        goal: { kind: 'heading', turnDelta: -Math.PI / 2 },
      },
      {
        id: 'turn-right', promptKey: 'fpvAcro.turnRight',
        controlHint: { control: 'roll', direction: 1 },
        scoreWeight: 15, scoreLabelKey: 'turns', hintAfter: 18,
        checkpoint: { anchor: 'rcPad', offset: [-22, 16, 145], speed: 5 },
        goal: { kind: 'heading', turnDelta: Math.PI / 2 },
      },
    ],
  },
  {
    id: 'fpv-drone-landing',
    track: 'fpvDrone',
    recommendedView: 'cockpit',
    spawn: LANDING_PRACTICE_START,
    steps: [
      // Practice, one landing kept in line: the pitch alone, then the throttle too.
      {
        id: 'ease-ahead', promptKey: 'fpvLanding.easeAhead',
        autopilot: ['hover'], lockControls: ['throttle', 'roll', 'yaw'],
        controlHint: { control: 'pitch', direction: -1 },
        hintAfter: 14,
        after: { textKey: 'powerYours', seconds: HAND_OVER_NOW },
        checkpoint: LANDING_PRACTICE_START,
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [{ at: [0, 10, -48], radius: 7 }] },
      },
      {
        id: 'come-down', promptKey: 'fpvLanding.comeDown',
        autopilot: ['wings'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'throttle', direction: -1 },
        hintAfter: 16,
        checkpoint: LANDING_START,
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: LANDING_GATES },
      },
      {
        id: 'settle', promptKey: 'fpvLanding.settle',
        autopilot: ['wings'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'throttle', direction: -1 },
        scoreWeight: 0, hintAfter: 15,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'rcPad', offset: [0, 4.5, -10], speed: 2 },
        // Continues the approach guide smoothly down into the center of DRONE_PAD.
        guidePath: [[0, 2, -5], [0, 0.2, 0]],
        goal: { kind: 'landing', zone: DRONE_PAD, maxSinkRate: 3.5, stopSpeed: 1.2, maxThrottle: 0.1, holdSeconds: 0.6 },
      },
      // Alone: the same landing.
      {
        id: 'approach', promptKey: 'fpvLanding.approach',
        controlHint: { control: 'throttle', direction: -1 },
        hintAfter: 15,
        checkpoint: LANDING_START, teleportOnEnter: true, fade: true,
        goal: { kind: 'gateSequence', forgiving: true, weight: 40, labelKey: 'rings', gates: LANDING_GATES },
      },
      {
        id: 'touchdown', promptKey: 'fpvLanding.touchdown',
        controlHint: { control: 'throttle', direction: -1 },
        scoreWeight: 60, scoreLabelKey: 'stopBox', hintAfter: 15,
        checkpoint: { anchor: 'rcPad', offset: [0, 4.5, -10], speed: 2 },
        // Continues the approach guide smoothly down into the center of DRONE_PAD.
        guidePath: [[0, 2, -5], [0, 0.2, 0]],
        goal: { kind: 'landing', zone: DRONE_PAD, maxSinkRate: 3.5, stopSpeed: 1.2, maxThrottle: 0.1, holdSeconds: 0.6 },
      },
    ],
  },
];
