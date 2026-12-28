// What the OSD in an RC aircraft's video shows this frame (droneOsd.ts draws it), from the live status. The flat OSD
// (OsdDrone.vue), the radio's screen (OsdRadioScreen.vue) and the VR goggles' board (render/xrPanels.ts) build theirs here.
// A drone's is Betaflight's. An airplane's is iNav's, with what a GPS adds: height, speed, and the way and distance home. A
// helicopter's is Rotorflight's, made from Betaflight's, with the rotor's speed (docs/DECISIONS.md, Screen).
import { findAircraft } from '@f-light/core/aircraft';
import { BETAFLIGHT_MODES, droneHorizon, inUnits, osdClock } from '@f-light/core/instruments';
import { rotate } from '@f-light/core/math';
import type { Units } from '@f-light/core/settings';
import { t } from '../../i18n';
import { status } from '../live';
import type { DroneOsdFrame } from './droneOsd';

const round = ({ value, unit }: { value: number; unit: string }) => `${Math.round(value)}${unit}`; // toFixed would say -0

/**
 * A source of frames. Each keeps its own count of the mAh drawn, from the current while the
 * flight timer runs, back to 0 when the timer restarts. aircraft: its id; named: with the craft name at the top.
 */

export function createDroneFrames() {
  let drawn = 0, lastTime = 0;
  return (aircraft: string, units: Units, named = true): DroneOsdFrame => {
    const { pitch, roll } = droneHorizon(status.orientation);
    const battery = status.volts > 0;
    if (status.flyTime < lastTime) drawn = 0;
    drawn += status.amps * Math.max(0, status.flyTime - lastTime) / 3.6; // A·s to mAh
    lastTime = status.flyTime;
    const { category, flight } = findAircraft(aircraft) ?? {}, u = inUnits(units), ahead = rotate(status.orientation, [0, 0, 1]);
    return {
      pitch, roll,
      volts: battery ? status.volts : undefined,
      amps: battery ? status.amps : undefined,
      drawn: battery ? drawn : undefined,
      mode: status.assist && BETAFLIGHT_MODES[status.assist],
      name: named ? t.aircraft[aircraft as keyof typeof t.aircraft]?.name : undefined,
      ...(category !== 'drone' && { height: round(u.height(status.height)) }),
      ...(category === 'airplane' && {
        speed: round(u.speed(status.speed)), home: { distance: round(u.height(status.distance)), turn: status.startHeading - Math.atan2(ahead[0], ahead[2]) },
      }),
      ...(flight?.model === 'heli' && { speed: `${Math.round(status.rotorRpm * flight.spec.rotor.rpm / 10) * 10}RPM` }),
      time: osdClock(status.flyTime),
      warning: status.turtle === 'flipping' ? t.osd.drone.crashFlip : battery && status.charge < 0.2 ? t.osd.drone.lowBattery : undefined,
      blink: Math.floor(performance.now() / 400) % 2 === 0,
    };
  };
}
