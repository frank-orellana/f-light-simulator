// Full-size helicopter training track (Piston Trainer) in cockpit view on the apron.
// Note: PISTON_TRAINER skids sit 1.0 m below CG, so 2.0–6.0 m CG AGL corresponds to 1–5 m skid height.
import type { GateSpec, LessonDefinition, SpawnPose, ZoneSpec } from '../training.ts';
import { rotorController } from './controller.ts';
import { checklistSteps } from './checklist.ts';
import { HAND_OVER, HAND_OVER_NOW } from './practice.ts';

const APRON_PAD: ZoneSpec = { center: [0, 0, 0], shape: 'circle', size: [12, 0, 12] };

const ON_APRON: SpawnPose = { anchor: 'apron' };
const HOVERING: SpawnPose = { anchor: 'apron', offset: [0, 3, 0] };
/** A steady helicopter approach (7 to 8°) down Taxiway A onto the main apron. */
const APPROACH_START: SpawnPose = { anchor: 'apron', offset: [0, 52, -380], speed: 22 };
/** The practice starts farther back, level: one thing at a time before the descent. */
const PRACTICE_START: SpawnPose = { anchor: 'apron', offset: [0, 52, -470], speed: 22 };
const APPROACH_GATES: readonly GateSpec[] = [{ at: [0, 38, -260], radius: 22 }, { at: [0, 24, -150], radius: 20 }, { at: [0, 11, -60], radius: 18 }];

export const REAL_HELI_LESSONS: readonly LessonDefinition[] = [
  rotorController({
    id: 'real-heli-controller', track: 'realHeli', lift: 'collective',
    spawn: { anchor: 'apron' },
    hover: { anchor: 'mainRunway', offset: [0, 20, 100] }, size: 4,
    pilot: { view: 'cockpit', banner: 'cockpitStart', promptKey: 'rcPlaneController.cockpit' },
  }),
  {
    id: 'real-heli-hover',
    track: 'realHeli',
    recommendedView: 'cockpit',
    spawn: ON_APRON,
    steps: [
      // The checklist first, as a pilot reads it before the lift-off.
      ...checklistSteps('helicopter', 'beforeLiftOff'),
      // Practice, one flight: the collective alone, then the pedals each way, then the cyclic.
      {
        id: 'lift', promptKey: 'realHeliHover.lift',
        autopilot: ['wings'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'collective', direction: 1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'pedalsYours', seconds: HAND_OVER },
        goal: { kind: 'hover', center: [0, 0, 0], radius: 10, minAgl: 2, maxAgl: 6, maxSpeed: 2.5, maxVerticalSpeed: 0.6, holdSeconds: 1 },
      },
      {
        id: 'pedal-left', promptKey: 'realHeliHover.pedalLeft',
        autopilot: ['hover'], lockControls: ['collective', 'roll', 'pitch'],
        // Left first: the open runway is there, the hangars are 21 m to the right.
        controlHint: { control: 'yaw', direction: -1 },
        scoreWeight: 0, hintAfter: 14,
        checkpoint: HOVERING,
        goal: { kind: 'heading', turnDelta: -Math.PI / 2 },
      },
      {
        id: 'pedal-right', promptKey: 'realHeliHover.pedalRight',
        autopilot: ['hover'], lockControls: ['collective', 'roll', 'pitch'],
        controlHint: { control: 'yaw', direction: 1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'tiltYours', seconds: HAND_OVER },
        checkpoint: { ...HOVERING, headingOffset: -Math.PI / 2 },
        goal: { kind: 'heading', targetOffset: 0, tolerance: 0.26, holdSeconds: 0.7 },
      },
      {
        id: 'move-ahead', promptKey: 'realHeliHover.moveAhead',
        autopilot: ['hover'], lockControls: ['collective'],
        controlHint: { control: 'pitch', direction: -1 },
        scoreWeight: 0, hintAfter: 16,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: HOVERING,
        goal: { kind: 'hover', center: [0, 0, 18], radius: 6, minAgl: 1, maxAgl: 9, maxSpeed: 1.5, holdSeconds: 2 },
      },
      // Alone: up, hold it, and a turn each way.
      {
        id: 'lift-hover', promptKey: 'realHeliHover.liftHover',
        controlHint: { control: 'collective', direction: 1 },
        scoreWeight: 30, scoreLabelKey: 'takeoff', hintAfter: 14,
        checkpoint: ON_APRON, teleportOnEnter: true, fade: true,
        goal: { kind: 'hover', center: [0, 0, 0], radius: 10, minAgl: 2, maxAgl: 6, maxSpeed: 2.5, holdSeconds: 1.5 },
      },
      {
        id: 'hold-hover', promptKey: 'realHeliHover.holdHover',
        controlHint: { control: 'yaw', direction: 0 },
        scoreWeight: 30, scoreLabelKey: 'hover', hintAfter: 16,
        checkpoint: HOVERING,
        goal: { kind: 'hover', center: [0, 0, 0], radius: 10, minAgl: 2, maxAgl: 6, maxSpeed: 2.2, holdSeconds: 4 },
      },
      {
        id: 'turn-left', promptKey: 'realHeliHover.turnLeft',
        controlHint: { control: 'yaw', direction: -1 },
        scoreWeight: 20, scoreLabelKey: 'turns', hintAfter: 16,
        checkpoint: HOVERING,
        goal: { kind: 'heading', turnDelta: -Math.PI / 2 },
      },
      {
        id: 'turn-right', promptKey: 'realHeliHover.turnRight',
        controlHint: { control: 'yaw', direction: 1 },
        scoreWeight: 20, scoreLabelKey: 'turns', hintAfter: 16,
        checkpoint: { ...HOVERING, headingOffset: -Math.PI / 2 },
        goal: { kind: 'heading', targetOffset: 0, tolerance: 0.26, holdSeconds: 1 },
      },
    ],
  },
  {
    id: 'real-heli-transition',
    track: 'realHeli',
    recommendedView: 'cockpit',
    spawn: ON_APRON,
    steps: [
      // Practice, one flight straight ahead: up, then speed with the height held, then the climb and the levelling.
      {
        id: 'lift', promptKey: 'realHeliTransition.lift',
        autopilot: ['wings'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'collective', direction: 1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'tiltYours', seconds: HAND_OVER },
        goal: { kind: 'hover', center: [0, 0, 0], radius: 10, minAgl: 2.5, maxAgl: 7, maxSpeed: 3, maxVerticalSpeed: 0.6, holdSeconds: 1 },
      },
      {
        id: 'nose-down', promptKey: 'realHeliTransition.noseDown',
        autopilot: ['hover', 'wings'], lockControls: ['collective', 'roll', 'yaw'],
        controlHint: { control: 'pitch', direction: -1 },
        hintAfter: 16,
        after: { textKey: 'powerYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'apron', offset: [0, 4, 0] },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 0,
          gates: [{ at: [0, 5, 60], radius: 9 }, { at: [0, 5, 120], radius: 9 }],
        },
      },
      {
        id: 'climb', promptKey: 'realHeliTransition.climb',
        autopilot: ['wings'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'collective', direction: 1 },
        hintAfter: 18,
        checkpoint: { anchor: 'apron', offset: [0, 5, 125], speed: 14 },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 0,
          gates: [{ at: [0, 24, 270], radius: 22 }, { at: [0, 48, 440], radius: 26 }],
        },
      },
      {
        id: 'level-off', promptKey: 'realHeliTransition.levelOff',
        autopilot: ['wings'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'collective', direction: -1 },
        scoreWeight: 0, hintAfter: 18,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'apron', offset: [0, 50, 450], speed: 22 },
        goal: {
          kind: 'all', holdSeconds: 3,
          goals: [{ kind: 'altitude', minAgl: 30, maxAgl: 85 }, { kind: 'speed', speedKind: 'air', min: 18 }],
        },
      },
      // Alone: the same takeoff.
      {
        id: 'hover-check', promptKey: 'realHeliTransition.hoverCheck',
        controlHint: { control: 'collective', direction: 1 },
        scoreWeight: 25, scoreLabelKey: 'hover', hintAfter: 14,
        checkpoint: ON_APRON, teleportOnEnter: true, fade: true,
        goal: { kind: 'hover', center: [0, 0, 0], radius: 10, minAgl: 2, maxAgl: 6.5, maxSpeed: 3, holdSeconds: 2 },
      },
      {
        id: 'climb-gates', promptKey: 'realHeliTransition.climbGates',
        controlHint: { control: 'pitch', direction: -1 },
        hintAfter: 18,
        checkpoint: { anchor: 'apron', offset: [0, 3.5, 0] },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 45, labelKey: 'rings',
          // Matches Piston Trainer ~55% collective climb (no low-RPM droop) through translational lift.
          gates: [{ at: [0, 24, 130], radius: 22 }, { at: [0, 48, 300], radius: 26 }],
        },
      },
      {
        id: 'cruise', promptKey: 'realHeliTransition.cruise',
        controlHint: { control: 'pitch', direction: 0 },
        scoreWeight: 30, scoreLabelKey: 'levelOut', hintAfter: 18,
        checkpoint: { anchor: 'apron', offset: [0, 50, 310], speed: 24 },
        goal: {
          kind: 'all', holdSeconds: 3,
          goals: [{ kind: 'altitude', minAgl: 30, maxAgl: 85 }, { kind: 'speed', speedKind: 'air', min: 18 }],
        },
      },
    ],
  },
  {
    id: 'real-heli-approach',
    track: 'realHeli',
    recommendedView: 'cockpit',
    spawn: PRACTICE_START,
    steps: [
      // Practice, one flight, kept in line: the cyclic for the speed first, then the collective for the height too.
      {
        id: 'keep-speed', promptKey: 'realHeliApproach.keepSpeed',
        autopilot: ['hover', 'wings'], lockControls: ['collective', 'roll', 'yaw'],
        controlHint: { control: 'pitch', direction: -1 },
        hintAfter: 16,
        after: { textKey: 'powerYours', seconds: HAND_OVER_NOW },
        checkpoint: PRACTICE_START,
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [{ at: [0, 52, -385], radius: 20 }] },
      },
      {
        id: 'come-down', promptKey: 'realHeliApproach.comeDown',
        autopilot: ['wings'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'collective', direction: -1 },
        alsoHints: [{ control: 'pitch', direction: 1 }],
        hintAfter: 20,
        checkpoint: APPROACH_START,
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: APPROACH_GATES },
      },
      {
        id: 'stop-over', promptKey: 'realHeliApproach.stopOver',
        autopilot: ['wings'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'pitch', direction: 1 },
        alsoHints: [{ control: 'collective', direction: 1 }],
        scoreWeight: 0, hintAfter: 18,
        checkpoint: { anchor: 'apron', offset: [0, 12, -60], speed: 12 },
        guidePath: [[0, 6.5, -25], [0, 3.5, 0]],
        goal: { kind: 'hover', center: [0, 0, 0], radius: 12, minAgl: 2, maxAgl: 7.5, maxSpeed: 2.5, holdSeconds: 1.5 },
      },
      {
        id: 'settle', promptKey: 'realHeliApproach.settle',
        autopilot: ['wings'], lockControls: ['roll', 'yaw'],
        controlHint: { control: 'collective', direction: -1 },
        scoreWeight: 0, hintAfter: 16,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'apron', offset: [0, 3.5, 0] },
        goal: { kind: 'landing', zone: APRON_PAD, maxSinkRate: 2.5, stopSpeed: 1.5, maxThrottle: 0.3, holdSeconds: 0.7 },
      },
      // Alone: the same approach.
      {
        id: 'glidepath', promptKey: 'realHeliApproach.glidepath',
        controlHint: { control: 'collective', direction: -1 },
        hintAfter: 20,
        checkpoint: APPROACH_START, teleportOnEnter: true, fade: true,
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 35, labelKey: 'rings',
          gates: APPROACH_GATES,
        },
      },
      {
        id: 'flare-hover', promptKey: 'realHeliApproach.flareHover',
        controlHint: { control: 'pitch', direction: 1 },
        scoreWeight: 30, scoreLabelKey: 'hover', hintAfter: 18,
        checkpoint: { anchor: 'apron', offset: [0, 12, -60], speed: 12 },
        // Continues the approach glidepath smoothly into the apron hover cylinder.
        guidePath: [[0, 6.5, -25], [0, 3.5, 0]],
        goal: { kind: 'hover', center: [0, 0, 0], radius: 14, minAgl: 2, maxAgl: 7.5, maxSpeed: 3, holdSeconds: 2 },
      },
      {
        id: 'touchdown', promptKey: 'realHeliApproach.touchdown',
        controlHint: { control: 'collective', direction: -1 },
        scoreWeight: 35, scoreLabelKey: 'stopBox', hintAfter: 16,
        checkpoint: { anchor: 'apron', offset: [0, 3.5, 0] },
        goal: { kind: 'landing', zone: APRON_PAD, maxSinkRate: 2.5, stopSpeed: 1.5, maxThrottle: 0.3, holdSeconds: 0.7 },
      },
    ],
  },
];
