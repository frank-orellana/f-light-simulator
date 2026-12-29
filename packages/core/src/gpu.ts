// What the graphics chip's name says about its speed, for the first guess at the graphics
// preset (web platform/device.ts) when the browser does not tell the memory (only Chromium
// does, and only over HTTPS). A hint only: the game still lowers an automatic preset when it
// runs slowly, and raises it where there is room.

/**
 * Phone and tablet chips too slow for the Medium scenery: PowerVR (budget phones), older and
 * entry Mali (400 series, T series, G31 to G72) and Adreno up to the 610s, and other small
 * chips (Vivante, VideoCore). Names as WebGL reports them, e.g. "PowerVR Rogue GE8320",
 * "Mali-G52 MC2", "Adreno (TM) 610".
 */
export function isWeakMobileGpu(name: string | undefined): boolean {
  if (!name) return false;
  if (/PowerVR|Vivante|VideoCore/i.test(name)) return true;
  if (/Mali-?(4\d\d|T\d+|G(31|51|52|57|71|72))\b/i.test(name)) return true;
  const adreno = /Adreno[^0-9]*(\d{3})/i.exec(name);
  return !!adreno && Number(adreno[1]) < 620;
}

/**
 * A phone chip that starts on High: the Adreno 660 (Boston on High at 59 fps, S21 Ultra), 730 and up and 825 and up
 * (119 fps, S25 Ultra), and Arm's of that class. Not the 710s, 720s and 810s, which are mid-range.
 */
export function isStrongPhoneGpu(name: string | undefined): boolean {
  if (!name) return false;
  if (/, or similar/i.test(name)) return false; // Firefox: the family only
  if (/Immortalis|Mali-?G(715|720|925)\b/i.test(name)) return true;
  const chip = Number(/Adreno[^0-9]*(\d{3})/i.exec(name)?.[1]);
  return (chip >= 660 && chip < 700) || (chip >= 730 && chip < 800) || chip >= 825;
}

/**
 * A headset chip that runs the High preset in the flat browser: the Quest 3's Adreno 740 and
 * newer (84 fps on High there, 2026-12-18). The Quest 2's Adreno 650 and Pico 4's are not.
 */
export function isStrongHeadsetGpu(name: string | undefined): boolean {
  const adreno = name && /Adreno[^0-9]*(\d{3})/i.exec(name);
  return !!adreno && Number(adreno[1]) >= 740;
}
