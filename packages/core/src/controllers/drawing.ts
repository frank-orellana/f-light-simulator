// A drawing of a controller made from its inputs (KnownInput.at), as an SVG string: no DOM,
// so the dev screen, docs and a 3D panel (WebXR) can all use it. Not a picture of the
// product: a plan that shows which inputs it has and where, for checking a layout.
import type { ControllerType } from '../profile.ts';
import type { KnownInput } from './db.ts';

export const DRAWING = { width: 200, height: 120 } as const;

export interface DrawingOptions {
  /** Inputs to light up (ids), e.g. the one that just moved. */
  highlight?: ReadonlySet<string>;
  /** An input picked in the dev screen: outlined. */
  selected?: string;
  /** Show labels (default true). */
  labels?: boolean;
}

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
      return '<rect x="20" y="60" width="160" height="50" rx="10" class="body"/>'
        + '<rect x="120" y="8" width="44" height="64" rx="16" class="body"/>';
    case 'yoke':
      return '<path class="body" d="M30 30 H170 V60 Q170 90 140 90 H60 Q30 90 30 60 Z"/>';
    case 'wheel':
      return '<circle cx="100" cy="62" r="52" class="body"/><circle cx="100" cy="62" r="34" class="body"/>';
  }
}

function mark(input: KnownInput, x: number, y: number, title: string, attrs: string): string {
  switch (input.kind) {
    case 'stick': return `<g ${attrs}>${title}<circle cx="${n(x)}" cy="${n(y)}" r="12"/><circle cx="${n(x)}" cy="${n(y)}" r="3" class="dot"/></g>`;
    case 'switch': {
      // A notch beside it for each position, so a 3-position switch reads apart from a 2-position one.
      const k = input.positions ?? 2;
      const notches = Array.from({ length: k }, (_, i) => `<line x1="${n(x + 4)}" y1="${n(y - 5 + (10 * i) / (k - 1))}" x2="${n(x + 6)}" y2="${n(y - 5 + (10 * i) / (k - 1))}"/>`).join('');
      return `<g ${attrs}>${title}<rect x="${n(x - 3)}" y="${n(y - 6)}" width="6" height="12" rx="1.5"/>${notches}</g>`;
    }
    case 'button': return `<circle ${attrs} cx="${n(x)}" cy="${n(y)}" r="4.5">${title}</circle>`;
    case 'hat': return `<path ${attrs} d="M${n(x - 2)} ${n(y - 7)}h4v5h5v4h-5v5h-4v-5h-5v-4h5z">${title}</path>`;
    case 'trigger': return `<rect ${attrs} x="${n(x - 8)}" y="${n(y - 3)}" width="16" height="6" rx="3">${title}</rect>`;
    case 'slider': return `<rect ${attrs} x="${n(x - 2.5)}" y="${n(y - 11)}" width="5" height="22" rx="2">${title}</rect>`;
    case 'knob': return `<g ${attrs}>${title}<circle cx="${n(x)}" cy="${n(y)}" r="5.5"/><line x1="${n(x)}" y1="${n(y)}" x2="${n(x)}" y2="${n(y - 5)}"/></g>`;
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
type Box = { x0: number; y0: number; x1: number; y1: number };
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * The SVG for a model's inputs. Both axes of a stick share one mark, and a stick's press is
 * its dot. A d-pad's four buttons are arrows with one label. Each mark has a tooltip with the
 * input's full name; its label is short and goes where it overlaps nothing, or is left out.
 */
export function controllerSvg(type: ControllerType, inputs: KnownInput[], opts: DrawingOptions = {}): string {
  const all = placeOf(inputs);
  // Sticks first, so a press can find its stick.
  const sticks: { x: number; y: number; ids: string[]; label: string; side?: string; press?: KnownInput }[] = [];
  for (const p of all) {
    if (p.input.kind !== 'stick' || !p.placed) continue;
    const s = sticks.find((q) => q.x === p.x && q.y === p.y);
    if (s) s.ids.push(p.input.id);
    else sticks.push({ x: p.x, y: p.y, ids: [p.input.id], label: drawnLabel(p.input), side: p.input.stick });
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
    const dot = s.press
      ? `<circle cx="${n(s.x)}" cy="${n(s.y)}" r="3.5" class="dot press${lit(s.press.id) ? ' on' : ''}${opts.selected === s.press.id ? ' sel' : ''}" data-input="${esc(s.press.id)}"><title>${esc(s.press.label)}</title></circle>`
      : `<circle cx="${n(s.x)}" cy="${n(s.y)}" r="3" class="dot"/>`;
    marks.push(`<g class="in stick${on ? ' on' : ''}${sel ? ' sel' : ''}" data-input="${esc(id)}"><title>${esc(s.label)}</title>`
      + `<circle cx="${n(s.x)}" cy="${n(s.y)}" r="12"/>${dot}</g>`);
    taken.push(box(s.x, s.y, REACH.stick));
    labels.push({ text: s.label, x: s.x, y: s.y, reach: REACH.stick });
  }

  const pads = shown.filter((p) => p.placed && p.input.kind === 'button' && DPAD.test(p.input.label));
  for (const p of shown) {
    const { input } = p;
    const way = pads.includes(p) ? DPAD.exec(input.label)![1].toLowerCase() as keyof typeof ARROW : undefined;
    const cls = `in ${input.kind}${lit(input.id) ? ' on' : ''}${opts.selected === input.id ? ' sel' : ''}`;
    const attrs = `class="${cls}${way ? ' arrow' : ''}" data-input="${esc(input.id)}"`;
    const title = `<title>${esc(input.label)}</title>`;
    if (way) marks.push(`<path ${attrs} transform="translate(${n(p.x)} ${n(p.y)})" d="${ARROW[way]}">${title}</path>`);
    else marks.push(mark(input, p.x, p.y, title, attrs));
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
    + '<style>.body{fill:none;stroke:currentColor;stroke-opacity:.35;stroke-width:1.2}.screen{fill:currentColor;fill-opacity:.06;stroke:none}'
    + '.in{fill:none;stroke:currentColor;stroke-width:1.2;cursor:pointer}.in .dot{fill:currentColor;stroke:none}.in.arrow{fill:currentColor;fill-opacity:.25}'
    + '.in.on,.in .dot.on{fill:#4cc3ff;stroke:#4cc3ff}.in.on .dot{fill:#fff}'
    + '.in.sel,.in .dot.sel{stroke:#ffb020;stroke-width:2}.label{font:5.5px sans-serif;fill:currentColor;fill-opacity:.8;text-anchor:middle;pointer-events:none}'
    + '.rule{stroke:currentColor;stroke-opacity:.2;stroke-dasharray:2 2}</style>'
    + body(type) + marks.join('') + texts.join('') + '</svg>';
}
