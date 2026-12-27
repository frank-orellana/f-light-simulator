// Nintendo Switch Joy-Con controllers (L, R, or paired L/R) as an SVG string, for the
// controller manager and the game's controller setup, after the reference drawing
// (gemini-svg_nintendo_joycons_controllers.svg): front and inner-rail side views. Each interactive
// part is labelled with its input's actions, clickable (data-input), lit while hovered, picked or
// moved; sticks translate with live input. Fixed from the reference: left rail LEDs sit above the
// Sync button (matching real hardware and the right rail), and lit glyphs invert to dark ink.
// Which input is which part: core joyconParts.ts.
import type { KnownInput } from './db.ts';
import type { LiveValue } from './drawing.ts';
import type { JoyConKind, JoyConPart } from './joyconParts.ts';
import { esc, wrap } from './svgText.ts';

const C = {
  panel: '#1e293b', panelEdge: '#334155',
  blueShell: 'url(#joycon-blue)', blueEdge: '#7dd3fc',
  redShell: 'url(#joycon-red)', redEdge: '#fda4af',
  rail: 'url(#joycon-rail)', railEdge: '#475569',
  part: 'url(#joycon-part)', trigger: 'url(#joycon-trigger)',
  partEdge: '#94a3b8', btnEdge: '#71717a',
  cap: '#27272a', capRing: '#a1a1aa',
  detail: '#0f172a', mark: '#f4f4f5', icon: '#e4e4e7',
  ledOn: '#4ade80', ledOff: '#334155', ledEdge: '#475569',
  lit: '#38bdf8', litEdge: '#bae6fd',
  text: '#cbd5e1', dim: '#94a3b8', line: '#64748b', title: '#f8fafc',
};

/** What the drawing needs of an input. */
type PadInput = Pick<KnownInput, 'id' | 'label'>;
export type JoyConView = 'leftFront' | 'rightFront' | 'leftSide' | 'rightSide';

/** A label beside a view: its parts (each a line, with its sign), and the line to it: from the
 *  part, by way of via's x, to the label at the height nearest y that is free. */
interface Callout {
  name: string;
  parts: [JoyConPart, string][];
  side: -1 | 1;
  at: [number, number];
  via?: number;
  y: number;
}

const CALLOUTS: Record<JoyConView, Callout[]> = {
  leftFront: [
    { name: 'L', parts: [['l', '']], side: -1, at: [-28, -126], via: -72, y: -126 },
    { name: 'LS', parts: [['left-x', '↔'], ['left-y', '↕'], ['ls', '⊙']], side: -1, at: [-22, -54], y: -54 },
    { name: 'D-pad', parts: [['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→']], side: -1, at: [-32, 31], y: 31 },
    { name: '−', parts: [['minus', '']], side: 1, at: [34, -107], y: -107 },
    { name: 'Capture', parts: [['capture', '']], side: 1, at: [32, 93], y: 93 },
  ],
  rightFront: [
    { name: '+', parts: [['plus', '']], side: -1, at: [-33, -107], y: -107 },
    { name: 'Y', parts: [['y', '']], side: -1, at: [-36, -53], y: -53 },
    { name: 'HOME', parts: [['home', '']], side: -1, at: [-34, 93], y: 93 },
    { name: 'R', parts: [['r', '']], side: 1, at: [28, -126], via: 72, y: -126 },
    { name: 'X', parts: [['x', '']], side: 1, at: [9, -76], via: 76, y: -86 },
    { name: 'A', parts: [['a', '']], side: 1, at: [32, -53], y: -53 },
    { name: 'B', parts: [['b', '']], side: 1, at: [9, -30], via: 76, y: -18 },
    { name: 'RS', parts: [['right-x', '↔'], ['right-y', '↕'], ['rs', '⊙']], side: 1, at: [22, 30], y: 42 },
  ],
  leftSide: [
    { name: 'SL', parts: [['left-sl', '']], side: -1, at: [-9, -76], via: -34, y: -104 },
    { name: 'SR', parts: [['left-sr', '']], side: -1, at: [-9, 70], y: 70 },
    { name: 'ZL', parts: [['zl', '']], side: 1, at: [44, -92], y: -92 },
  ],
  rightSide: [
    { name: 'ZR', parts: [['zr', '']], side: -1, at: [-44, -92], y: -92 },
    { name: 'SR', parts: [['right-sr', '']], side: 1, at: [9, -70], y: -70 },
    { name: 'SL', parts: [['right-sl', '']], side: 1, at: [9, 70], y: 70 },
  ],
};

const VIEWS_BY_KIND: Record<JoyConKind, JoyConView[]> = {
  left: ['leftFront', 'leftSide'],
  right: ['rightFront', 'rightSide'],
  pair: ['leftFront', 'rightFront', 'leftSide', 'rightSide'],
};

const VIEW_ID: Record<JoyConView, string> = {
  leftFront: 'view-joycon-l-front',
  rightFront: 'view-joycon-r-front',
  leftSide: 'view-joycon-l-side',
  rightSide: 'view-joycon-r-side',
};

const TEXT = { 1: { font: 18, line: 22, fits: 15 }, 2: { font: 24, line: 28, fits: 13 } } as const;
const LABEL_X = 104, WIDTH = 620, BARE_WIDTH = 148, GAP = 16, TOP = -140, BOTTOM = 134;

export const JOYCON_BARE_SIZE = { width: BARE_WIDTH, gap: GAP, height: BOTTOM - TOP + 32 } as const;

/**
 * kind: left, right, or paired Joy-Cons. parts: each input's part (joyconParts).
 * actionsOf: what an input does, in words, '' for nothing. highlight: inputs lit; selected: the
 * one picked; live: where each stick is (-1..1). Inputs not drawn in the shown views are listed
 * under the drawing. columns: views to a row, 2 unless narrow. bare: these views alone, side by
 * side, with no labels. lit: the colour of what is lit. dpad: the directional buttons' name.
 * titles: each view's name. panel: false leaves out the views' backgrounds.
 */
export function joyconSvg<T extends PadInput>(
  kind: JoyConKind,
  inputs: readonly T[],
  parts: ReadonlyMap<string, JoyConPart>,
  actionsOf: (i: T) => string,
  opts: {
    highlight?: ReadonlySet<string>;
    selected?: string;
    live?: ReadonlyMap<string, LiveValue>;
    columns?: 1 | 2;
    bare?: readonly JoyConView[];
    lit?: string;
    dpad?: string;
    titles?: Partial<Record<JoyConView, string>>;
    panel?: boolean;
  } = {},
): string {
  const columns = opts.columns ?? 2;
  const { font: FONT, line: LINE, fits } = TEXT[columns];
  const byPart = new Map<JoyConPart, T[]>();
  for (const i of inputs) {
    const p = parts.get(i.id);
    if (p) byPart.set(p, [...(byPart.get(p) ?? []), i]);
  }
  const litColour = opts.lit ?? C.lit;
  const of = (p: JoyConPart) => byPart.get(p) ?? [];
  const lit = (p: JoyConPart) => of(p).some((i) => opts.highlight?.has(i.id));
  const picked = (p: JoyConPart) => of(p).some((i) => i.id === opts.selected);
  const click = (id: string | undefined) => (id ? ` data-input="${esc(id)}" style="cursor:pointer"` : '');
  const tip = (list: readonly T[]) => (list.length ? `<title>${esc(list.map((i) => i.label).join(', '))}</title>` : '');
  const value = (p: JoyConPart) => {
    const v = of(p).map((i) => opts.live?.get(i.id)).find((x) => typeof x === 'number');
    return typeof v === 'number' ? Math.max(-1, Math.min(1, v)) : 0;
  };
  /** A part's shape with semantic id, clickable; faded when the controller has no input for it. */
  const part = (
    p: JoyConPart,
    svgId: string,
    shape: string,
    fill: string = C.part,
    stroke: string = C.partEdge,
    also: JoyConPart[] = [],
    extra = '',
  ) => {
    const all = [p, ...also];
    const list = all.flatMap(of);
    const on = all.some(lit), sel = all.some(picked);
    const filled = on || sel ? litColour : fill;
    const edge = sel ? '#fff' : on ? opts.lit ?? C.litEdge : stroke;
    const styled = shape.replace(
      '/>',
      ` fill="${filled}" stroke="${edge}" stroke-width="${sel ? 2.5 : 1.5}"${on ? ' filter="url(#joycon-glow)"' : ''}/>`,
    );
    return `<g id="${svgId}"${click(list[0]?.id)}${list.length ? '' : ' opacity=".4"'}>${tip(list)}${styled}${extra}</g>`;
  };
  const path = (d: string) => `<path d="${d}"/>`;
  const circle = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const rect = (x: number, y: number, w: number, h: number, r: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
  const ink = (p: JoyConPart, colour: string = C.mark) => (lit(p) || picked(p) ? C.detail : colour);
  const word = (p: JoyConPart, x: number, y: number, text: string, size = 10.5) =>
    `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="${size}" font-weight="800" fill="${ink(p)}" pointer-events="none">${esc(text)}</text>`;
  const frontStick = (svgId: string, cx: number, cy: number, h: JoyConPart, v: JoyConPart, press: JoyConPart) =>
    part(h, svgId, circle(cx, cy, 24), C.part, C.btnEdge, [v])
    + `<g transform="translate(${(value(h) * 8).toFixed(1)} ${(value(v) * 8).toFixed(1)})">`
    + `<circle cx="${cx}" cy="${cy}" r="17" fill="none" stroke="${C.capRing}" stroke-width="1.25" pointer-events="none"/>`
    + part(press, `${svgId}-press`, circle(cx, cy, 10), C.cap, C.btnEdge)
    + '</g>';
  const sideLeds = (svgId: string) =>
    `<g id="${svgId}" pointer-events="none">`
    + `<rect x="-3" y="-32" width="6" height="4" rx="1" fill="${C.ledOn}" opacity=".85"/>`
    + `<rect x="-3" y="-22" width="6" height="4" rx="1" fill="${C.ledOff}" stroke="${C.ledEdge}" stroke-width="0.75"/>`
    + `<rect x="-3" y="-12" width="6" height="4" rx="1" fill="${C.ledOff}" stroke="${C.ledEdge}" stroke-width="0.75"/>`
    + `<rect x="-3" y="-2" width="6" height="4" rx="1" fill="${C.ledOff}" stroke="${C.ledEdge}" stroke-width="0.75"/>`
    + '</g>';
  const sideSync = (svgId: string) =>
    `<circle id="${svgId}" cx="0" cy="20" r="6.5" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.5" pointer-events="none"/>`;

  const views: Record<JoyConView, string> = {
    leftFront: [
      part('l', 'joycon-l-front-l', path('M -52 -72 C -52 -118, -22 -140, 22 -140 L 22 -130 C -18 -130, -44 -110, -44 -72 Z'), C.trigger, C.partEdge),
      `<rect x="44" y="-120" width="8" height="240" rx="2" fill="${C.rail}" stroke="${C.railEdge}" stroke-width="1.75" pointer-events="none"/>`,
      `<path d="M 44 -132 L 16 -132 C -26 -132, -48 -108, -48 -68 L -48 68 C -48 108, -26 132, 16 132 L 44 132 C 47 132, 48 130, 48 126 L 48 -126 C 48 -130, 47 -132, 44 -132 Z" fill="${C.blueShell}" stroke="${C.blueEdge}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`,
      part('minus', 'joycon-l-front-btn-minus', rect(14, -110, 20, 6.5, 2), C.part, C.btnEdge),
      frontStick('joycon-l-front-lstick', 2, -54, 'left-x', 'left-y', 'ls'),
      '<g id="joycon-l-front-dpad">'
        + part('up', 'joycon-l-front-dpad-up', circle(2, 8, 11), C.part, C.btnEdge, [], `<polygon fill="${ink('up', C.icon)}" points="2,3 -2.5,11 6.5,11" pointer-events="none"/>`)
        + part('down', 'joycon-l-front-dpad-down', circle(2, 54, 11), C.part, C.btnEdge, [], `<polygon fill="${ink('down', C.icon)}" points="2,59 -2.5,51 6.5,51" pointer-events="none"/>`)
        + part('left', 'joycon-l-front-dpad-left', circle(-21, 31, 11), C.part, C.btnEdge, [], `<polygon fill="${ink('left', C.icon)}" points="-26,31 -18,26.5 -18,35.5" pointer-events="none"/>`)
        + part('right', 'joycon-l-front-dpad-right', circle(25, 31, 11), C.part, C.btnEdge, [], `<polygon fill="${ink('right', C.icon)}" points="30,31 22,26.5 22,35.5" pointer-events="none"/>`)
        + '</g>',
      part('capture', 'joycon-l-front-btn-capture', rect(14, 84, 18, 18, 3), C.part, C.btnEdge, [], `<circle fill="none" stroke="${ink('capture', C.icon)}" stroke-width="1.4" cx="23" cy="93" r="4.5" pointer-events="none"/>`),
    ].join(''),
    rightFront: [
      part('r', 'joycon-r-front-r', path('M 52 -72 C 52 -118, 22 -140, -22 -140 L -22 -130 C 18 -130, 44 -110, 44 -72 Z'), C.trigger, C.partEdge),
      `<rect x="-52" y="-120" width="8" height="240" rx="2" fill="${C.rail}" stroke="${C.railEdge}" stroke-width="1.75" pointer-events="none"/>`,
      `<path d="M -44 -132 L -16 -132 C 26 -132, 48 -108, 48 -68 L 48 68 C 48 108, 26 132, -16 132 L -44 132 C -47 132, -48 130, -48 126 L -48 -126 C -48 -130, -47 -132, -44 -132 Z" fill="${C.redShell}" stroke="${C.redEdge}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`,
      part('plus', 'joycon-r-front-btn-plus', path('M -27 -116 H -21 V -110 H -15 V -104 H -21 V -98 H -27 V -104 H -33 V -110 H -27 Z'), C.part, C.btnEdge),
      part('x', 'joycon-r-front-btn-x', circle(-2, -76, 11), C.part, C.btnEdge, [], word('x', -2, -76, 'X')),
      part('y', 'joycon-r-front-btn-y', circle(-25, -53, 11), C.part, C.btnEdge, [], word('y', -25, -53, 'Y')),
      part('a', 'joycon-r-front-btn-a', circle(21, -53, 11), C.part, C.btnEdge, [], word('a', 21, -53, 'A')),
      part('b', 'joycon-r-front-btn-b', circle(-2, -30, 11), C.part, C.btnEdge, [], word('b', -2, -30, 'B')),
      frontStick('joycon-r-front-rstick', -2, 30, 'right-x', 'right-y', 'rs'),
      part('home', 'joycon-r-front-btn-home', circle(-23, 93, 11), C.part, C.btnEdge, [], `<path fill="none" stroke="${ink('home', C.icon)}" stroke-width="1.4" stroke-linejoin="round" d="M -28 93 L -23 88.5 L -18 93 M -26.5 92.5 V 97 H -19.5 V 92.5" pointer-events="none"/>`),
    ].join(''),
    leftSide: [
      `<g transform="translate(0 ${(value('left-y') * 5).toFixed(1)})">`
        + part('left-x', 'joycon-l-side-lstick', rect(-42, -60, 12, 12, 2), C.part, C.btnEdge, ['left-y'], `<ellipse cx="-42" cy="-54" rx="5" ry="18" fill="${lit('left-x') || lit('left-y') || picked('left-x') || picked('left-y') ? litColour : C.part}" stroke="${lit('left-x') || lit('left-y') ? opts.lit ?? C.litEdge : C.btnEdge}" stroke-width="1.5" pointer-events="none"/>`)
        + '</g>',
      part('l', 'joycon-l-side-l', path('M -22 -128 C -20 -140, 18 -140, 22 -128 Z'), C.trigger, C.partEdge),
      part('zl', 'joycon-l-side-zl', path('M 24 -120 C 44 -116, 48 -90, 40 -72 C 35 -64, 28 -64, 24 -72 Z'), C.trigger, C.partEdge),
      `<rect x="-28" y="-128" width="56" height="256" rx="14" fill="${C.blueShell}" stroke="${C.blueEdge}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`,
      `<rect x="-14" y="-118" width="28" height="236" rx="6" fill="${C.rail}" stroke="${C.railEdge}" stroke-width="1.75" pointer-events="none"/>`,
      part('left-sl', 'joycon-l-side-sl', rect(-9, -92, 18, 44, 5), C.part, C.partEdge, [], word('left-sl', 0, -70, 'SL', 9.5)),
      // Real Nintendo Switch hardware puts Player LEDs above the Sync button on both rails.
      sideLeds('joycon-l-side-leds'),
      sideSync('joycon-l-side-sync'),
      part('left-sr', 'joycon-l-side-sr', rect(-9, 48, 18, 44, 5), C.part, C.partEdge, [], word('left-sr', 0, 70, 'SR', 9.5)),
    ].join(''),
    rightSide: [
      `<g transform="translate(0 ${(value('right-y') * 5).toFixed(1)})">`
        + part('right-x', 'joycon-r-side-rstick', rect(30, 24, 12, 12, 2), C.part, C.btnEdge, ['right-y'], `<ellipse cx="42" cy="30" rx="5" ry="18" fill="${lit('right-x') || lit('right-y') || picked('right-x') || picked('right-y') ? litColour : C.part}" stroke="${lit('right-x') || lit('right-y') ? opts.lit ?? C.litEdge : C.btnEdge}" stroke-width="1.5" pointer-events="none"/>`)
        + '</g>',
      part('r', 'joycon-r-side-r', path('M -22 -128 C -20 -140, 18 -140, 22 -128 Z'), C.trigger, C.partEdge),
      part('zr', 'joycon-r-side-zr', path('M -24 -120 C -44 -116, -48 -90, -40 -72 C -35 -64, -28 -64, -24 -72 Z'), C.trigger, C.partEdge),
      `<rect x="-28" y="-128" width="56" height="256" rx="14" fill="${C.redShell}" stroke="${C.redEdge}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`,
      `<rect x="-14" y="-118" width="28" height="236" rx="6" fill="${C.rail}" stroke="${C.railEdge}" stroke-width="1.75" pointer-events="none"/>`,
      part('right-sr', 'joycon-r-side-sr', rect(-9, -92, 18, 44, 5), C.part, C.partEdge, [], word('right-sr', 0, -70, 'SR', 9.5)),
      sideLeds('joycon-r-side-leds'),
      sideSync('joycon-r-side-sync'),
      part('right-sl', 'joycon-r-side-sl', rect(-9, 48, 18, 44, 5), C.part, C.partEdge, [], word('right-sl', 0, 70, 'SL', 9.5)),
    ].join(''),
  };

  /** Parts drawn in each view, so inputs belonging to none of the shown views list below. */
  const DRAWN_IN: Record<JoyConView, readonly JoyConPart[]> = {
    leftFront: ['l', 'minus', 'left-x', 'left-y', 'ls', 'up', 'down', 'left', 'right', 'capture'],
    rightFront: ['r', 'plus', 'x', 'y', 'a', 'b', 'right-x', 'right-y', 'rs', 'home'],
    leftSide: ['left-x', 'left-y', 'l', 'zl', 'left-sl', 'left-sr'],
    rightSide: ['right-x', 'right-y', 'r', 'zr', 'right-sr', 'right-sl'],
  };

  /** A line's text size: smaller for one long word, which cannot be wrapped. */
  const fitted = (text: string) => Math.round(FONT * Math.min(1, (text.includes(' ') ? fits + 1 : fits - 1) / text.length));

  /** One view's labels, and how far they reach up and down; each side from the top, clear of
   *  the one above. */
  function callouts(list: Callout[]) {
    let svg = '', from = Infinity, to = -Infinity;
    for (const side of [-1, 1] as const) {
      let free = -Infinity;
      for (const c of list.filter((x) => x.side === side).sort((a, b) => a.y - b.y)) {
        const has = c.parts.filter(([p]) => of(p).length);
        if (!has.length) continue;
        const multi = c.parts.length > 1;
        const rows = has.flatMap(([p, sign]) => {
          const does = [...new Set(of(p).map(actionsOf).filter(Boolean))].join(', ');
          if (!does && multi) return [];
          if (!does && c.name) return [];
          return wrap([sign, does || '–'].filter(Boolean).join(' '), fits).map((text) => ({ text, p, none: !does }));
        });
        const height = (rows.length + 1) * LINE;
        const y0 = Math.max(free, c.y - LINE / 2);
        free = y0 + height + 10;
        from = Math.min(from, y0);
        to = Math.max(to, y0 + height);
        const y = y0 + LINE / 2, x = side * LABEL_X, anchor = side > 0 ? 'start' : 'end';
        const bend = c.via ?? c.at[0] + side * 18;
        const on = has.some(([p]) => lit(p) || picked(p));
        const label = c.name === 'D-pad' ? opts.dpad ?? c.name : c.name;
        svg += `<g${click(of(has[0][0])[0].id)}>`
          + `<polyline points="${c.at.join(',')} ${bend},${y} ${side * (LABEL_X - 5)},${y}" fill="none" stroke="${C.line}" stroke-width="1.25" stroke-dasharray="3 3"/>`
          + `<circle cx="${c.at[0]}" cy="${c.at[1]}" r="3" fill="${C.lit}"/>`
          + `<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="central" font-size="${FONT}" font-weight="700" fill="${on ? C.lit : C.mark}">${esc(label)}${rows.length ? '' : `<tspan font-weight="400" fill="${C.dim}"> –</tspan>`}</text>`
          + '</g>'
          + rows.map((r, i) => `<text${click(of(r.p)[0].id)} x="${x}" y="${y + (i + 1) * LINE}" text-anchor="${anchor}" dominant-baseline="central" font-size="${fitted(r.text)}" fill="${lit(r.p) || picked(r.p) ? C.lit : r.none ? C.dim : C.text}">${esc(r.text)}</text>`).join('');
      }
    }
    return { svg, from, to };
  }

  const grad = (id: string, stops: [number, string][], x2 = '0%', y2 = '100%') =>
    `<linearGradient id="${id}" x1="0%" y1="0%" x2="${x2}" y2="${y2}">`
    + stops.map(([off, colour]) => `<stop offset="${off}%" stop-color="${colour}"/>`).join('')
    + '</linearGradient>';
  const defs = '<defs>'
    + grad('joycon-blue', [[0, '#0284c7'], [60, '#0369a1'], [100, '#0c4a6e']], '100%', '100%')
    + grad('joycon-red', [[0, '#f43f5e'], [60, '#be123c'], [100, '#881337']], '100%', '100%')
    + grad('joycon-rail', [[0, '#334155'], [50, '#1e293b'], [100, '#0f172a']], '100%', '0%')
    + grad('joycon-part', [[0, '#3f3f46'], [100, '#18181b']])
    + grad('joycon-trigger', [[0, '#52525b'], [100, '#27272a']])
    + '<filter id="joycon-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
    + '</defs>';

  const labels = !opts.bare;
  const shown = opts.bare ?? VIEWS_BY_KIND[kind];
  const perRow = opts.bare?.length ?? columns;
  const viewWidth = labels ? WIDTH : BARE_WIDTH;
  const titled = labels && !!opts.titles && Object.values(opts.titles).some(Boolean);
  const titleHeight = titled ? FONT + 14 : 0;
  let body = '', y = 0;
  for (let first = 0; first < shown.length; first += perRow) {
    const row = shown.slice(first, first + perRow);
    const cells = row.map((v) => {
      const c = labels ? callouts(CALLOUTS[v]) : { svg: '', from: Infinity, to: -Infinity };
      const top = Math.min(TOP, c.from) - 16 - titleHeight;
      const bottom = Math.max(BOTTOM, c.to) + 16;
      return { v, c, top, bottom };
    });
    const height = Math.max(...cells.map((c) => c.bottom - c.top));
    cells.forEach(({ v, c, top }, col) => {
      const x = viewWidth / 2 + col * (viewWidth + GAP);
      const title = labels ? opts.titles?.[v] : undefined;
      body += `<g id="${VIEW_ID[v]}" transform="translate(${x} ${y - top})">`
        + (labels ? `<rect x="${-WIDTH / 2}" y="${top}" width="${WIDTH}" height="${height}" rx="16" fill="${opts.panel === false ? 'none' : C.panel}" stroke="${C.panelEdge}" stroke-width="1.5"/>` : '')
        + (title ? `<text x="${-viewWidth / 2 + 20}" y="${top + FONT + 10}" font-size="${FONT}" font-weight="700" fill="${C.title}">${esc(title)}</text>` : '')
        + views[v] + c.svg + '</g>';
    });
    y += height + GAP;
  }
  const width = perRow * (viewWidth + GAP) - GAP;
  let end = y - GAP;
  // Inputs not drawn in any shown view.
  const drawnParts = new Set(shown.flatMap((v) => DRAWN_IN[v]));
  const rest = labels ? inputs.filter((i) => {
    const p = parts.get(i.id);
    return !p || !drawnParts.has(p);
  }) : [];
  const others = rest.map((i) => {
    end += LINE;
    return `<text${click(i.id)} x="${width / 2}" y="${end - LINE / 2 + 6}" text-anchor="middle" dominant-baseline="central" font-size="${FONT}" fill="${opts.highlight?.has(i.id) || i.id === opts.selected ? C.lit : C.text}">${esc([i.label, actionsOf(i)].filter(Boolean).join(': '))}</text>`;
  }).join('');
  if (rest.length) end += 12;
  const size = labels ? 'width:100%;height:auto;' : 'display:block;width:100%;height:100%;';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${end}" role="img" style="${size}font-family:system-ui,sans-serif">`
    + defs + body + others + '</svg>';
}
