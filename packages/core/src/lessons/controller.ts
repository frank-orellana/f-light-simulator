// "Your controller", the first lesson of the helicopter and drone tracks (docs/TRAINING.md,
// "Your controller"): what moves what on the player's own controller, seen from behind the
// aircraft, the view held. Lift off a little, meet each control in a low hover, set down.
// The RC and full-size airplanes have their own (rcPlane.ts, realPlane.ts): their surfaces
// are met on the ground.
import { MEET_THROW, type ControlHintName, type LessonDefinition, type LessonStep, type SpawnPose } from '../training.ts';
import type { TutorialTrackId } from '../tutorials.ts';

/** One control met: moved either way and held a moment. */
function meet(id: string, control: 'yaw' | 'pitch' | 'roll'): LessonStep {
  return {
    id: `meet-${id}`,
    promptKey: `rotorController.meet${id[0].toUpperCase()}${id.slice(1)}`,
    view: 'chase',
    controlHint: { control, direction: 0 },
    scoreWeight: 15,
    scoreLabelKey: 'controls',
    hintAfter: 10,
    goal: { kind: 'control', control, absMin: MEET_THROW, holdSeconds: 0.35 },
  };
}

/** lift: what raises it (a helicopter's collective, a drone's throttle). */
export function rotorController(id: string, track: TutorialTrackId, spawn: SpawnPose, lift: ControlHintName): LessonDefinition {
  return {
    id,
    track,
    recommendedView: 'ground',
    lockView: true,
    spawn,
    steps: [
      {
        id: 'lift',
        promptKey: 'rotorController.lift',
        view: 'chase',
        controlHint: { control: lift, direction: 1 },
        scoreWeight: 25,
        scoreLabelKey: 'takeoff',
        hintAfter: 12,
        goal: { kind: 'takeoff', minAgl: 1, holdSeconds: 0.5 },
      },
      meet('yaw', 'yaw'),
      meet('pitch', 'pitch'),
      meet('roll', 'roll'),
      {
        id: 'set-down',
        promptKey: 'rotorController.setDown',
        view: 'chase',
        controlHint: { control: lift, direction: -1 },
        scoreWeight: 30,
        scoreLabelKey: 'stopBox',
        hintAfter: 12,
        goal: { kind: 'altitude', maxAgl: 0.3, holdSeconds: 1 },
      },
    ],
  };
}
