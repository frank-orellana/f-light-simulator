// A Nintendo Switch Pro Controller as an SVG string, for the controller manager and the game's
// controller setup, after the reference drawing (gemini-svg_nintendo_pro_controller.svg): front
// view stacked above the top view (L/R bumpers, ZL/ZR triggers, Sync, USB-C, and Charging LED).
// Matches gamepadSvg.ts layout conventions: each part is labelled with its input's actions,
// clickable (data-input), lit while hovered, picked or moved; sticks translate with live input.
// Which input is which part: core switchProParts.ts.
import type { KnownInput } from './db.ts';
import type { LiveValue } from './drawing.ts';
import type { SwitchProPart } from './switchProParts.ts';
import { esc, wrap } from './svgText.ts';

const C = {
  panel: '#1e293b',
  shell: 'url(#pro-body)',
  shellEdge: '#64748b',
  grip: 'url(#pro-grip)',
  gripEdge: '#475569',
  detail: '#0f172a',
  detailEdge: '#475569',
  part: 'url(#pro-part)',
  trigger: 'url(#pro-trigger)',
  partEdge: '#94a3b8',
  btnEdge: '#64748b',
  mark: '#f1f5f9',
  cap: '#1e293b',
  ledOn: '#4ade80',
  ledOff: '#334155',
  ledCharge: '#fb923c',
  lit: '#38bdf8',
  litEdge: '#bae6fd',
  text: '#cbd5e1',
  dim: '#94a3b8',
  line: '#64748b',
};

/** What the drawing needs of an input. */
type PadInput = Pick<KnownInput, 'id' | 'label'>;

const SHELL_FRONT = 'M -54 -64 C -24 -70, 24 -70, 54 -64 C 86 -58, 108 -34, 118 8 C 127 48, 130 82, 110 95 C 92 106, 72 86, 56 60 C 44 42, 30 38, 0 38 C -30 38, -44 42, -56 60 C -72 86, -92 106, -110 95 C -130 82, -127 48, -118 8 C -108 -34, -86 -58, -54 -64 Z';
const GRIP_L = 'M -112 -14 C -94 -2, -82 28, -74 68 C -88 90, -100 100, -110 95 C -130 82, -127 48, -118 8 C -116 -1, -114 -8, -112 -14 Z';
const GRIP_R = 'M 112 -14 C 94 -2, 82 28, 74 68 C 88 90, 100 100, 110 95 C 130 82, 127 48, 118 8 C 116 -1, 114 -8, 112 -14 Z';
const SHELL_TOP = 'M -116 4 C -118 -20, -98 -34, -60 -34 L 60 -34 C 98 -34, 118 -20, 116 4 C 114 34, 96 52, 68 52 C 42 52, 28 38, 0 38 C -28 38, -42 52, -68 52 C -96 52, -114 34, -116 4 Z';
const TRIGGER_TOP = 'M -96 -26 C -96 -50, -80 -68, -54 -68 C -42 -68, -36 -54, -38 -26 Z';
const BUMPER_TOP = 'M -112 -6 C -110 -24, -90 -36, -42 -36 L -34 -20 C -72 -20, -94 -12, -106 4 Z';

const ARMS: readonly [SwitchProPart, string, string][] = [
  ['up', 'switch-pro-front-dpad-up', 'M -41 18 L -41 7 L -31 7 L -31 18 Z'],
  ['down', 'switch-pro-front-dpad-down', 'M -41 28 L -41 39 L -31 39 L -31 28 Z'],
  ['left', 'switch-pro-front-dpad-left', 'M -41 18 L -52 18 L -52 28 L -41 28 Z'],
  ['right', 'switch-pro-front-dpad-right', 'M -31 18 L -20 18 L -20 28 L -31 28 Z'],
];

const LETTERS: readonly [SwitchProPart, string, number, number, string][] = [
  ['x', 'switch-pro-front-btn-x', 68, -42, 'X'],
  ['y', 'switch-pro-front-btn-y', 48, -22, 'Y'],
  ['a', 'switch-pro-front-btn-a', 88, -22, 'A'],
  ['b', 'switch-pro-front-btn-b', 68, -2, 'B'],
];

/** A label beside a view: its parts (each a line, with its sign), and the line to it: from the
 *  part, by way of via's x, to the label at the height nearest y that is free. */
interface Callout {
  name: string;
  parts: [SwitchProPart, string][];
  side: -1 | 1;
  at: [number, number];
  via?: number;
  y: number;
}

const FRONT_CALLOUTS: Callout[] = [
  { name: '−', parts: [['minus', '']], side: -1, at: [-28, -42], via: -42, y: -96 },
  { name: 'LS', parts: [['left-x', '↔'], ['left-y', '↕'], ['ls', '⊙']], side: -1, at: [-88, -22], y: -32 },
  { name: 'D-pad', parts: [['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→']], side: -1, at: [-52, 23], y: 30 },
  { name: 'Capture', parts: [['capture', '']], side: -1, at: [-15, 1.5], via: -12, y: 104 },
  { name: '+', parts: [['plus', '']], side: 1, at: [28, -42], via: 36, y: -108 },
  { name: 'Y', parts: [['y', '']], side: 1, at: [48, -32.5], via: 48, y: -76 },
  { name: 'X', parts: [['x', '']], side: 1, at: [78.5, -42], via: 126, y: -48 },
  { name: 'A', parts: [['a', '']], side: 1, at: [98.5, -22], y: -20 },
  { name: 'B', parts: [['b', '']], side: 1, at: [78.5, -2], via: 126, y: 12 },
  { name: 'RS', parts: [['right-x', '↔'], ['right-y', '↕'], ['rs', '⊙']], side: 1, at: [58, 24], via: 126, y: 52 },
  { name: 'HOME', parts: [['home', '']], side: 1, at: [20, 4.5], via: 15, y: 104 },
];

const TOP_CALLOUTS: Callout[] = [
  { name: 'ZL', parts: [['zl', '']], side: -1, at: [-68, -62], via: -124, y: -80 },
  { name: 'L', parts: [['l', '']], side: -1, at: [-104, -14], y: -14 },
  { name: 'ZR', parts: [['zr', '']], side: 1, at: [68, -62], via: 124, y: -80 },
  { name: 'R', parts: [['r', '']], side: 1, at: [104, -14], y: -14 },
];

const LABEL_X = 148, HALF_WIDTH = 300, FONT = 15, LINE = 18, FITS = 18;

/**
 * parts: each input's part (switchProParts). actionsOf: what an input does, in words, '' for
 * nothing. highlight: inputs lit; selected: the one picked; live: where each stick is (-1..1).
 * Inputs that are no part of a Switch Pro Controller are listed under the drawing.
 * labels: false draws its front face alone. lit: the colour of what is lit.
 * dpad: the d-pad's name. panel: false leaves out the background.
 */
export function switchProSvg<T extends PadInput>(
  inputs: readonly T[],
  parts: ReadonlyMap<string, SwitchProPart>,
  actionsOf: (i: T) => string,
  opts: {
    highlight?: ReadonlySet<string>;
    selected?: string;
    live?: ReadonlyMap<string, LiveValue>;
    labels?: boolean;
    lit?: string;
    dpad?: string;
    panel?: boolean;
  } = {},
): string {
  const byPart = new Map<SwitchProPart, T[]>();
  for (const i of inputs) {
    const p = parts.get(i.id);
    if (p) byPart.set(p, [...(byPart.get(p) ?? []), i]);
  }
  const litColour = opts.lit ?? C.lit;
  const of = (p: SwitchProPart) => byPart.get(p) ?? [];
  const lit = (p: SwitchProPart) => of(p).some((i) => opts.highlight?.has(i.id));
  const picked = (p: SwitchProPart) => of(p).some((i) => i.id === opts.selected);
  const click = (id: string | undefined) => (id ? ` data-input="${esc(id)}" style="cursor:pointer"` : '');
  const tip = (list: readonly T[]) => (list.length ? `<title>${esc(list.map((i) => i.label).join(', '))}</title>` : '');
  const ink = (p: SwitchProPart, colour: string = C.mark) => (lit(p) || picked(p) ? C.detail : colour);
  const value = (p: SwitchProPart) => {
    const v = of(p).map((i) => opts.live?.get(i.id)).find((x) => typeof x === 'number');
    return typeof v === 'number' ? Math.max(-1, Math.min(1, v)) : 0;
  };
  /** A part's shape with semantic id, clickable; faded when the controller has no input for it. */
  const part = (
    p: SwitchProPart,
    svgId: string,
    shape: string,
    fill: string = C.part,
    stroke: string = C.partEdge,
    also: SwitchProPart[] = [],
    extra = '',
  ) => {
    const all = [p, ...also];
    const list = all.flatMap(of);
    const on = all.some(lit), sel = all.some(picked);
    const styled = shape.replace(
      '/>',
      ` fill="${on || sel ? litColour : fill}" stroke="${sel ? '#fff' : on ? opts.lit ?? C.litEdge : stroke}" stroke-width="${sel ? 2.5 : 1.5}"${on ? ' filter="url(#pro-glow)"' : ''}/>`,
    );
    return `<g id="${svgId}"${click(list[0]?.id)}${list.length ? '' : ' opacity=".4"'}>${tip(list)}${styled}${extra}</g>`;
  };
  const circle = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const path = (d: string) => `<path d="${d}"/>`;
  const rect = (x: number, y: number, w: number, h: number, r: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
  const mirrored = (shape: string) => `<g transform="scale(-1 1)">${shape}</g>`;
  const stick = (svgId: string, cx: number, cy: number, h: SwitchProPart, v: SwitchProPart, press: SwitchProPart) =>
    part(h, svgId, circle(cx, cy, 20), C.part, C.btnEdge, [v])
    + `<g transform="translate(${(value(h) * 8).toFixed(1)} ${(value(v) * 8).toFixed(1)})">`
    + `<circle cx="${cx}" cy="${cy}" r="14" fill="none" stroke="${C.partEdge}" stroke-width="1.25" pointer-events="none"/>`
    + part(press, `${svgId}-press`, circle(cx, cy, 8), C.cap, C.btnEdge)
    + '</g>';

  const front = [
    `<path d="${SHELL_FRONT}" fill="${C.shell}" stroke="${C.shellEdge}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`,
    `<path d="${GRIP_L}" fill="${C.grip}" stroke="${C.gripEdge}" stroke-width="1.5" stroke-linejoin="round" pointer-events="none"/>`,
    `<path d="${GRIP_R}" fill="${C.grip}" stroke="${C.gripEdge}" stroke-width="1.5" stroke-linejoin="round" pointer-events="none"/>`,
    part('minus', 'switch-pro-front-btn-minus', circle(-28, -34, 8), C.part, C.btnEdge, [], `<line stroke="${ink('minus')}" stroke-width="2" stroke-linecap="round" x1="-32" y1="-34" x2="-24" y2="-34" pointer-events="none"/>`),
    part('plus', 'switch-pro-front-btn-plus', circle(28, -34, 8), C.part, C.btnEdge, [], `<path stroke="${ink('plus')}" stroke-width="2" stroke-linecap="round" d="M 24 -34 H 32 M 28 -38 V -30" pointer-events="none"/>`),
    part('capture', 'switch-pro-front-btn-capture', rect(-26.5, -11.5, 13, 13, 2.5), C.part, C.btnEdge, [], `<circle fill="none" stroke="${ink('capture')}" stroke-width="1.25" cx="-20" cy="-5" r="3.2" pointer-events="none"/>`),
    `<circle cx="20" cy="-5" r="9.5" fill="none" stroke="${C.partEdge}" stroke-width="1.25" pointer-events="none"/>`,
    part('home', 'switch-pro-front-btn-home', circle(20, -5, 7.5), C.part, C.btnEdge, [], `<path fill="none" stroke="${ink('home')}" stroke-width="1.2" stroke-linejoin="round" d="M 16.5 -5 L 20 -8.2 L 23.5 -5 M 17.6 -5.2 V -2.2 H 22.4 V -5.2" pointer-events="none"/>`),
    stick('switch-pro-front-lstick', -68, -22, 'left-x', 'left-y', 'ls'),
    '<g id="switch-pro-front-dpad">'
      + ARMS.map(([p, id, d]) => part(p, id, path(d), C.part, C.btnEdge)).join('')
      + `<rect fill="${C.ledOff}" x="-40.5" y="18.5" width="9" height="9" pointer-events="none"/>`
      + '</g>',
    stick('switch-pro-front-rstick', 38, 24, 'right-x', 'right-y', 'rs'),
    ...LETTERS.map(([p, id, x, y, letter]) => part(
      p, id, circle(x, y, 10.5), C.part, C.btnEdge, [],
      `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="800" fill="${ink(p)}" pointer-events="none">${letter}</text>`,
    )),
    '<g id="switch-pro-front-leds" pointer-events="none">'
      + `<rect x="-16" y="31" width="5" height="3.5" rx="1" fill="${C.ledOn}"/>`
      + `<rect x="-7" y="31" width="5" height="3.5" rx="1" fill="${C.ledOff}" stroke="${C.detailEdge}" stroke-width="0.75"/>`
      + `<rect x="2" y="31" width="5" height="3.5" rx="1" fill="${C.ledOff}" stroke="${C.detailEdge}" stroke-width="0.75"/>`
      + `<rect x="11" y="31" width="5" height="3.5" rx="1" fill="${C.ledOff}" stroke="${C.detailEdge}" stroke-width="0.75"/>`
      + '</g>',
  ].join('');

  const top = [
    part('zl', 'switch-pro-top-zl', path(TRIGGER_TOP), C.trigger, C.partEdge),
    mirrored(part('zr', 'switch-pro-top-zr', path(TRIGGER_TOP), C.trigger, C.partEdge)),
    `<path d="${SHELL_TOP}" fill="${C.shell}" stroke="${C.shellEdge}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`,
    // Official Switch Pro top edge: Sync (left of USB-C), USB-C (centre), Charging LED (right).
    `<circle id="switch-pro-top-sync" cx="-24" cy="-30" r="4.5" fill="${C.part}" stroke="${C.btnEdge}" stroke-width="1.25" pointer-events="none"/>`,
    `<g id="switch-pro-top-usbc" pointer-events="none"><rect x="-11" y="-34" width="22" height="8" rx="3.5" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/><line x1="-6" y1="-30" x2="6" y2="-30" stroke="${C.shellEdge}" stroke-width="1.5" stroke-linecap="round"/></g>`,
    `<circle id="switch-pro-top-charge-led" cx="22" cy="-30" r="3" fill="${C.ledCharge}" pointer-events="none"/>`,
    part('l', 'switch-pro-top-l', path(BUMPER_TOP), C.part, C.partEdge),
    mirrored(part('r', 'switch-pro-top-r', path(BUMPER_TOP), C.part, C.partEdge)),
    `<ellipse cx="-68" cy="48" rx="16" ry="5" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.25" pointer-events="none"/>`,
    `<ellipse cx="38" cy="44" rx="16" ry="5" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.25" pointer-events="none"/>`,
  ].join('');

  /** A line's text size: smaller for one long word, which cannot be wrapped. */
  const fitted = (text: string) => Math.round(FONT * Math.min(1, (text.includes(' ') ? FITS + 1 : FITS - 1) / text.length));

  /** The labels of one view and how far they reach up and down; each side from the top, clear of
   *  the one above. */
  function callouts(list: Callout[]) {
    let svg = '', from = Infinity, to = -Infinity;
    for (const side of [-1, 1] as const) {
      let free = -Infinity;
      for (const c of list.filter((x) => x.side === side).sort((a, b) => a.y - b.y)) {
        const has = c.parts.filter(([p]) => of(p).length);
        if (!has.length) continue;
        const multi = c.parts.length > 1;
        const lines = has.flatMap(([p, sign]) => {
          const does = [...new Set(of(p).map(actionsOf).filter(Boolean))].join(', ');
          if (!does && multi) return [];
          return wrap([sign, does || '–'].filter(Boolean).join(' '), FITS).map((text) => ({ text, p, none: !does }));
        });
        const rows = lines.length ? lines : [{ text: '–', p: has[0][0], none: true }];
        const height = (rows.length + 1) * LINE;
        const y0 = Math.max(free, c.y - LINE / 2);
        free = y0 + height + 10;
        from = Math.min(from, y0);
        to = Math.max(to, y0 + height);
        const y = y0 + LINE / 2, x = side * LABEL_X, anchor = side > 0 ? 'start' : 'end';
        const bend = c.via ?? c.at[0] + side * 24;
        const on = has.some(([p]) => lit(p) || picked(p));
        const label = c.name === 'D-pad' ? opts.dpad ?? c.name : c.name;
        svg += `<g${click(of(has[0][0])[0].id)}>`
          + `<polyline points="${c.at.join(',')} ${bend},${y} ${side * (LABEL_X - 5)},${y}" fill="none" stroke="${C.line}" stroke-width="1.25" stroke-dasharray="3 3"/>`
          + `<circle cx="${c.at[0]}" cy="${c.at[1]}" r="3" fill="${C.lit}"/>`
          + `<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="central" font-size="${FONT}" font-weight="700" fill="${on ? C.lit : C.mark}">${esc(label)}</text>`
          + '</g>'
          + rows.map((r, i) => `<text${click(of(r.p)[0].id)} x="${x}" y="${y + (i + 1) * LINE}" text-anchor="${anchor}" dominant-baseline="central" font-size="${fitted(r.text)}" fill="${lit(r.p) || picked(r.p) ? C.lit : r.none ? C.dim : C.text}">${esc(r.text)}</text>`).join('');
      }
    }
    return { svg, from, to };
  }

  const grad = (id: string, stops: [number, string][]) =>
    `<linearGradient id="${id}" x1="0%" y1="0%" x2="0%" y2="100%">`
    + stops.map(([off, colour]) => `<stop offset="${off}%" stop-color="${colour}"/>`).join('')
    + '</linearGradient>';
  const defs = '<defs>'
    + grad('pro-body', [[0, '#334155'], [55, '#1e293b'], [100, '#0f172a']])
    + grad('pro-grip', [[0, '#1e293b'], [100, '#090d16']])
    + grad('pro-part', [[0, '#475569'], [100, '#1e293b']])
    + grad('pro-trigger', [[0, '#64748b'], [100, '#334155']])
    + '<filter id="pro-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
    + '</defs>';

  if (opts.labels === false) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-130 -76 260 178" role="img" style="display:block;width:100%;height:100%">${defs}<g id="view-switch-pro-front">${front}</g></svg>`;
  }

  const f = callouts(FRONT_CALLOUTS);
  const t = callouts(TOP_CALLOUTS);
  const start = Math.min(f.from, -72) - 14;
  const second = Math.max(f.to, 104) + 22 - Math.min(t.from, -74);
  let end = second + Math.max(t.to, 56) + 12;
  const rest = inputs.filter((i) => !parts.has(i.id));
  const others = rest.map((i) => {
    end += LINE;
    return `<text${click(i.id)} x="0" y="${end - LINE}" text-anchor="middle" dominant-baseline="central" font-size="${FONT}" fill="${opts.highlight?.has(i.id) || i.id === opts.selected ? C.lit : C.text}">${esc([i.label, actionsOf(i)].filter(Boolean).join(': '))}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-HALF_WIDTH} ${start} ${2 * HALF_WIDTH} ${end - start}" role="img" style="width:100%;height:auto;${opts.panel === false ? '' : `background:${C.panel};border-radius:12px;`}font-family:system-ui,sans-serif">`
    + defs
    + `<g id="view-switch-pro-front">${front}${f.svg}</g>`
    + `<g id="view-switch-pro-top" transform="translate(0 ${second})">${top}${t.svg}</g>`
    + others
    + '</svg>';
}
