// Full-size helicopter training track (Piston Trainer) in cockpit view on the apron.
// Note: PISTON_TRAINER skids sit 1.0 m below CG, so 2.0–6.0 m CG AGL corresponds to 1–5 m skid height.
import type { LessonDefinition, ZoneSpec } from '../training.ts';
import { rotorController } from './controller.ts';
import { checklistSteps } from './checklist.ts';

const APRON_PAD: ZoneSpec = { center: [0, 0, 0], shape: 'circle', size: [12, 0, 12] };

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
    spawn: { anchor: 'apron' },
    steps: [
      // The checklist first, as a pilot reads it before the lift-off.
      ...checklistSteps('helicopter', 'beforeLiftOff'),
      {
        id: 'lift-hover',
        promptKey: 'realHeliHover.liftHover',
        controlHint: { control: 'collective', direction: 1 },
        scoreWeight: 30,
        scoreLabelKey: 'takeoff',
        hintAfter: 14,
        goal: {
          kind: 'hover',
          center: [0, 0, 0],
          radius: 10,
          minAgl: 2,
          maxAgl: 6,
          maxSpeed: 2.5,
          holdSeconds: 1.5,
        },
      },
      {
        id: 'hold-hover',
        promptKey: 'realHeliHover.holdHover',
        controlHint: { control: 'yaw', direction: 0 },
        scoreWeight: 40,
        scoreLabelKey: 'hover',
        hintAfter: 16,
        checkpoint: { anchor: 'apron', offset: [0, 3, 0] },
        goal: {
          kind: 'hover',
          center: [0, 0, 0],
          radius: 10,
          minAgl: 2,
          maxAgl: 6,
          maxSpeed: 2.2,
          holdSeconds: 4,
        },
      },
      {
        id: 'pedal-turn',
        promptKey: 'realHeliHover.pedalTurn',
        // Turn 90° left toward the open main runway (away from the hangars 21 m east of the apron).
        controlHint: { control: 'yaw', direction: -1 },
        scoreWeight: 30,
        scoreLabelKey: 'turns',
        hintAfter: 16,
        checkpoint: { anchor: 'apron', offset: [0, 3, 0] },
        goal: { kind: 'heading', turnDelta: -Math.PI / 2 },
      },
    ],
  },
  {
    id: 'real-heli-transition',
    track: 'realHeli',
    recommendedView: 'cockpit',
    spawn: { anchor: 'apron' },
    steps: [
      {
        id: 'hover-check',
        promptKey: 'realHeliTransition.hoverCheck',
        controlHint: { control: 'collective', direction: 1 },
        scoreWeight: 25,
        scoreLabelKey: 'hover',
        hintAfter: 14,
        goal: {
          kind: 'hover',
          center: [0, 0, 0],
          radius: 10,
          minAgl: 2,
          maxAgl: 6.5,
          maxSpeed: 3.0,
          holdSeconds: 2,
        },
      },
      {
        id: 'climb-gates',
        promptKey: 'realHeliTransition.climbGates',
        controlHint: { control: 'pitch', direction: -1 },
        hintAfter: 18,
        checkpoint: { anchor: 'apron', offset: [0, 3.5, 0] },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 45,
          labelKey: 'rings',
          // Matches Piston Trainer ~55% collective climb (no low-RPM droop) through translational lift.
          gates: [
            { at: [0, 24, 130], radius: 22 },
            { at: [0, 48, 300], radius: 26 },
          ],
        },
      },
      {
        id: 'cruise',
        promptKey: 'realHeliTransition.cruise',
        controlHint: { control: 'pitch', direction: 0 },
        scoreWeight: 30,
        scoreLabelKey: 'levelOut',
        hintAfter: 18,
        checkpoint: { anchor: 'apron', offset: [0, 50, 310], speed: 24 },
        goal: {
          kind: 'all',
          holdSeconds: 3,
          goals: [
            { kind: 'altitude', minAgl: 30, maxAgl: 85 },
            { kind: 'speed', speedKind: 'air', min: 18 },
          ],
        },
      },
    ],
  },
  {
    id: 'real-heli-approach',
    track: 'realHeli',
    recommendedView: 'cockpit',
    // Steady helicopter approach (~7–8°, 20–25% collective) down Taxiway A onto the main apron.
    spawn: { anchor: 'apron', offset: [0, 52, -380], speed: 22 },
    steps: [
      {
        id: 'glidepath',
        promptKey: 'realHeliApproach.glidepath',
        controlHint: { control: 'collective', direction: -1 },
        hintAfter: 20,
        checkpoint: { anchor: 'apron', offset: [0, 52, -380], speed: 22 },
        goal: {
          kind: 'gateSequence',
          forgiving: true,
          weight: 35,
          labelKey: 'rings',
          gates: [
            { at: [0, 38, -260], radius: 22 },
            { at: [0, 24, -150], radius: 20 },
            { at: [0, 11, -60], radius: 18 },
          ],
        },
      },
      {
        id: 'flare-hover',
        promptKey: 'realHeliApproach.flareHover',
        controlHint: { control: 'pitch', direction: 1 },
        scoreWeight: 30,
        scoreLabelKey: 'hover',
        hintAfter: 18,
        checkpoint: { anchor: 'apron', offset: [0, 12, -60], speed: 12 },
        // Continues the approach glidepath smoothly into the apron hover cylinder.
        guidePath: [[0, 6.5, -25], [0, 3.5, 0]],
        goal: {
          kind: 'hover',
          center: [0, 0, 0],
          radius: 14,
          minAgl: 2,
          maxAgl: 7.5,
          maxSpeed: 3.0,
          holdSeconds: 2,
        },
      },
      {
        id: 'touchdown',
        promptKey: 'realHeliApproach.touchdown',
        controlHint: { control: 'collective', direction: -1 },
        scoreWeight: 35,
        scoreLabelKey: 'stopBox',
        hintAfter: 16,
        checkpoint: { anchor: 'apron', offset: [0, 3.5, 0] },
        goal: {
          kind: 'landing',
          zone: APRON_PAD,
          maxSinkRate: 2.5,
          stopSpeed: 1.5,
          maxThrottle: 0.3,
          holdSeconds: 0.7,
        },
      },
    ],
  },
];
