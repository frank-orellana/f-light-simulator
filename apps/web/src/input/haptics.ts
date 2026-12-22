// Vibration on whatever controller can: a gamepad (Xbox, PlayStation, Nintendo's Pro and
// Joy-Cons), a VR remote. What it offers is asked of the controller, never of its name.
// Browsers have two ways: hapticActuators' pulse (WebXR remotes, Firefox) and
// vibrationActuator's playEffect (Chrome, Edge, Safari), which on Nintendo's controllers
// Chrome turns into their own kind of motion. A controller with neither (a radio) stays still.

/**
 * What is felt. touch: a board taken or let go in VR; show: the remote a lesson asks for;
 * step: a lesson's step done; the rest as the sounds of the same names (audio/sound.ts).
 */
export type Buzz = 'touch' | 'show' | 'step' | 'gate' | 'missed' | 'lap' | 'best' | 'finish' | 'count' | 'go' | 'crash';

/** heavy, light: a gamepad's two motors, 0..1 (a remote's one takes the stronger). ms: under about 60, a gamepad's motor barely turns. */
const BUZZES: Record<Buzz, { heavy: number; light: number; ms: number }> = {
  touch: { heavy: 0, light: 0.4, ms: 60 },
  show: { heavy: 0.2, light: 0.6, ms: 180 },
  step: { heavy: 0.2, light: 0.6, ms: 140 },
  gate: { heavy: 0.2, light: 0.7, ms: 100 },
  missed: { heavy: 0.6, light: 0, ms: 300 },
  lap: { heavy: 0.3, light: 0.8, ms: 180 },
  best: { heavy: 0.4, light: 0.9, ms: 260 },
  finish: { heavy: 0.5, light: 0.9, ms: 400 },
  count: { heavy: 0, light: 0.4, ms: 80 },
  go: { heavy: 0.4, light: 0.9, ms: 250 },
  crash: { heavy: 1, light: 0.8, ms: 450 },
};

/** The parts of a Gamepad used here; the DOM types leave out pulse and say an actuator is always there. */
export interface HapticPad {
  readonly hapticActuators?: readonly { pulse?(value: number, ms: number): Promise<unknown> }[] | null;
  readonly vibrationActuator?: {
    readonly effects?: readonly string[];
    playEffect?(type: 'dual-rumble', params: { duration: number; strongMagnitude: number; weakMagnitude: number }): Promise<unknown>;
  } | null;
}

/** Vibrates pad once, in place of what it was playing; false when it cannot. */
export function buzz(pad: HapticPad | null | undefined, kind: Buzz): boolean {
  const { heavy, light, ms } = BUZZES[kind];
  // A browser may refuse (the page not in front, the controller just gone): nothing is felt.
  const refused = () => {};
  try {
    const motor = pad?.hapticActuators?.[0];
    if (motor?.pulse) {
      motor.pulse(Math.max(heavy, light), ms)?.catch(refused);
      return true;
    }
    const actuator = pad?.vibrationActuator;
    if (!actuator?.playEffect || (actuator.effects && !actuator.effects.includes('dual-rumble'))) return false;
    actuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: heavy, weakMagnitude: light })?.catch(refused);
    return true;
  } catch {
    return false;
  }
}
