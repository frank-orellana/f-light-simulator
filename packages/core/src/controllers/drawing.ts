// A drawing of a controller made from its inputs (KnownInput.at), as an SVG string: no DOM,
// so the dev screen, docs and a 3D panel (WebXR) can all use it. Not a picture of the
// product: a plan that shows which inputs it has and where, for checking a layout.
import type { ControllerType } from '../profile.ts';
import { stickAxis, type KnownInput } from './db.ts';

export const DRAWING = { width: 200, height: 120 } as const;

export interface DrawingOptions {
  /** Inputs to light up (ids), e.g. the one that just moved. */
  highlight?: ReadonlySet<string>;
  /** An input picked in the dev screen: outlined. */
  selected?: string;
  /** Show labels (default true). */
  labels?: boolean;
  /**
   * Where each control sits now, by input id, so the drawing moves with the controller: a
   * two-way axis -1..1 (right, or back and down, as browsers read a stick), a slider, trigger
   * or knob 0..1 (low end to high end), a hat its x and y (each -1, 0 or 1, y down).
   */
  live?: ReadonlyMap<string, LiveValue>;
  /** Put the drawing's styles in it (default true): see DRAWING_CSS. */
  style?: boolean;
}

export type LiveValue = number | { x: number; y: number };

/** The drawing's own styles. A page that redraws it often (live) puts them on the page once and
 *  asks for drawings without them (style: false): a style element put in again on every redraw
 *  makes the browser restyle the whole page, and an open dropdown flickers. */
export const DRAWING_CSS = '.body{fill:none;stroke:currentColor;stroke-opacity:.35;stroke-width:1.2}.screen{fill:currentColor;fill-opacity:.06;stroke:none}'
  + '.in{fill:none;stroke:currentColor;stroke-width:1.2;cursor:pointer}.in .dot{fill:currentColor;stroke:none}.in.arrow{fill:currentColor;fill-opacity:.25}'
  + '.in.on,.in .dot.on{fill:#4cc3ff;stroke:#4cc3ff}.in.on .dot{fill:#fff}'
  + '.in .knob{fill:currentColor;stroke:none}.in.on .knob{fill:#fff}.in .shaft{stroke-width:2;stroke-linecap:round}'
  + '.in.sel,.in .dot.sel{stroke:#ffb020;stroke-width:2}.label{font:5.5px sans-serif;fill:currentColor;fill-opacity:.8;text-anchor:middle;pointer-events:none}'
  + '.rule{stroke:currentColor;stroke-opacity:.2;stroke-dasharray:2 2}';



const clamp1 = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
const one = (v: LiveValue | undefined) => (typeof v === 'number' ? clamp1(v) : undefined);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const n = (v: number) => Math.round(v * 10) / 10;

/** The body outline for a type: where inputs sit is the inputs' own business. */
function body(type: ControllerType): string {
  switch (type) {
    case 'radio':
      return '<rect x="20" y="22" width="160" height="88" rx="14" class="body"/>'
        + '<rect x="70" y="30" width="60" height="26" rx="3" class="screen"/>';
    case 'gamepad':
      return '<path class="body" d="M40 30 H160 Q190 30 192 70 Q194 110 168 108 Q150 106 140 88 H60 Q50 106 32 108 Q6 110 8 70 Q10 30 40 30 Z"/>';
    case 'flightstick':
      // A stick on its base at the right, a throttle lever on its own base at the left (a
      // HOTAS; a stick alone leaves the left empty, its slider still fits there).
      return '<path class="body" d="M10 112 V84 Q10 76 18 76 H74 Q82 76 82 84 V112 Z"/>'
        + '<path class="body" d="M16 76 Q12 50 26 38 Q42 28 62 32 Q78 36 78 52 Q78 66 70 76"/>'
        + '<path class="body" d="M88 112 L92 90 Q94 80 106 80 H178 Q190 80 192 92 L194 112 Z"/>'
        + '<ellipse cx="142" cy="82" rx="18" ry="4" class="body"/>'
        + '<path class="body" d="M132 81 L130 60 Q129 48 122 40 Q114 30 120 16 Q128 4 146 4 Q164 4 168 16 Q172 30 162 42 Q155 50 154 60 L152 81"/>';
    case 'yoke':
      return '<path class="body" d="M30 30 H170 V60 Q170 90 140 90 H60 Q30 90 30 60 Z"/>';
    case 'wheel':
      return '<circle cx="100" cy="62" r="52" class="body"/><circle cx="100" cy="62" r="34" class="body"/>';
  }
}

function mark(input: KnownInput, x: number, y: number, title: string, attrs: string, now?: LiveValue): string {
  const v = one(now);
  const lever = v === undefined ? 0 : Math.max(0, v);
  switch (input.kind) {
    case 'stick': return `<g ${attrs}>${title}<circle cx="${n(x)}" cy="${n(y)}" r="12"/><circle cx="${n(x)}" cy="${n(y)}" r="3" class="dot"/></g>`;
    case 'switch': {
      // A notch beside it for each position, so a 3-position switch reads apart from a 2-position one.
      const k = input.positions ?? 2;
      const notches = Array.from({ length: k }, (_, i) => `<line x1="${n(x + 4)}" y1="${n(y - 5 + (10 * i) / (k - 1))}" x2="${n(x + 6)}" y2="${n(y - 5 + (10 * i) / (k - 1))}"/>`).join('');
      return `<g ${attrs}>${title}<rect x="${n(x - 3)}" y="${n(y - 6)}" width="6" height="12" rx="1.5"/>${notches}</g>`;
    }
    case 'button': return `<circle ${attrs} cx="${n(x)}" cy="${n(y)}" r="4.5">${title}</circle>`;
    case 'hat': {
      const cross = `<path d="M${n(x - 2)} ${n(y - 7)}h4v5h5v4h-5v5h-4v-5h-5v-4h5z"/>`;
      const d = typeof now === 'object' ? now : null;
      const way = d && (d.x || d.y) ? `<circle cx="${n(x + Math.sign(d.x) * 5)}" cy="${n(y + Math.sign(d.y) * 5)}" r="2" class="knob"/>` : '';
      return `<g ${attrs}>${title}${cross}${way}</g>`;
    }
    case 'trigger': {
      const fill = v === undefined ? '' : `<rect x="${n(x - 8)}" y="${n(y - 3)}" width="${n(16 * lever)}" height="6" rx="3" class="knob"/>`;
      return `<g ${attrs}>${title}<rect x="${n(x - 8)}" y="${n(y - 3)}" width="16" height="6" rx="3"/>${fill}</g>`;
    }
    case 'slider': {
      const knob = v === undefined ? '' : `<rect x="${n(x - 4.5)}" y="${n(y + 9 - 18 * lever)}" width="9" height="4" rx="1.5" class="knob"/>`;
      return `<g ${attrs}>${title}<rect x="${n(x - 2.5)}" y="${n(y - 11)}" width="5" height="22" rx="2"/>${knob}</g>`;
    }
    case 'knob': {
      // Its pointer turns through 270°, from bottom left (low) to bottom right (high).
      const a = ((v === undefined ? 0.5 : lever) * 270 - 135) * (Math.PI / 180);
      return `<g ${attrs}>${title}<circle cx="${n(x)}" cy="${n(y)}" r="5.5"/><line x1="${n(x)}" y1="${n(y)}" x2="${n(x + 5 * Math.sin(a))}" y2="${n(y - 5 * Math.cos(a))}"/></g>`;
    }
  }
}

/** Inputs with no place yet go in a row under the drawing, so none is left out. */
function placeOf(inputs: KnownInput[]) {
  let spare = 0;
  return inputs.map((i) => {
    if (i.at) return { input: i, x: i.at.x, y: i.at.y, placed: true };
    const x = 12 + (spare % 9) * 22;
    const y = DRAWING.height + 14 + Math.floor(spare / 9) * 20;
    spare++;
    return { input: i, x, y, placed: false };
  });
}

/** The label drawn beside a mark: short, as the full name is in its tooltip. */
export function shortLabel(label: string): string {
  const suffix = /\s*(\(\d+\))\s*$/.exec(label)?.[1];
  const withoutNumber = suffix ? label.slice(0, label.lastIndexOf(suffix)).trim() : label;
  const bare = withoutNumber.replace(/\s*\([^)]*\)\s*$/, '').trim() || withoutNumber || label;
  const button = /^button\s+(\d+)$/i.exec(bare);
  const axis = /^axis\s+(\d+)$/i.exec(bare);
  const short = button ? `B${button[1]}` : axis ? `A${axis[1]}`
    : bare.replace(/^(?:button|axis|switch|hat|trigger|slider|knob)\s+/i, '').trim() || bare;
  return suffix ? `${short} ${suffix}` : short;
}

/** An input's label on the drawing: its own short name, else one made from its label. */
export const drawnLabel = (i: KnownInput) => i.short?.trim() || shortLabel(i.label);

const PRESS = /\bpress(ed)?\b|\bclick\b/i;
const DPAD = /^d-?pad\s+(up|down|left|right)$/i;
const ARROW = { up: 'M0 -4L3.5 2H-3.5Z', down: 'M0 4L3.5 -2H-3.5Z', left: 'M-4 0L2 -3.5V3.5Z', right: 'M4 0L-2 -3.5V3.5Z' } as const;
/** How far a mark reaches from its centre, to keep labels off it. */
const REACH: Record<KnownInput['kind'], [number, number]> = {
  stick: [12, 12], switch: [6, 6], button: [4.5, 4.5], hat: [7, 7], trigger: [8, 3], slider: [2.5, 11], knob: [5.5, 5.5],
};
const CHAR = 3.1; // width of one character of a 5.5px label
interface Box { x0: number; y0: number; x1: number; y1: number }
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * The SVG for a model's inputs. Both axes of a stick share one mark, and a stick's press is
 * its dot. A d-pad's four buttons are arrows with one label. Each mark has a tooltip with the
 * input's full name; its label is short and goes where it overlaps nothing, or is left out.
 */
export function controllerSvg(type: ControllerType, inputs: KnownInput[], opts: DrawingOptions = {}): string {
  const all = placeOf(inputs);
  // Sticks first, so a press can find its stick.
  const sticks: { x: number; y: number; ids: string[]; inputs: KnownInput[]; label: string; side?: string; press?: KnownInput }[] = [];
  for (const p of all) {
    if (p.input.kind !== 'stick' || !p.placed) continue;
    const s = sticks.find((q) => q.x === p.x && q.y === p.y);
    if (s) { s.ids.push(p.input.id); s.inputs.push(p.input); }
    else sticks.push({ x: p.x, y: p.y, ids: [p.input.id], inputs: [p.input], label: drawnLabel(p.input), side: p.input.stick });
  }
  const pressOf = (p: (typeof all)[number]) => {
    if (p.input.kind !== 'button' || !PRESS.test(p.input.label)) return undefined;
    if (p.placed) return sticks.find((s) => Math.hypot(s.x - p.x, s.y - p.y) <= 14);
    const side = /\bleft\b/i.test(p.input.label) ? 'left' : /\bright\b/i.test(p.input.label) ? 'right' : undefined;
    const fits = sticks.filter((s) => !side || s.side === side);
    return fits.length === 1 ? fits[0] : undefined;
  };
  const rest = all.filter((p) => {
    const s = pressOf(p);
    if (s && !s.press) { s.press = p.input; return false; }
    return !(p.input.kind === 'stick' && p.placed);
  });
  const unplaced = placeOf(rest.filter((p) => !p.placed).map((p) => p.input)).map((p) => ({ ...p, placed: false }));
  const shown = [...rest.filter((p) => p.placed), ...unplaced];
  const height = DRAWING.height + (unplaced.length ? 14 + Math.ceil(unplaced.length / 9) * 20 : 0);

  const lit = (id: string) => !!opts.highlight?.has(id);
  const marks: string[] = [];
  const labels: { text: string; x: number; y: number; reach: [number, number] }[] = [];
  const taken: Box[] = [];
  const box = (x: number, y: number, [rx, ry]: [number, number]): Box => ({ x0: x - rx, y0: y - ry, x1: x + rx, y1: y + ry });

  for (const s of sticks) {
    const on = s.ids.some(lit);
    const sel = s.ids.includes(opts.selected ?? '');
    const id = s.ids[0];
    // The knob moves with the controller: the y axis up and down, the other one across. A lone
    // two-way axis (a twist, a rocker, pedals) is a track rather than a stick's circle.
    const yIn = s.inputs.find((i) => stickAxis(i) === 'y');
    const xIn = s.inputs.find((i) => i !== yIn);
    const dx = (xIn && one(opts.live?.get(xIn.id))) || 0;
    const dy = (yIn && one(opts.live?.get(yIn.id))) || 0;
    const track = s.inputs.length === 1 ? (yIn ? 'v' : 'h') : null;
    const throwOf = track ? 9 : 8;
    const kx = s.x + dx * throwOf;
    const ky = s.y + dy * throwOf;
    const dot = s.press
      ? `<circle cx="${n(kx)}" cy="${n(ky)}" r="3.5" class="dot press${lit(s.press.id) ? ' on' : ''}${opts.selected === s.press.id ? ' sel' : ''}" data-input="${esc(s.press.id)}"><title>${esc(s.press.label)}</title></circle>`
      : `<circle cx="${n(kx)}" cy="${n(ky)}" r="3" class="dot"/>`;
    const outline = track === 'h' ? `<rect x="${n(s.x - 13)}" y="${n(s.y - 4)}" width="26" height="8" rx="4"/>`
      : track === 'v' ? `<rect x="${n(s.x - 4)}" y="${n(s.y - 13)}" width="8" height="26" rx="4"/>`
      : `<circle cx="${n(s.x)}" cy="${n(s.y)}" r="12"/>`
        + (dx || dy ? `<line x1="${n(s.x)}" y1="${n(s.y)}" x2="${n(kx)}" y2="${n(ky)}" class="shaft"/>` : '');
    marks.push(`<g class="in stick${on ? ' on' : ''}${sel ? ' sel' : ''}" data-input="${esc(id)}"><title>${esc(s.label)}</title>`
      + `${outline}${dot}</g>`);
    const reach: [number, number] = track === 'h' ? [13, 4] : track === 'v' ? [4, 13] : REACH.stick;
    taken.push(box(s.x, s.y, reach));
    labels.push({ text: s.label, x: s.x, y: s.y, reach });
  }

  const pads = shown.filter((p) => p.placed && p.input.kind === 'button' && DPAD.test(p.input.label));
  for (const p of shown) {
    const { input } = p;
    const way = pads.includes(p) ? DPAD.exec(input.label)![1].toLowerCase() as keyof typeof ARROW : undefined;
    const cls = `in ${input.kind}${lit(input.id) ? ' on' : ''}${opts.selected === input.id ? ' sel' : ''}`;
    const attrs = `class="${cls}${way ? ' arrow' : ''}" data-input="${esc(input.id)}"`;
    const title = `<title>${esc(input.label)}</title>`;
    if (way) marks.push(`<path ${attrs} transform="translate(${n(p.x)} ${n(p.y)})" d="${ARROW[way]}">${title}</path>`);
    else marks.push(mark(input, p.x, p.y, title, attrs, opts.live?.get(input.id)));
    taken.push(box(p.x, p.y, REACH[input.kind]));
    if (!way) labels.push({ text: drawnLabel(input), x: p.x, y: p.y, reach: REACH[input.kind] });
  }
  if (pads.length) {
    const x = pads.reduce((a, p) => a + p.x, 0) / pads.length;
    const y = pads.reduce((a, p) => a + p.y, 0) / pads.length;
    const half = Math.max(...pads.map((p) => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)))) + 4.5;
    labels.push({ text: 'D-pad', x, y, reach: [half, half] });
  }

  const texts: string[] = [];
  if (opts.labels !== false) {
    for (const l of labels) {
      const w = l.text.length * CHAR + 2;
      const [rx, ry] = l.reach;
      const spots = [
        { x: l.x, y: l.y + ry + 6.5, b: { x0: l.x - w / 2, y0: l.y + ry + 1, x1: l.x + w / 2, y1: l.y + ry + 7.5 } },
        { x: l.x, y: l.y - ry - 2.5, b: { x0: l.x - w / 2, y0: l.y - ry - 8, x1: l.x + w / 2, y1: l.y - ry - 1 } },
        { x: l.x + rx + 2 + w / 2, y: l.y + 2, b: { x0: l.x + rx + 1, y0: l.y - 3.5, x1: l.x + rx + 2 + w, y1: l.y + 3.5 } },
        { x: l.x - rx - 2 - w / 2, y: l.y + 2, b: { x0: l.x - rx - 2 - w, y0: l.y - 3.5, x1: l.x - rx - 1, y1: l.y + 3.5 } },
      ];
      const spot = spots.find((s) => s.b.x0 >= 0 && s.b.x1 <= DRAWING.width && s.b.y0 >= 0 && s.b.y1 <= height && !taken.some((t) => overlaps(t, s.b)));
      if (!spot) continue; // its tooltip still names it
      taken.push(spot.b);
      texts.push(`<text x="${n(spot.x)}" y="${n(spot.y)}" class="label">${esc(l.text)}</text>`);
    }
  }
  if (unplaced.length) marks.push(`<line x1="4" y1="${DRAWING.height + 3}" x2="${DRAWING.width - 4}" y2="${DRAWING.height + 3}" class="rule"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${DRAWING.width} ${height}" class="controller-drawing">`
    + (opts.style === false ? '' : `<style>${DRAWING_CSS}</style>`)
    + body(type) + marks.join('') + texts.join('') + '</svg>';
}
