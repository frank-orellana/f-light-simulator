import { reactive, shallowRef, toRaw } from 'vue';
import type { AssistLevel } from '@f-light/core/assist';
import type { Controls } from '@f-light/core/input';
import type { GeoPoint } from '@f-light/core/map';
import type { AircraftState } from '@f-light/core/flightModel';
import type { Quat } from '@f-light/core/math';
import type { RadioOnPage } from '../render/radioScreen';

export type RotorWarning = 'lowRpm' | 'lowRpmHold' | 'lowG' | 'vortexRing' | 'highRpm';

// Values that change every frame. Read them only in small display components or inside <Live>
// (Live.vue): a template that reads them re-renders every frame, which makes open <select> menus
// flicker and loads the computer. Beside them use Dropdown.vue, not <select>.
export const raw = shallowRef<number[]>([]);
export const controls = reactive<Controls>({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });
/** The radio while it is on the page; the renderer draws it, its screen in the box. */
export const radioScreen = shallowRef<RadioOnPage | null>(null);
export const status = reactive({
  height: 0, speed: 0, crashed: false, inWater: false,
  turtle: undefined as AircraftState['turtle'], // a quad lying upside down: flipping back over, or waiting for the player to
  trim: 0, // an airplane's elevator trim, -1..1 (nose up positive)
  flap: 0, flapMax: 0, // an airplane's flaps now and fully down, rad; flapMax 0: it has none
  stall: false, // the stall warning (core stallWarning)
  rotorRpm: 0, // a helicopter's rotor speed, a share of 100 %; 0: no rotor
  // Motor or engine and battery (AircraftState.power); power false for models without them,
  // volts 0 for an engine (no battery). charge: 0..1.
  power: false, rpm: 0, volts: 0, amps: 0, charge: 0,
  fuel: -1, // a piston engine's fuel left, 0..1; -1 where fuel is not counted
  flyTime: 0, // seconds flown with the throttle up, as Betaflight's fly timer; from 0 each flight
  /** A helicopter's most urgent warning, if any. */
  rotorWarning: undefined as RotorWarning | undefined,
  assist: undefined as AssistLevel | undefined, // the level flown, switch included; none: no levels
  assistBySwitch: false, // picked by the flight mode switch, not the menu
  distance: 0, // from the start, horizontally
  startHeading: 0, // the way to the start, rad from +z towards +x (SessionStatus)
  reach: 0, // how far out in the flying area, 0 at its middle or its start to 1 at its edge
  outside: false, // beyond the field's perimeter
  orientation: [0, 0, 0, 1] as Quat,
  fps: 0, // frames drawn per second, smoothed
  // Dev only (dev/speedCheck.ts): ground covered per real second, m/s, and simulated seconds per real one.
  devSpeed: 0, devSimRate: 0,
  // Dev only: where the aircraft is, m on the map's axes (x east, z north on a real place, which has an origin).
  devAt: undefined as { x: number; y: number; z: number; origin?: GeoPoint } | undefined,
  // Those builds in the Android app: the battery's temperature, °C, and how near it is to slowing down for heat, 1: it does.
  heat: {} as { battery?: number; near?: number },
  // Dev only: what a frame costs (render/scene.ts, FrameCost), the script's times smoothed.
  devCost: { cpu: 0, sim: 0, scenery: 0, gpu: 0, draws: 0, triangles: 0 },
  resetIn: 0, // whole seconds until the automatic reset after a crash
  returnIn: 0, // whole seconds left to fly back inside the perimeter; 0 when inside
  // The start as the camera sees it: -1..1 across the screen (x right, y up) when ahead;
  // level, rad from where it faces (positive right), and metres away.
  homeX: 0, homeY: 0, homeAhead: true, homeBearing: 0, homeDistance: 0,
});
const statusNow = toRaw(status);
/** Sets these of status where they differ: written each frame, most are as they were, and telling Vue the same value again costs it some 1 µs each. */
export function updateStatus(now: Partial<typeof status>) {
  for (const key in now) {
    const k = key as keyof typeof status;
    if (!Object.is(statusNow[k], now[k])) (status as Record<string, unknown>)[k] = now[k];
  }
}
