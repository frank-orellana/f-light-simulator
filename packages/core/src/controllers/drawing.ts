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

function mark(input: KnownInput, x: number, y: number, on: boolean, selected: boolean): string {
  const cls = `in ${input.kind}${on ? ' on' : ''}${selected ? ' sel' : ''}`;
  const attrs = `class="${cls}" data-input="${esc(input.id)}"`;
  switch (input.kind) {
    case 'stick': return `<g ${attrs}><circle cx="${n(x)}" cy="${n(y)}" r="12"/><circle cx="${n(x)}" cy="${n(y)}" r="3" class="dot"/></g>`;
    case 'switch': return `<rect ${attrs} x="${n(x - 3)}" y="${n(y - 6)}" width="6" height="12" rx="1.5"/>`;
    case 'button': return `<circle ${attrs} cx="${n(x)}" cy="${n(y)}" r="4.5"/>`;
    case 'hat': return `<path ${attrs} d="M${n(x - 2)} ${n(y - 7)}h4v5h5v4h-5v5h-4v-5h-5v-4h5z"/>`;
    case 'trigger': return `<rect ${attrs} x="${n(x - 8)}" y="${n(y - 3)}" width="16" height="6" rx="3"/>`;
    case 'slider': return `<rect ${attrs} x="${n(x - 2.5)}" y="${n(y - 11)}" width="5" height="22" rx="2"/>`;
    case 'knob': return `<g ${attrs}><circle cx="${n(x)}" cy="${n(y)}" r="5.5"/><line x1="${n(x)}" y1="${n(y)}" x2="${n(x)}" y2="${n(y - 5)}"/></g>`;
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

/** The SVG for a model's inputs. Both axes of a stick share one mark. */
export function controllerSvg(type: ControllerType, inputs: KnownInput[], opts: DrawingOptions = {}): string {
  const placed = placeOf(inputs);
  const unplaced = placed.filter((p) => !p.placed).length;
  const height = DRAWING.height + (unplaced ? 14 + Math.ceil(unplaced / 9) * 20 : 0);
  const parts: string[] = [];
  const sticks = new Map<string, { x: number; y: number; ids: string[]; label: string }>();
  for (const p of placed) {
    const { input } = p;
    const on = !!opts.highlight?.has(input.id);
    const sel = opts.selected === input.id;
    if (input.kind === 'stick' && p.placed) {
      const k = `${n(p.x)},${n(p.y)}`;
      const s = sticks.get(k);
      if (s) { s.ids.push(input.id); continue; }
      sticks.set(k, { x: p.x, y: p.y, ids: [input.id], label: input.stick ? `${input.stick} stick` : input.label });
    }
    parts.push(mark(input, p.x, p.y, on || (input.kind === 'stick' && placed.some((q) => q.placed && q.input.kind === 'stick'
      && q.x === p.x && q.y === p.y && opts.highlight?.has(q.input.id))), sel));
    if (opts.labels !== false) {
      const below = input.kind === 'stick' ? 18 : input.kind === 'slider' ? 17 : 11;
      const label = input.kind === 'stick' && p.placed ? (input.stick ? input.stick : input.label) : input.label;
      parts.push(`<text x="${n(p.x)}" y="${n(p.y + below)}" class="label">${esc(label)}</text>`);
    }
  }
  if (unplaced) parts.push(`<line x1="4" y1="${DRAWING.height + 3}" x2="${DRAWING.width - 4}" y2="${DRAWING.height + 3}" class="rule"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${DRAWING.width} ${height}" class="controller-drawing">`
    + '<style>.body{fill:none;stroke:currentColor;stroke-opacity:.35;stroke-width:1.2}.screen{fill:currentColor;fill-opacity:.06;stroke:none}'
    + '.in{fill:none;stroke:currentColor;stroke-width:1.2}.in .dot{fill:currentColor}.in.on{fill:#4cc3ff;stroke:#4cc3ff}.in.on .dot{fill:#fff}'
    + '.in.sel{stroke:#ffb020;stroke-width:2}.label{font:5.5px sans-serif;fill:currentColor;text-anchor:middle}.rule{stroke:currentColor;stroke-opacity:.2;stroke-dasharray:2 2}</style>'
    + body(type) + parts.join('') + '</svg>';
}
