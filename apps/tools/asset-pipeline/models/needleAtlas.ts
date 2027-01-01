/**
 * Draws the conifers' leaf picture, `surfaces/coniferNeedles.png`: four branches of needles, near white (each tree
 * colours them in its material), packed by leafAtlas.ts. The same branches come out each time.
 *
 *   node models/needleAtlas.ts [OUT.png]
 *
 * Paste the `crops` it prints into the foliage part of every conifer that uses the picture, then rebuild those.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

/** A twig off the branch: how far along the branch, 0 to 1; its angle from it, degrees, left below 0; its length. */
type Twig = [along: number, angle: number, length: number];
/** The branch goes up from the bottom, bending to one side by `bend` degrees over its length. */
interface Branch { seed: number; length: number; bend: number; twigs: Twig[] }

// The gaps between the twigs are what makes them read as needles from afar: a filled shape looks like one round leaf.
const BRANCHES: Branch[] = [
  { seed: 11, length: 780, bend: 14, twigs: [[0.1, -66, 260], [0.17, 58, 330], [0.31, -56, 360], [0.42, 60, 290], [0.53, -50, 280], [0.65, 47, 250], [0.77, -42, 175]] },
  { seed: 23, length: 740, bend: -20, twigs: [[0.08, 72, 300], [0.2, -60, 310], [0.29, 50, 370], [0.45, 58, 290], [0.47, -62, 320], [0.6, 52, 240], [0.72, -44, 230], [0.81, 44, 155]] },
  { seed: 37, length: 760, bend: 6, twigs: [[0.13, 62, 260], [0.22, -64, 320], [0.36, 54, 330], [0.46, -50, 290], [0.57, 58, 290], [0.68, -52, 240], [0.8, 40, 165]] },
  { seed: 41, length: 720, bend: 26, twigs: [[0.07, -74, 300], [0.16, 66, 270], [0.3, -52, 350], [0.32, 62, 290], [0.45, 64, 300], [0.56, -58, 260], [0.68, 44, 230], [0.78, -42, 165]] },
];
const CANVAS = 1400, FOOT = 1150;
/** Between the bunches of needles along a twig, the needles in each, how long they are and how thick. */
const STEP = 18, NEEDLES = 12, REACH = 152, WIDTH = 6.2;
const NEEDLE = [214, 222, 208], WOOD = 'rgb(98,84,68)';
/** How light the needles are at the foot of a branch, and how much lighter at its tips. */
const DARK = 0.44, LIGHTER = 0.6;

/** Numbers from 0 to 1, the same each time for a seed. */
function numbers(seed: number): () => number {
  let at = seed * 7919;
  return () => (at = (at * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
}

function drawn({ seed, length, bend, twigs }: Branch): string {
  const next = numbers(seed), under: string[] = [], wood: string[] = [], over: string[] = [];
  const point = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  /** One bunch: needles that start together and spread forwards. */
  const bunch = (x: number, y: number, way: number, reach: number, light: number) => {
    for (let i = 0; i < NEEDLES; i++) {
      const side = (2 * (i + next())) / NEEDLES - 1, angle = way + side * 0.8, long = reach * (1 - 0.35 * Math.abs(side)) * (0.7 + 0.45 * next()), curl = angle - side * 0.3;
      const shade = light * (0.7 + 0.54 * next()), mx = x + (Math.sin(angle) * long) / 2, my = y - (Math.cos(angle) * long) / 2;
      const colour = NEEDLE.map((v) => Math.round(Math.min(255, v * shade)));
      const to = point(mx + (Math.sin(curl) * long) / 2, my - (Math.cos(curl) * long) / 2);
      (i % 3 ? over : under).push(`<path d="M${point(x, y)}Q${point(mx, my)} ${to}" stroke="rgb(${colour.join()})" stroke-width="${WIDTH}"/>`);
    }
  };
  /** Along a twig: its wood, bunches from `bare` on and one at the tip. Gives where it is at a share of its length. */
  const twig = (x: number, y: number, way: number, long: number, turn: number, thick: number, bare: number, from: number) => {
    const steps = Math.max(3, Math.round(long / STEP)), places: [number, number, number][] = [[x, y, way]];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, angle = way + turn * t, [px, py] = places[i - 1], nx = px + (Math.sin(angle) * long) / steps, ny = py - (Math.cos(angle) * long) / steps;
      wood.push(`<path d="M${point(px, py)}L${point(nx, ny)}" stroke="${WOOD}" stroke-width="${(thick * (1 - 0.7 * t)).toFixed(1)}"/>`);
      if (t >= bare) bunch(nx, ny, angle, REACH * (0.8 + 0.25 * Math.sin(Math.PI * t)), DARK + LIGHTER * (from + (1 - from) * t));
      places.push([nx, ny, angle]);
    }
    return (share: number) => places[Math.round(share * steps)];
  };
  const at = twig(CANVAS / 2, FOOT, (-bend * Math.PI) / 360, length, (bend * Math.PI) / 180, 14, 0.03, 0);
  for (const [along, angle, long] of twigs) {
    const [x, y, way] = at(along), side = Math.sign(angle), out = way + (angle * Math.PI) / 180, from = 0.5 * along;
    const place = twig(x, y, out, long, -side * 0.35, 8.5, 0.12, from);
    // They fork, the longer ones to both sides.
    for (const [share, turn, part] of long > 280 ? [[0.38, side, 0.42], [0.55, -side, 0.36]] : [[0.4, side, 0.42]]) {
      const [fx, fy, fway] = place(share);
      twig(fx, fy, fway + turn * (0.62 + 0.2 * next()), long * part, -turn * 0.2, 5.2, 0.3, from + 0.25);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS}" height="${CANVAS}"><g fill="none" stroke-linecap="round">${[...under, ...wood, ...over].join('')}</g></svg>`;
}

const out = process.argv[2] ?? join(import.meta.dirname, 'surfaces/coniferNeedles.png'), folder = mkdtempSync(join(tmpdir(), 'needles-'));
try {
  const files = BRANCHES.map((_, i) => join(folder, `branch${i + 1}.png`));
  for (const [i, branch] of BRANCHES.entries()) await sharp(Buffer.from(drawn(branch)), { unlimited: true }).png().toFile(files[i]);
  execFileSync(process.execPath, [join(import.meta.dirname, 'leafAtlas.ts'), out, ...files], { stdio: 'inherit' });
} finally {
  rmSync(folder, { recursive: true });
}
