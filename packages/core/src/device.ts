// What kind of device the game runs on, from what the browser tells: plain data in, so the
// first graphics preset and layout are tested here (todo/platforms.md, "Platform detection in
// one place"). The web game's platform/device.ts reads the browser and asks these.
import { isStrongHeadsetGpu, isStrongPhoneGpu, isWeakMobileGpu } from './gpu.ts';
import type { GraphicsPreset } from './settings.ts';

/**
 * A standalone VR headset's browser (Meta Quest, Pico): pointed at with hand controllers,
 * no keyboard, a phone's GPU. Nothing but the user agent tells it from a computer.
 */
export const isHeadsetUserAgent = (ua: string) => /OculusBrowser|PicoBrowser/.test(ua);

/**
 * An iPhone, iPad or iPod. iPads ask for the desktop site and say Macintosh, with a touch
 * screen. touchPoints: navigator.maxTouchPoints.
 */
export const isIosUserAgent = (ua: string, touchPoints = 0) =>
  /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && touchPoints > 1);

export interface DeviceHints {
  /** A standalone headset's browser (isHeadsetUserAgent). */
  headset: boolean;
  /** The main pointer is a finger. */
  touch: boolean;
  /** navigator.hardwareConcurrency; 0 or missing reads as 4. */
  cores?: number;
  /** Memory in GB (navigator.deviceMemory, Chromium only); undefined when not told. */
  memory?: number;
  /** The graphics chip's name, from WebGL; undefined when it cannot be read. */
  gpu?: string;
}

/**
 * A first guess at the graphics preset, before anything is measured. Device details only
 * hint at speed, so the game also lowers an automatic preset when it runs slowly, and
 * raises it where there is room (web app/useFrameTelemetry.ts).
 * Phones with few cores or little memory get low, those with a strong graphics chip high, other phones medium, headsets high from a
 * Quest 3's chip up (84 fps on High in its flat browser) and medium below (Quest 2), computers
 * high, but medium for computers with few cores or little memory (weak laptops, often with sharp
 * screens). A phone whose browser does not tell the memory (Firefox; Chromium over plain HTTP)
 * gets low when its graphics chip is a budget one (gpu.ts), so it does not start on medium
 * at a few frames a second.
 */
export function presetFor(device: DeviceHints): GraphicsPreset {
  if (device.headset) return isStrongHeadsetGpu(device.gpu) ? 'high' : 'medium';
  const cores = device.cores || 4;
  const memory = device.memory;
  if (!device.touch) return cores <= 4 || (memory !== undefined && memory <= 4) ? 'medium' : 'high';
  if (cores <= 4 || (memory !== undefined && memory <= 3)) return 'low';
  if (isStrongPhoneGpu(device.gpu)) return 'high';
  return memory === undefined && isWeakMobileGpu(device.gpu) ? 'low' : 'medium';
}

/** How much memory there is to keep things in that may be wanted again. */
export type MemoryRoom = 'little' | 'some' | 'plenty';
/**
 * From the memory the browser tells (GB): up to 4 little, up to 8 some. One that does not tell (Firefox, Safari): little on
 * a phone, tablet or headset, whose system closes a page that takes too much, some on a computer.
 */
export const memoryRoomFor = ({ headset, touch, memory }: DeviceHints): MemoryRoom =>
  memory === undefined ? (headset || touch ? 'little' : 'some') : memory <= 4 ? 'little' : memory <= 8 ? 'some' : 'plenty';

const TILE_SHARE: Record<MemoryRoom, number> = { little: 1 / 2, some: 3 / 4, plenty: 1 };
/**
 * How many of a streamed layer's tiles stay built, of the most it ever keeps: those past the ones wanted now are for a pilot who
 * turns back. Always half as many again as wanted, so a flight round and round at a tile's edge builds nothing anew.
 * Not for the ground's: a single lap round a field wants more than half of its 160, and they are the dearest to build again.
 */
export const tilesKept = (most: number, room: MemoryRoom, wanted: number) => Math.min(most, Math.ceil(Math.max(most * TILE_SHARE[room], wanted * 1.5)));

export type FormFactor = 'xr' | 'desktop' | 'tablet' | 'phone';

/** The layout: a touch screen's short side (CSS pixels, the same either way up) tells a tablet from a phone. */
export function formFactorFor(device: Pick<DeviceHints, 'headset' | 'touch'> & { shortSide: number }): FormFactor {
  if (device.headset) return 'xr';
  if (!device.touch) return 'desktop';
  return device.shortSide >= 600 ? 'tablet' : 'phone';
}
