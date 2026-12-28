// Makes apps/desktop/icon.ico, the icon of the Windows installer, app and window, from the game's favicons:
// the simple one up to 32 px, where the full one's details are a blur, as the browser's tab has it.
//   node apps/tools/asset-pipeline/brand/windowsIcon.ts     again when a favicon changes
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const root = join(import.meta.dirname, '../../../..'), icons = join(root, 'apps/web/public');
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]; // what Windows asks for at 100% to 250%

const pictures = await Promise.all(SIZES.map(async (size) => {
  const simple = size <= 32;
  // Drawn at the size itself: 72 dpi is one pixel to a unit of the SVG's 32 or 512.
  const { width } = await sharp(join(icons, simple ? 'favicon-simple.svg' : 'favicon.svg')).metadata();
  return sharp(join(icons, simple ? 'favicon-simple.svg' : 'favicon.svg'), { density: 72 * size / width })
    .resize(size, size).png({ compressionLevel: 9 }).toBuffer();
}));

const head = Buffer.alloc(6 + 16 * SIZES.length);
head.writeUInt16LE(1, 2); // an icon
head.writeUInt16LE(SIZES.length, 4);
let at = head.length;
SIZES.forEach((size, i) => {
  const entry = 6 + 16 * i;
  head.writeUInt8(size % 256, entry); // 0 is 256
  head.writeUInt8(size % 256, entry + 1);
  head.writeUInt16LE(1, entry + 4);
  head.writeUInt16LE(32, entry + 6); // bits per pixel
  head.writeUInt32LE(pictures[i].length, entry + 8);
  head.writeUInt32LE(at, entry + 12);
  at += pictures[i].length;
});
const file = join(root, 'apps/desktop/icon.ico');
writeFileSync(file, Buffer.concat([head, ...pictures]));
console.log(`${file}: ${SIZES.join(', ')} px, ${at} bytes`);
