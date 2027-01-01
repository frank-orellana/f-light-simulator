// One picture of a place for `pnpm places scan at`: the scan, ours and the difference from above, and two sections through the middle, to scale.
import sharp from 'sharp';
import type { Ours, Surface } from './ourGround.ts';
import type { Compared } from './scanCompare.ts';
import type { Seen } from './scanSeen.ts';

interface Way { degrees: number; x: number; z: number; /** The scan's points beside it: how far along, and their height. */ points: [number, number][] }
/** A view from above and the room round each, pixels. */
const VIEW = 560, GAP = 16, TITLE = 30, SECTION = 330, LEFT = 50;
const COLOUR = { scan: '#8a8f98', roof: '#1f5fbf', deck: '#d9660b', land: '#4b7a2c', text: '#222', grid: '#e3e3e3' };

export async function scanPicture(file: string, { title, seen, ours, compared: { ground, stands, faults }, ways, radius }: { title: string; seen: Seen; ours: Ours; compared: Compared; ways: Way[]; radius: number }) {
  const { width: W, height: H, cell } = seen, n = W * H, wide = 3 * VIEW + 4 * GAP;
  const top = ours.roof.map((y, o) => (y === y && !(ours.deck[o] > y) ? y : ours.deck[o])), our = top.map((y, o) => (y === y ? y : ours.land[o]));
  // Birds aside.
  const most = [...stands, ...top].reduce((m, y) => (y > m ? y : m), -Infinity) + 30, its = seen.high.map((y, o) => (y < most ? y : stands[o] === stands[o] ? stands[o] : ground[o]));
  const sorted = [...our, ...its].filter((y) => y === y).sort((a, b) => a - b), low = sorted[Math.floor(0.01 * sorted.length)], high = Math.max(low + 5, sorted[Math.floor(0.995 * sorted.length)]);
  // Lit from the north-west, brighter where higher.
  const lit = (of: Float32Array) => (o: number): number[] => {
    const i = o % W, e = of[i + 1 < W ? o + 1 : o] - of[i ? o - 1 : o], s = of[o + W < n ? o + W : o] - of[o >= W ? o - W : o], v = Math.max(0, Math.min(1, (of[o] - low) / (high - low))), light = Math.max(0.35, Math.min(1.3, 1 - 0.18 * (-e + s) / cell / 2));
    return [60 + 185 * v, 75 + 155 * v, 110 + 60 * v].map((c) => c * light);
  };
  const differs = (o: number): number[] => {
    const a = stands[o] === stands[o] ? stands[o] : top[o] === top[o] && Math.abs(its[o] - top[o]) < 3 ? its[o] : ground[o], b = our[o];
    if (stands[o] !== stands[o] && its[o] - ground[o] > 1.5 && top[o] !== top[o]) return [214, 224, 206]; // leaves, cars
    const v = (b - a) / 6, c = Math.min(1, Math.abs(v));
    return v > 0 ? [250 - 40 * c, 250 - 200 * c, 250 - 215 * c] : [250 - 225 * c, 250 - 160 * c, 250 - 40 * c];
  };
  const view = async (colour: (o: number) => number[]) => {
    const raw = Buffer.alloc(3 * n);
    for (let o = 0; o < n; o++) raw.set(colour(o).map((c) => Math.max(0, Math.min(255, Math.round(c)))), 3 * ((H - 1 - Math.floor(o / W)) * W + o % W));
    return sharp(raw, { raw: { width: W, height: H, channels: 3 } }).resize(VIEW, VIEW, { kernel: 'nearest' }).png().toBuffer();
  };
  const scale = VIEW / (W * cell), px = (x: number) => (x - seen.x0) * scale, pz = (z: number) => VIEW - (z - seen.z0) * scale, text = (x: number, y: number, s: string, more = '') => `<text x="${x}" y="${y}" ${more}>${s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</text>`;
  const svg: string[] = [], names = [`Scan from above (${low.toFixed(0)} to ${high.toFixed(0)} m)`, 'Our tiles', 'Ours less the scan: red too high, blue too low (6 m: full)'];
  names.forEach((name, v) => {
    const x0 = GAP + v * (VIEW + GAP), y0 = 2 * TITLE;
    svg.push(text(x0, y0 - 8, name));
    svg.push(...ways.map((w, i) => `<line x1="${x0 + px(-radius * w.x)}" y1="${y0 + pz(-radius * w.z)}" x2="${x0 + px(radius * w.x)}" y2="${y0 + pz(radius * w.z)}" stroke="#000" stroke-width="1" stroke-dasharray="${i ? '2 5' : '8 5'}"/>`));
    const bar = radius > 100 ? 50 : 20;
    svg.push(`<rect x="${x0 + 8}" y="${y0 + VIEW - 16}" width="${bar * scale}" height="5" fill="#fff" stroke="#000"/>`, text(x0 + 14 + bar * scale, y0 + VIEW - 9, `${bar} m`, 'fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke"'));
    if (v === 2) faults.slice(0, 9).forEach((f, i) => { if (Math.max(Math.abs(f.x), Math.abs(f.z)) < radius) svg.push(text(x0 + px(f.x), y0 + pz(f.z), `${i + 1} ${f.kind}`, 'text-anchor="middle" stroke="#fff" stroke-width="3" paint-order="stroke"')); });
  });
  ways.forEach((w, k) => {
    const y0 = 2 * TITLE + VIEW + GAP + k * (SECTION + TITLE) + TITLE, room = wide - LEFT - GAP, cuts = { deck: cut(ours.faces!.deck, w), roof: cut(ours.faces!.roof, w) };
    const ys = [...w.points.map((p) => p[1]), ...Object.values(cuts).flat().filter((c) => Math.min(Math.abs(c[0]), Math.abs(c[2])) < radius).flatMap((c) => [c[1], c[3]])];
    const from = ys.reduce((a, b) => Math.min(a, b), low) - 2, to = ys.reduce((a, b) => Math.max(a, b), from + 10) + 2, sx = room / (2 * radius), sy = Math.min(sx, (SECTION - 20) / (to - from)), X = (d: number) => LEFT + (d + radius) * sx, Y = (y: number) => y0 + SECTION - 18 - (y - from) * sy;
    svg.push(text(GAP, y0 - 8, `Section towards ${Math.round(w.degrees)}° (${k ? 'dotted' : 'dashed'})${Math.abs(sy / sx - 1) > 0.01 ? `, heights ${(sy / sx).toFixed(2)} x` : ''}: points scan, blue our buildings, orange our decks, green our ground; m from the sea`));
    const step = [2, 5, 10, 20, 50, 100].find((s) => s * sy > 24) ?? 100;
    for (let y = Math.ceil(from / step) * step; y < to; y += step) svg.push(`<line x1="${LEFT}" x2="${LEFT + room}" y1="${Y(y)}" y2="${Y(y)}" stroke="${COLOUR.grid}"/>`, text(LEFT - 6, Y(y) + 4, `${y}`, 'text-anchor="end"'));
    for (let d = -Math.floor(radius / 10) * 10; d <= radius; d += 10) svg.push(text(X(d), y0 + SECTION, `${d}`, 'text-anchor="middle"'), `<line x1="${X(d)}" x2="${X(d)}" y1="${y0 + SECTION - 18}" y2="${y0 + SECTION - 13}" stroke="#555"/>`);
    svg.push(`<path fill="${COLOUR.scan}" d="${w.points.filter(([d]) => Math.abs(d) < radius).map(([d, y]) => `M${(X(d) - 1.2).toFixed(1)} ${(Y(y) - 1.2).toFixed(1)}h2.4v2.4h-2.4z`).join('')}"/>`);
    const land = Array.from({ length: 2 * radius + 1 }, (_, i) => i - radius).map((d) => `${X(d).toFixed(1)},${Y(ours.land[Math.floor((d * w.z - seen.z0) / cell) * W + Math.floor((d * w.x - seen.x0) / cell)]).toFixed(1)}`);
    svg.push(`<polyline fill="none" stroke="${COLOUR.land}" stroke-width="2" points="${land.join(' ')}"/>`);
    for (const kind of ['roof', 'deck'] as const) svg.push(`<path fill="none" stroke="${COLOUR[kind]}" stroke-width="2" d="${cuts[kind].filter((c) => Math.abs(c[0]) < radius && Math.abs(c[2]) < radius).map((c) => `M${X(c[0]).toFixed(1)} ${Y(c[1]).toFixed(1)}L${X(c[2]).toFixed(1)} ${Y(c[3]).toFixed(1)}`).join('')}"/>`);
  });
  const tall = 2 * TITLE + VIEW + GAP + 2 * (SECTION + TITLE) + GAP, views = await Promise.all([lit(its), lit(our), differs].map(view));
  const over = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${tall}" font-family="Segoe UI, Arial, sans-serif" font-size="15" fill="${COLOUR.text}">${text(GAP, 22, title, 'font-size="18" font-weight="bold"')}${svg.join('')}</svg>`);
  await sharp({ create: { width: wide, height: tall, channels: 3, background: '#fff' } }).composite([...views.map((input, v) => ({ input, left: GAP + v * (VIEW + GAP), top: 2 * TITLE })), { input: over, left: 0, top: 0 }]).png().toFile(file);
}

/** Where a plane stood upright along a way cuts some faces: from and to, each how far along and how high. */
function cut(faces: readonly Surface[], w: Way): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const f of faces) {
    const off = f.map(([x, , z]) => x * w.z - z * w.x), ends: [number, number][] = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if ((off[i] < 0) === (off[j] < 0)) continue;
      const t = off[i] / (off[i] - off[j]), at = (k: 0 | 1 | 2) => f[i][k] + t * (f[j][k] - f[i][k]);
      ends.push([at(0) * w.x + at(2) * w.z, at(1)]);
    }
    if (ends.length === 2) out.push([...ends[0], ...ends[1]]);
  }
  return out;
}
