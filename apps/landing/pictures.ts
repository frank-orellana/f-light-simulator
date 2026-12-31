// Makes the landing page's smaller pictures from a screenshot (the first screen's: hero.ts): node apps/landing/pictures.ts NAME FILE
// NAME is one of those below; its files in pictures/ are replaced. README.md says how to take each screenshot.
import { mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

interface Picture {
  /** The part shown: x, y, width and height, on a screenshot `of` pixels wide. */
  part: [number, number, number, number];
  of: number;
  widths: number[];
  /** Webp's: small pictures hide more. */
  quality: number;
}

const PICTURES: Record<string, Record<string, Picture>> = {
  lesson: { lesson: { of: 1280, part: [312, 72, 688, 560], widths: [480, 880], quality: 56 } },
  cockpit: { cockpit: { of: 1280, part: [274, 233, 731, 487], widths: [400, 640], quality: 58 } },
  race: { race: { of: 1280, part: [256, 215, 768, 512], widths: [400, 640], quality: 58 } },
};

const [name = '', file = ''] = process.argv.slice(2);
if (!PICTURES[name] || !file) throw new Error(`Give a name (${Object.keys(PICTURES).join(', ')}) and a screenshot's file`);

// The asset pipeline's: this folder has no packages of its own.
const sharp = createRequire(join(import.meta.dirname, '../tools/asset-pipeline/package.json'))('sharp');
mkdirSync(join(import.meta.dirname, 'pictures'), { recursive: true });
const { width: wide } = await sharp(file).metadata();
for (const [made, { of, part, widths, quality }] of Object.entries(PICTURES[name])) {
  const [left, top, width, height] = part.map((n) => Math.round(n * wide / of));
  for (const w of widths) {
    const out = join(import.meta.dirname, 'pictures', `${made}-${w}.webp`);
    await sharp(file).extract({ left, top, width, height }).resize(w).webp({ quality, effort: 6 }).toFile(out);
    console.log(`${made}-${w}.webp  ${Math.round(statSync(out).size / 1024)} KB`);
  }
}
