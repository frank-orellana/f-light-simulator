// RC helicopter training track (450 Electric Sport) in ground view at rcPad.
import type { LessonDefinition, SpawnPose, ZoneSpec } from '../training.ts';
import { rotorController } from './controller.ts';
import { HAND_OVER } from './practice.ts';

/** Heading offset at rcPad [0, 0, -10] facing away from the RC pilot [-12, 1.7, -30] (tail-in). */
const TAIL_IN = Math.atan2(12, 20);
const RC_HELI_PAD: ZoneSpec = { center: [0, 0, 0], shape: 'circle', size: [5, 0, 5] };
/** Alone it starts on the ground: in the air it would fall before the player has raised the collective. */
const ON_PAD: SpawnPose = { anchor: 'rcPad', headingOffset: TAIL_IN };
/** Over the pad, tail to the pilot. */
const OVER_PAD: SpawnPose = { anchor: 'rcPad', offset: [0, 2.2, 0], headingOffset: TAIL_IN };
/** 5 m to the pilot's right of the pad, and to the left. */
const RIGHT_OF_PAD = [4.3, 0, -2.6] as const, LEFT_OF_PAD = [-4.3, 0, 2.6] as const;
const FORWARD_START: SpawnPose = { anchor: 'rcPad', offset: [0, 4, 0] };
const LANDING_START: SpawnPose = { anchor: 'rcPad', offset: [-6, 3.5, -10], headingOffset: TAIL_IN };

export const RC_HELI_LESSONS: readonly LessonDefinition[] = [
  rotorController({
    id: 'rc-heli-controller', track: 'rcHeli', lift: 'collective',
    spawn: { anchor: 'rcPad', headingOffset: TAIL_IN },
    hover: { anchor: 'rcStrip', offset: [0, 5, 20] }, size: 1,
    // Nearer than the pad's own pilot: a small helicopter, for the first time.
    pilot: { view: 'ground', banner: 'rcStart', promptKey: 'rcPlaneController.rcStart', at: [-1.6, 1.7, -2.4] },
  }),
  {
    id: 'rc-heli-hover',
    track: 'rcHeli',
    recommendedView: 'ground',
    spawn: { anchor: 'rcPad', headingOffset: TAIL_IN },
    steps: [
      // Practice, one flight: the collective alone, then the cyclic with the height held, then down.
      {
        id: 'lift', promptKey: 'rcHeliHover.lift',
        autopilot: ['wings'], lockControls: ['roll', 'pitch', 'yaw'],
        controlHint: { control: 'collective', direction: 1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'tiltYours', seconds: HAND_OVER },
        goal: { kind: 'hover', center: [0, 0, 0], radius: 5, minAgl: 1.5, maxAgl: 4, maxSpeed: 2, maxVerticalSpeed: 0.6, holdSeconds: 1 },
      },
      {
        id: 'tilt-right', promptKey: 'rcHeliHover.tiltRight',
        autopilot: ['hover'], lockControls: ['collective', 'yaw'],
        controlHint: { control: 'roll', direction: 1 },
        scoreWeight: 0, hintAfter: 14,
        checkpoint: OVER_PAD,
        goal: { kind: 'hover', center: [...RIGHT_OF_PAD], radius: 3, minAgl: 0.5, maxAgl: 6, maxSpeed: 1.2, holdSeconds: 1 },
      },
      {
        id: 'tilt-left', promptKey: 'rcHeliHover.tiltLeft',
        autopilot: ['hover'], lockControls: ['collective', 'yaw'],
        controlHint: { control: 'roll', direction: -1 },
        scoreWeight: 0, hintAfter: 14,
        checkpoint: OVER_PAD,
        goal: { kind: 'hover', center: [...LEFT_OF_PAD], radius: 3, minAgl: 0.5, maxAgl: 6, maxSpeed: 1.2, holdSeconds: 1 },
      },
      {
        id: 'back-to-pad', promptKey: 'rcHeliHover.backToPad',
        autopilot: ['hover'], lockControls: ['collective', 'yaw'],
        controlHint: { control: 'roll', direction: 1 },
        alsoHints: [{ control: 'pitch', direction: 0 }],
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'heightYours', seconds: HAND_OVER },
        checkpoint: OVER_PAD,
        goal: { kind: 'hover', center: [0, 0, 0], radius: 2.5, minAgl: 0.5, maxAgl: 6, maxSpeed: 1, holdSeconds: 2 },
      },
      {
        id: 'lower', promptKey: 'rcHeliHover.lower',
        autopilot: ['easy'], lockControls: ['yaw'],
        controlHint: { control: 'collective', direction: -1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: OVER_PAD,
        goal: { kind: 'landing', zone: RC_HELI_PAD, maxSinkRate: 2.5, stopSpeed: 1, maxThrottle: 0.3, holdSeconds: 0.6 },
      },
      // Alone: up, hold it, and down.
      {
        id: 'lift-hover', promptKey: 'rcHeliHover.liftHover',
        controlHint: { control: 'collective', direction: 1 },
        scoreWeight: 30, scoreLabelKey: 'takeoff', hintAfter: 14,
        checkpoint: ON_PAD, teleportOnEnter: true, fade: true,
        goal: { kind: 'hover', center: [0, 0, 0], radius: 5, minAgl: 1, maxAgl: 4, maxSpeed: 2.2, holdSeconds: 1.5 },
      },
      {
        id: 'steady-hover', promptKey: 'rcHeliHover.steadyHover',
        controlHint: { control: 'pitch', direction: 0 },
        scoreWeight: 40, scoreLabelKey: 'hover', hintAfter: 16,
        checkpoint: ON_PAD,
        goal: {
          kind: 'hover', center: [0, 0, 0], radius: 5, minAgl: 1, maxAgl: 4.5, maxSpeed: 1.8,
          yawRelativeToPilot: 0, yawTolerance: 0.7, holdSeconds: 4,
        },
      },
      {
        id: 'set-down', promptKey: 'rcHeliHover.setDown',
        controlHint: { control: 'collective', direction: -1 },
        scoreWeight: 30, scoreLabelKey: 'stopBox', hintAfter: 14,
        checkpoint: OVER_PAD,
        goal: { kind: 'landing', zone: RC_HELI_PAD, maxSinkRate: 2.5, stopSpeed: 1, maxThrottle: 0.3, holdSeconds: 0.6 },
      },
    ],
  },
  {
    id: 'rc-heli-orientation',
    track: 'rcHeli',
    recommendedView: 'ground',
    spawn: OVER_PAD,
    steps: [
      // Practice, one flight: the pedals alone to each side, then the cyclic as seen from the side and from the front.
      {
        id: 'pedal-left', promptKey: 'rcHeliOrientation.pedalLeft',
        autopilot: ['hover'], lockControls: ['collective', 'roll', 'pitch'],
        controlHint: { control: 'yaw', direction: -1 },
        scoreWeight: 0, hintAfter: 14,
        checkpoint: OVER_PAD,
        goal: {
          kind: 'hover', center: [0, 0, 0], radius: 6, minAgl: 0.5, maxAgl: 6, maxSpeed: 2.2,
          yawRelativeToPilot: -Math.PI / 2, yawTolerance: 0.5, holdSeconds: 1,
        },
      },
      {
        id: 'pedal-right', promptKey: 'rcHeliOrientation.pedalRight',
        autopilot: ['hover'], lockControls: ['collective', 'roll', 'pitch'],
        controlHint: { control: 'yaw', direction: 1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'tiltYours', seconds: HAND_OVER },
        checkpoint: OVER_PAD,
        goal: {
          kind: 'hover', center: [0, 0, 0], radius: 6, minAgl: 0.5, maxAgl: 6, maxSpeed: 2.2,
          yawRelativeToPilot: Math.PI / 2, yawTolerance: 0.5, holdSeconds: 1,
        },
      },
      {
        id: 'nose-first', promptKey: 'rcHeliOrientation.noseFirst',
        autopilot: ['hover'], lockControls: ['collective'],
        controlHint: { control: 'pitch', direction: -1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'sidesSwap', seconds: HAND_OVER },
        checkpoint: { ...OVER_PAD, headingOffset: TAIL_IN + Math.PI / 2 },
        goal: {
          kind: 'hover', center: [...RIGHT_OF_PAD], radius: 3, minAgl: 0.5, maxAgl: 6, maxSpeed: 1.2,
          yawRelativeToPilot: Math.PI / 2, yawTolerance: 0.65, holdSeconds: 1,
        },
      },
      {
        id: 'face-you', promptKey: 'rcHeliOrientation.faceYou',
        autopilot: ['hover'], lockControls: ['collective'],
        controlHint: { control: 'yaw', direction: 1 },
        alsoHints: [{ control: 'roll', direction: 1 }],
        scoreWeight: 0, hintAfter: 16,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'rcPad', offset: [4.3, 2.2, -2.6], headingOffset: TAIL_IN + Math.PI / 2 },
        goal: {
          kind: 'hover', center: [0, 0, 0], radius: 3, minAgl: 0.5, maxAgl: 6, maxSpeed: 1.2,
          yawRelativeToPilot: Math.PI, yawTolerance: 0.65, holdSeconds: 2,
        },
      },
      // Alone: a hover at each angle.
      {
        id: 'tail-in', promptKey: 'rcHeliOrientation.tailIn',
        controlHint: { control: 'collective', direction: 1 },
        scoreWeight: 20, scoreLabelKey: 'hover', hintAfter: 14,
        checkpoint: ON_PAD, teleportOnEnter: true, fade: true,
        goal: {
          kind: 'hover', center: [0, 0, 0], radius: 6, minAgl: 1, maxAgl: 5, maxSpeed: 2.2,
          yawRelativeToPilot: 0, yawTolerance: 0.65, holdSeconds: 2.5,
        },
      },
      {
        id: 'side-left', promptKey: 'rcHeliOrientation.sideLeft',
        controlHint: { control: 'yaw', direction: -1 },
        scoreWeight: 25, scoreLabelKey: 'hover', hintAfter: 16,
        checkpoint: ON_PAD,
        goal: {
          kind: 'hover', center: [0, 0, 0], radius: 6.5, minAgl: 1, maxAgl: 5.5, maxSpeed: 2.2,
          yawRelativeToPilot: -Math.PI / 2, yawTolerance: 0.65, holdSeconds: 3,
        },
      },
      {
        id: 'side-right', promptKey: 'rcHeliOrientation.sideRight',
        controlHint: { control: 'yaw', direction: 1 },
        scoreWeight: 25, scoreLabelKey: 'hover', hintAfter: 16,
        checkpoint: { ...ON_PAD, headingOffset: TAIL_IN - Math.PI / 2 },
        goal: {
          kind: 'hover', center: [0, 0, 0], radius: 6.5, minAgl: 1, maxAgl: 5.5, maxSpeed: 2.2,
          yawRelativeToPilot: Math.PI / 2, yawTolerance: 0.65, holdSeconds: 3,
        },
      },
      {
        id: 'nose-in', promptKey: 'rcHeliOrientation.noseIn',
        controlHint: { control: 'yaw', direction: 1 },
        scoreWeight: 30, scoreLabelKey: 'hover', hintAfter: 18,
        checkpoint: { ...ON_PAD, headingOffset: TAIL_IN + Math.PI / 2 },
        goal: {
          kind: 'hover', center: [0, 0, 0], radius: 7, minAgl: 1, maxAgl: 5.5, maxSpeed: 2.4,
          yawRelativeToPilot: Math.PI, yawTolerance: 0.7, holdSeconds: 3,
        },
      },
    ],
  },
  {
    id: 'rc-heli-forward',
    track: 'rcHeli',
    recommendedView: 'ground',
    spawn: FORWARD_START,
    steps: [
      // Practice, one flight: the nose alone, then a turn each way with the height held, then stop with it all but level.
      {
        id: 'nose-down', promptKey: 'rcHeliForward.noseDown',
        autopilot: ['hover'], lockControls: ['collective', 'roll', 'yaw'],
        controlHint: { control: 'pitch', direction: -1 },
        hintAfter: 14,
        after: { textKey: 'turnsYours', seconds: HAND_OVER },
        checkpoint: FORWARD_START,
        goal: { kind: 'gateSequence', forgiving: true, weight: 0, gates: [{ at: [0, 4, 14], radius: 5 }] },
      },
      {
        id: 'turn-right', promptKey: 'rcHeliForward.turnRight',
        autopilot: ['hover'], lockControls: ['collective'],
        controlHint: { control: 'roll', direction: 1 },
        alsoHints: [{ control: 'yaw', direction: 1 }],
        hintAfter: 18,
        checkpoint: { anchor: 'rcPad', offset: [0, 4, 16], speed: 4 },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 0,
          gates: [
            { at: [5, 4, 42], headingOffset: Math.PI / 4, radius: 6 },
            { at: [22, 4, 52], headingOffset: Math.PI / 2, radius: 6 },
          ],
        },
      },
      {
        id: 'turn-left', promptKey: 'rcHeliForward.turnLeft',
        autopilot: ['hover'], lockControls: ['collective'],
        controlHint: { control: 'roll', direction: -1 },
        alsoHints: [{ control: 'yaw', direction: -1 }],
        hintAfter: 18,
        after: { textKey: 'heightYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'rcPad', offset: [24, 4, 52], headingOffset: Math.PI / 2, speed: 4 },
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 0,
          gates: [
            { at: [40, 4, 66], headingOffset: 0, radius: 6 },
            { at: [24, 4, 82], headingOffset: -Math.PI / 2, radius: 6 },
          ],
        },
      },
      {
        id: 'stop', promptKey: 'rcHeliForward.stop',
        autopilot: ['easy'],
        controlHint: { control: 'pitch', direction: 1 },
        scoreWeight: 0, hintAfter: 16,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'rcPad', offset: [22, 4, 82], headingOffset: -Math.PI / 2, speed: 4 },
        goal: { kind: 'hover', center: [-8, 0, 82], radius: 7, minAgl: 1.5, maxAgl: 9, maxSpeed: 1.8, holdSeconds: 1.5 },
      },
      // Alone: away, round the oval and back.
      {
        id: 'depart', promptKey: 'rcHeliForward.depart',
        controlHint: { control: 'collective', direction: 1 }, alsoHints: [{ control: 'pitch', direction: -1 }],
        hintAfter: 14,
        checkpoint: { anchor: 'rcPad' }, teleportOnEnter: true, fade: true,
        goal: {
          kind: 'gateSequence', forgiving: true, weight: 25, labelKey: 'rings',
          gates: [{ at: [0, 4, 24], radius: 7 }],
        },
      },
      {
        id: 'oval-orb', promptKey: 'rcHeliForward.ovalOrb',
        controlHint: { control: 'roll', direction: 1 },
        hintAfter: 20,
        checkpoint: { anchor: 'rcPad', offset: [0, 6, 26], speed: 5 },
        goal: {
          kind: 'pursuit',
          // Starts 18 m ahead of the depart gate ([0, 4, 24]) so the orb is immediately visible in front.
          waypoints: [
            [0, 6, 42],
            [22, 7, 68],
            [4, 7, 94],
            [-16, 7, 68],
            [-10, 6, 36],
          ],
          baseSpeed: 6, minSpeed: 4, maxSpeed: 9, captureRadius: 12, targetSeconds: 5, weight: 45, labelKey: 'pursuit',
        },
      },
      {
        id: 'return-hover', promptKey: 'rcHeliForward.returnHover',
        controlHint: { control: 'pitch', direction: 1 },
        scoreWeight: 30, scoreLabelKey: 'hover', hintAfter: 16,
        checkpoint: { anchor: 'rcPad', offset: [0, 4, 18], headingOffset: Math.PI, speed: 3 },
        goal: { kind: 'hover', center: [0, 0, 0], radius: 7, minAgl: 1.5, maxAgl: 6, maxSpeed: 2.2, holdSeconds: 2.5 },
      },
    ],
  },
  {
    id: 'rc-heli-landing',
    track: 'rcHeli',
    recommendedView: 'ground',
    // Starts tail-in 11.7 m in front of the pilot, facing directly toward the pad.
    spawn: LANDING_START,
    steps: [
      // Practice, one flight: across with the height held, then down with the heading held.
      {
        id: 'move-over', promptKey: 'rcHeliLanding.moveOver',
        autopilot: ['hover'], lockControls: ['collective', 'yaw'],
        controlHint: { control: 'pitch', direction: -1 },
        scoreWeight: 0, hintAfter: 16,
        after: { textKey: 'heightYours', seconds: HAND_OVER },
        checkpoint: LANDING_START,
        guidePath: [[-3.2, 3.5, -5.2], [0, 3.5, 0]],
        goal: { kind: 'hover', center: [0, 0, 0], radius: 3, minAgl: 1.5, maxAgl: 6, maxSpeed: 1.2, holdSeconds: 1.5 },
      },
      {
        id: 'lower', promptKey: 'rcHeliLanding.lower',
        autopilot: ['easy'], lockControls: ['yaw'],
        controlHint: { control: 'collective', direction: -1 },
        scoreWeight: 0, hintAfter: 14,
        checkpoint: { anchor: 'rcPad', offset: [0, 3.5, 0], headingOffset: TAIL_IN },
        goal: { kind: 'hover', center: [0, 0, 0], radius: 5, minAgl: 0.6, maxAgl: 2.2, maxSpeed: 1.8, maxVerticalSpeed: 0.8, holdSeconds: 1 },
      },
      {
        id: 'settle', promptKey: 'rcHeliLanding.settle',
        autopilot: ['easy'], lockControls: ['yaw'],
        controlHint: { control: 'collective', direction: -1 },
        scoreWeight: 0, hintAfter: 14,
        after: { textKey: 'allYours', seconds: HAND_OVER },
        checkpoint: { anchor: 'rcPad', offset: [0, 2, 0], headingOffset: TAIL_IN },
        goal: { kind: 'landing', zone: RC_HELI_PAD, maxSinkRate: 2.2, stopSpeed: 1, maxThrottle: 0.3, holdSeconds: 0.6 },
      },
      // Alone: the same landing.
      {
        id: 'hover-taxi', promptKey: 'rcHeliLanding.hoverTaxi',
        controlHint: { control: 'collective', direction: 1 }, alsoHints: [{ control: 'pitch', direction: -1 }],
        scoreWeight: 35, scoreLabelKey: 'hover', hintAfter: 16,
        checkpoint: { ...LANDING_START, offset: [-6, 0, -10] }, teleportOnEnter: true, fade: true,
        guidePath: [[-3.2, 3.1, -5.2], [0, 2.5, 0]],
        goal: { kind: 'hover', center: [0, 0, 0], radius: 6, minAgl: 1.5, maxAgl: 5.5, maxSpeed: 2.5, holdSeconds: 1.5 },
      },
      {
        id: 'descend', promptKey: 'rcHeliLanding.descend',
        controlHint: { control: 'collective', direction: -1 },
        scoreWeight: 25, scoreLabelKey: 'hover', hintAfter: 14,
        checkpoint: { anchor: 'rcPad', offset: [0, 3.5, 0], headingOffset: TAIL_IN },
        goal: { kind: 'hover', center: [0, 0, 0], radius: 5, minAgl: 0.6, maxAgl: 2.2, maxSpeed: 1.8, maxVerticalSpeed: 1.8, holdSeconds: 1.5 },
      },
      {
        id: 'touchdown', promptKey: 'rcHeliLanding.touchdown',
        controlHint: { control: 'collective', direction: -1 },
        scoreWeight: 40, scoreLabelKey: 'stopBox', hintAfter: 14,
        checkpoint: { anchor: 'rcPad', offset: [0, 2, 0], headingOffset: TAIL_IN },
        goal: { kind: 'landing', zone: RC_HELI_PAD, maxSinkRate: 2.2, stopSpeed: 1, maxThrottle: 0.3, holdSeconds: 0.6 },
      },
    ],
  },
];
