// What the graphics chip's name says about its speed, for the first guess at the graphics
// preset (web platform/device.ts) when the browser does not tell the memory (only Chromium
// does, and only over HTTPS). A hint only: the game still lowers an automatic preset when it
// runs slowly.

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
 * A headset chip that runs the High preset in the flat browser: the Quest 3's Adreno 740 and
 * newer (84 fps on High there, 2026-12-18). The Quest 2's Adreno 650 and Pico 4's are not.
 */
export function isStrongHeadsetGpu(name: string | undefined): boolean {
  const adreno = name && /Adreno[^0-9]*(\d{3})/i.exec(name);
  return !!adreno && Number(adreno[1]) >= 740;
}
