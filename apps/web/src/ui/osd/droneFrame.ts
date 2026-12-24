// What a drone's OSD shows this frame (droneOsd.ts draws it), from the live status. The flat
// OSD (OsdDrone.vue) and the VR goggles' board (render/xrPanels.ts) both build theirs here.
import { BETAFLIGHT_MODES, droneHorizon, osdClock } from '@f-light/core/instruments';
import { t } from '../../i18n';
import { status } from '../live';
import type { DroneOsdFrame } from './droneOsd';

/**
 * A source of frames. Each keeps its own count of the mAh drawn, from the current while the
 * flight timer runs, back to 0 when the timer restarts. name: the craft name at the top.
 */
export function createDroneFrames() {
  let drawn = 0, lastTime = 0;
  return (name?: string): DroneOsdFrame => {
    const { pitch, roll } = droneHorizon(status.orientation);
    const battery = status.volts > 0;
    if (status.flyTime < lastTime) drawn = 0;
    drawn += status.amps * Math.max(0, status.flyTime - lastTime) / 3.6; // A·s to mAh
    lastTime = status.flyTime;
    return {
      pitch, roll,
      volts: battery ? status.volts : undefined,
      amps: battery ? status.amps : undefined,
      drawn: battery ? drawn : undefined,
      mode: status.assist && BETAFLIGHT_MODES[status.assist],
      name,
      time: osdClock(status.flyTime),
      warning: status.turtle === 'flipping' ? t.osd.drone.crashFlip : battery && status.charge < 0.2 ? t.osd.drone.lowBattery : undefined,
      blink: Math.floor(performance.now() / 400) % 2 === 0,
    };
  };
}
