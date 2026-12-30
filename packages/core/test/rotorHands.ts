// The hands that fly the helicopters' and drones' lessons in the tests: to the marker shown, the nose
// where the step wants it, with the sticks alone (testPilot.ts, Rotor).
import type { AircraftState } from '../src/flightModel.ts';
import { fromAxisAngle, multiply, rotate, type Vec3 } from '../src/math.ts';
import type { Hands } from './lessonFlight.ts';
import { Rotor } from './testPilot.ts';

const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));

/** How a step is flown; what is left out follows from its marker. */
export interface Aim {
  /** World m; the marker shown if left out. */
  to?: Vec3;
  /** Where the nose points, rad; along the way flown if left out ('hold': as it is). */
  nose?: number | 'hold';
  /** The most speed over the ground, m/s, and the climb wanted, m/s (else to the height of `to`). */
  most?: number; climb?: number;
  /** Through it at `most`, not stopping there. */
  through?: boolean;
}

/** The same aircraft in a world turned about its height, where the nose wanted is north (as Rotor.vel keeps it). */
function turned(s: AircraftState, by: number): AircraftState {
  const q = fromAxisAngle([0, 1, 0], -by);
  return { ...s, velocity: rotate(q, s.velocity), orientation: multiply(q, s.orientation) };
}

/** Flies `id` ('heli…', 'whoop', 'racer') as `aims` says for each moment. */
export function rotorHands(id: string, aims: (now: Parameters<Hands>[0]) => Aim | null): Hands {
  let rotor: Rotor | null = null, nose = 0, stepId = '', roll = 0, pitch = 0;
  return (now) => {
    const { snap, s, dt, level, height } = now, aim = aims(now);
    if (rotor?.level !== level) rotor = new Rotor(id, level, () => 0);
    const n = rotate(s.orientation, [0, 0, 1]);
    if (stepId !== snap.stepId) { stepId = snap.stepId; nose = Math.atan2(n[0], n[2]); }
    if (!aim) return {};
    const marker = snap.markers.find((m) => m.state === 'active' && ['gate', 'volume', 'zone', 'orb'].includes(m.kind));
    const to = aim.to ?? marker?.position ?? s.position, [dx, dy, dz] = to.map((v, i) => v - s.position[i]), d = Math.hypot(dx, dz) || 1;
    const speed = aim.through ? aim.most ?? 5 : Math.min(aim.most ?? 5, 0.35 * d);
    if (typeof aim.nose === 'number') nose = aim.nose;
    else if (aim.nose === undefined && d > 3) nose = Math.atan2(dx, dz);
    const want = rotate(fromAxisAngle([0, 1, 0], -nose), [dx / d * speed, aim.climb ?? clamp(0.6 * dy, 2), dz / d * speed]);
    if (s.onGround && height < 2 && (aim.climb ?? 0) < 0) return {};
    const out = rotor.vel(turned(s, nose), dt, want, speed);
    // A helicopter on acro: a hand takes a moment to move the stick; at once, it shakes and tips over as it lands.
    const quick = level === 'acro' && id.startsWith('heli') ? 0.4 : 1;
    roll += (out.roll - roll) * quick; pitch += (out.pitch - pitch) * quick;
    return { ...out, roll, pitch, aux: { collective: out.throttle } };
  };
}
