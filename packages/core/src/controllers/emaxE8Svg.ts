// An Emax E8 transmitter as an SVG string, for the controller manager and the game's controller
// setup, after the reference drawing (gemini-svg_emax_e8_controller.svg): front view stacked
// above the top view (AUX1/AUX2 on front, D-pad trims, bottom ports, AUX3/AUX4 stick toggles on
// top). Matches pocketSvg.ts / switchProSvg.ts layout conventions: each part is labelled with its
// input's actions, clickable (data-input), lit while hovered, picked or moved; gimbals translate
// with live input. Which input is which part: core emaxE8Parts.ts.
import type { KnownInput } from './db.ts';
import type { LiveValue } from './drawing.ts';
import type { EmaxE8Part } from './emaxE8Parts.ts';
import { esc, wrap } from './svgText.ts';

const C = {
  panel: '#1e293b',
  shell: 'url(#e8-body)',
  shellEdge: '#64748b',
  shellInner: '#475569',
  bracket: 'url(#e8-bevel)',
  well: 'url(#e8-well)',
  wellEdge: '#475569',
  slot: '#090f1d',
  detail: '#0f172a',
  detailEdge: '#475569',
  collar: '#334155',
  collarEdge: '#94a3b8',
  toggle: 'url(#e8-toggle)',
  toggleEdge: '#cbd5e1',
  part: 'url(#e8-part)',
  partEdge: '#64748b',
  ledRing: '#4ade80',
  ledRed: '#f87171',
  ledGreen: '#4ade80',
  mark: '#e2e8f0',
  powerMark: '#f1f5f9',
  dot: '#94a3b8',
  usbLine: '#38bdf8',
  lit: '#38bdf8',
  litEdge: '#bae6fd',
  text: '#cbd5e1',
  dim: '#94a3b8',
  line: '#64748b',
};

/** What the drawing needs of an input. */
type E8Input = Pick<KnownInput, 'id' | 'label'>;

/** A label beside a view: its parts (each a line, with its sign), and the line to it: from the
 *  part, by way of via's x, to the label at the height nearest y that is free. */
interface Callout {
  name: string;
  parts: [EmaxE8Part, string][];
  side: -1 | 1;
  at: [number, number];
  via?: number;
  y: number;
}

const FRONT_CALLOUTS: Callout[] = [
  { name: 'AUX1', parts: [['aux1', '']], side: -1, at: [-101, -72], via: -124, y: -86 },
  { name: '', parts: [['left-x', '↔'], ['left-y', '↕']], side: -1, at: [-110, -16], y: -24 },
  { name: 'AUX2', parts: [['aux2', '']], side: 1, at: [101, -72], via: 124, y: -86 },
  { name: '', parts: [['right-x', '↔'], ['right-y', '↕']], side: 1, at: [110, -16], y: -24 },
];

const TOP_CALLOUTS: Callout[] = [
  { name: 'AUX3', parts: [['aux3', '']], side: -1, at: [-110, -28], via: -126, y: -50 },
  { name: 'AUX4', parts: [['aux4', '']], side: 1, at: [110, -28], via: 126, y: -50 },
];

const SHELL_FRONT = 'M -100 -94 L -56 -94 L -48 -88 L 48 -88 L 56 -94 L 100 -94 C 122 -94, 134 -80, 134 -56 L 134 62 C 134 90, 118 106, 88 106 L -88 106 C -118 106, -134 90, -134 62 L -134 -56 C -134 -80, -122 -94, -100 -94 Z';
const SHELL_INNER = 'M -96 -86 L -58 -86 L -50 -80 L 50 -80 L 58 -86 L 96 -86 C 114 -86, 124 -74, 124 -54 L 124 58 C 124 82, 110 96, 84 96 L -84 96 C -110 96, -124 82, -124 58 L -124 -54 C -124 -74, -114 -86, -96 -86 Z';
const SHELL_TOP = 'M -110 -34 L -52 -34 L -44 -28 L 44 -28 L 52 -34 L 110 -34 C 128 -34, 138 -20, 138 2 C 138 28, 124 44, 98 44 L -98 44 C -124 44, -138 28, -138 2 C -138 -20, -128 -34, -110 -34 Z';

const LABEL_X = 148, HALF_WIDTH = 300, FONT = 15, LINE = 18, FITS = 18;

/**
 * parts: each input's part (emaxE8Parts). actionsOf: what an input does, in words, '' for
 * nothing. highlight: inputs lit; selected: the one picked; live: where each gimbal axis is (-1..1).
 * Inputs that are no part of an Emax E8 are listed under the drawing.
 * labels: false draws its front face alone. lit: the colour of what is lit.
 * panel: false leaves out the background.
 */
export function emaxE8Svg<T extends E8Input>(
  inputs: readonly T[],
  parts: ReadonlyMap<string, EmaxE8Part>,
  actionsOf: (i: T) => string,
  opts: {
    highlight?: ReadonlySet<string>;
    selected?: string;
    live?: ReadonlyMap<string, LiveValue>;
    labels?: boolean;
    lit?: string;
    panel?: boolean;
  } = {},
): string {
  const byPart = new Map<EmaxE8Part, T[]>();
  for (const i of inputs) {
    const p = parts.get(i.id);
    if (p) byPart.set(p, [...(byPart.get(p) ?? []), i]);
  }
  const litColour = opts.lit ?? C.lit;
  const of = (p: EmaxE8Part) => byPart.get(p) ?? [];
  const lit = (p: EmaxE8Part) => of(p).some((i) => opts.highlight?.has(i.id));
  const picked = (p: EmaxE8Part) => of(p).some((i) => i.id === opts.selected);
  const click = (id: string | undefined) => (id ? ` data-input="${esc(id)}" style="cursor:pointer"` : '');
  const tip = (list: readonly T[]) => (list.length ? `<title>${esc(list.map((i) => i.label).join(', '))}</title>` : '');
  const value = (p: EmaxE8Part) => {
    const v = of(p).map((i) => opts.live?.get(i.id)).find((x) => typeof x === 'number');
    return typeof v === 'number' ? Math.max(-1, Math.min(1, v)) : 0;
  };

  /** A toggle switch with collar, dark hole, and metal stick; glows when lit/selected. */
  const toggleSwitch = (
    p: EmaxE8Part,
    svgId: string,
    cx: number,
    cy: number,
    collarR: number,
    holeR: number,
    stickPath: string,
  ) => {
    const list = of(p);
    const on = lit(p), sel = picked(p);
    const collarFill = on || sel ? litColour : C.collar;
    const collarStroke = sel ? '#fff' : on ? opts.lit ?? C.litEdge : C.collarEdge;
    const stickFill = on || sel ? litColour : C.toggle;
    const stickStroke = sel ? '#fff' : on ? opts.lit ?? C.litEdge : C.toggleEdge;
    const glow = on ? ' filter="url(#e8-glow)"' : '';
    return `<g id="${svgId}"${click(list[0]?.id)}${list.length ? '' : ' opacity=".4"'}>${tip(list)}`
      + `<circle cx="${cx}" cy="${cy}" r="${collarR}" fill="${collarFill}" stroke="${collarStroke}" stroke-width="${sel ? 2.5 : 1.5}"${glow}/>`
      + `<circle cx="${cx}" cy="${cy}" r="${holeR}" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5" pointer-events="none"/>`
      + `<path d="${stickPath}" fill="${stickFill}" stroke="${stickStroke}" stroke-width="${sel ? 2 : 1}" stroke-linejoin="round"${glow} pointer-events="none"/>`
      + '</g>';
  };

  const dpadArm = (d: string, tx: number, ty: number, label: string) =>
    `<path d="${d}" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.25"/>`
    + `<text x="${tx}" y="${ty}" text-anchor="middle" dominant-baseline="central" font-size="8" font-weight="800" fill="${C.mark}">${label}</text>`;

  const trimPad = (svgId: string, cx: number, cy: number, prefix: 'L' | 'R') =>
    `<g id="${svgId}" pointer-events="none">`
    + `<circle cx="${cx}" cy="${cy}" r="24" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
    + dpadArm(`M ${cx - 7} ${cy - 7} L ${cx - 7} ${cy - 21} C ${cx - 7} ${cy - 23}, ${cx + 7} ${cy - 23}, ${cx + 7} ${cy - 21} L ${cx + 7} ${cy - 7} Z`, cx, cy - 14, `${prefix}1`)
    + dpadArm(`M ${cx - 7} ${cy + 7} L ${cx - 7} ${cy + 21} C ${cx - 7} ${cy + 23}, ${cx + 7} ${cy + 23}, ${cx + 7} ${cy + 21} L ${cx + 7} ${cy + 7} Z`, cx, cy + 14, `${prefix}2`)
    + dpadArm(`M ${cx - 7} ${cy - 7} L ${cx - 21} ${cy - 7} C ${cx - 23} ${cy - 7}, ${cx - 23} ${cy + 7}, ${cx - 21} ${cy + 7} L ${cx - 7} ${cy + 7} Z`, cx - 14, cy, `${prefix}3`)
    + dpadArm(`M ${cx + 7} ${cy - 7} L ${cx + 21} ${cy - 7} C ${cx + 23} ${cy - 7}, ${cx + 23} ${cy + 7}, ${cx + 21} ${cy + 7} L ${cx + 7} ${cy + 7} Z`, cx + 14, cy, `${prefix}4`)
    + `<circle cx="${cx}" cy="${cy}" r="5" fill="#1e293b" stroke="#475569" stroke-width="1"/>`
    + '</g>';

  const gimbal = (svgId: string, cx: number, cy: number, h: EmaxE8Part, v: EmaxE8Part) => {
    const list = [...of(h), ...of(v)];
    const on = lit(h) || lit(v), sel = picked(h) || picked(v);
    const dx = (value(h) * 14).toFixed(1), dy = (value(v) * 14).toFixed(1);
    return `<g id="${svgId}"${click(list[0]?.id)}${list.length ? '' : ' opacity=".4"'}>${tip(list)}`
      + `<circle cx="${cx}" cy="${cy}" r="38" fill="${C.well}" stroke="${sel ? '#fff' : on ? opts.lit ?? C.litEdge : C.wellEdge}" stroke-width="${sel ? 2.5 : 1.75}"/>`
      + `<circle cx="${cx}" cy="${cy}" r="30" fill="none" stroke="#334155" stroke-width="1.5" pointer-events="none"/>`
      + `<rect x="${cx - 20}" y="${cy - 8}" width="40" height="16" rx="4" fill="${C.slot}" stroke="#334155" stroke-width="1" pointer-events="none"/>`
      + `<rect x="${cx - 8}" y="${cy - 20}" width="16" height="40" rx="4" fill="${C.slot}" stroke="#334155" stroke-width="1" pointer-events="none"/>`
      + `<g transform="translate(${dx} ${dy})" pointer-events="none">`
      + `<circle cx="${cx}" cy="${cy}" r="12" fill="${on || sel ? litColour : C.part}" stroke="${sel ? '#fff' : on ? opts.lit ?? C.litEdge : C.partEdge}" stroke-width="${sel ? 2.5 : 1.5}"${on ? ' filter="url(#e8-glow)"' : ''}/>`
      + `<circle cx="${cx}" cy="${cy}" r="8" fill="none" stroke="${on || sel ? C.detail : C.dot}" stroke-width="1" stroke-dasharray="2 2"/>`
      + `<circle cx="${cx}" cy="${cy}" r="3.5" fill="${on || sel ? C.detail : C.dot}"/>`
      + '</g></g>';
  };

  const front = [
    `<g opacity="0.85" pointer-events="none">`
      + `<path d="M -98 -90 L -108 -114 L -102 -117 L -91 -92 Z" fill="${C.toggle}" stroke="${C.toggleEdge}" stroke-width="1" stroke-linejoin="round"/>`
      + `<path d="M 98 -90 L 108 -114 L 102 -117 L 91 -92 Z" fill="${C.toggle}" stroke="${C.toggleEdge}" stroke-width="1" stroke-linejoin="round"/>`
      + '</g>',
    '<g id="emax-e8-front-mount" pointer-events="none">'
      + `<path d="M -68 -94 L -60 -114 C -58 -118, -52 -120, -46 -120 L 46 -120 C 52 -120, 58 -118, 60 -114 L 68 -94 Z" fill="${C.bracket}" stroke="${C.shellEdge}" stroke-width="1.75" stroke-linejoin="round"/>`
      + `<rect x="-44" y="-111" width="88" height="17" rx="5" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + `<rect x="-16" y="-134" width="32" height="32" rx="5" fill="${C.bracket}" stroke="${C.shellEdge}" stroke-width="1.75" stroke-linejoin="round"/>`
      + `<rect x="-11" y="-128" width="22" height="12" rx="2" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + '</g>',
    `<path d="${SHELL_FRONT}" fill="${C.shell}" stroke="${C.shellEdge}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`,
    `<path d="${SHELL_INNER}" fill="none" stroke="${C.shellInner}" stroke-width="1.25" opacity="0.7" pointer-events="none"/>`,
    toggleSwitch('aux1', 'emax-e8-front-aux1', -90, -70, 10.5, 6, 'M -92 -70 L -96 -82 C -96 -84, -90 -86, -88 -82 L -87 -70 Z'),
    toggleSwitch('aux2', 'emax-e8-front-aux2', 90, -70, 10.5, 6, 'M 92 -70 L 96 -82 C 96 -84, 90 -86, 88 -82 L 87 -70 Z'),
    gimbal('emax-e8-front-lgimbal', -72, -16, 'left-x', 'left-y'),
    gimbal('emax-e8-front-rgimbal', 72, -16, 'right-x', 'right-y'),
    trimPad('emax-e8-front-trims-left', -72, 54, 'L'),
    trimPad('emax-e8-front-trims-right', 72, 54, 'R'),
    '<g id="emax-e8-front-leds" pointer-events="none">'
      + `<circle cx="-9" cy="-50" r="3.5" fill="${C.ledRed}"/>`
      + `<circle cx="9" cy="-50" r="3.5" fill="${C.ledGreen}"/>`
      + '</g>',
    '<g id="emax-e8-front-lanyard" pointer-events="none">'
      + `<circle cx="0" cy="4" r="9" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + `<line x1="0" y1="-4" x2="0" y2="12" stroke="${C.dot}" stroke-width="2.5" stroke-linecap="round"/>`
      + '</g>',
    '<g id="emax-e8-front-power" pointer-events="none">'
      + '<circle cx="0" cy="52" r="22" fill="url(#e8-power-glow)"/>'
      + `<circle cx="0" cy="52" r="14" fill="none" stroke="${C.ledRing}" stroke-width="2"/>`
      + `<circle cx="0" cy="52" r="11" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.5"/>`
      + `<path d="M -3.8 49.5 A 5.2 5.2 0 1 0 3.8 49.5 M 0 46.5 V 51.5" fill="none" stroke="${C.powerMark}" stroke-width="1.6" stroke-linecap="round"/>`
      + '</g>',
    '<g id="emax-e8-front-trainer" pointer-events="none">'
      + `<circle cx="-34" cy="86" r="6" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + `<circle cx="-34" cy="86" r="2.5" fill="${C.partEdge}"/>`
      + '</g>',
    '<g id="emax-e8-front-usb" pointer-events="none">'
      + `<rect x="22" y="81" width="24" height="10" rx="4" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + `<line x1="27" y1="86" x2="41" y2="86" stroke="${C.usbLine}" stroke-width="1.5" stroke-linecap="round"/>`
      + '</g>',
  ].join('');

  const top = [
    `<path d="M -56 -32 C -54 -44, -46 -48, -36 -48 L 36 -48 C 46 -48, 54 -44, 56 -32 Z" fill="${C.bracket}" stroke="${C.shellEdge}" stroke-width="1.75" stroke-linejoin="round" pointer-events="none"/>`,
    `<path d="${SHELL_TOP}" fill="${C.shell}" stroke="${C.shellEdge}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`,
    `<path d="M -126 14 C -84 26, 84 26, 126 14" fill="none" stroke="${C.shellInner}" stroke-width="1.25" opacity="0.7" pointer-events="none"/>`,
    '<g id="emax-e8-top-mount" pointer-events="none">'
      + `<rect x="-30" y="-22" width="60" height="36" rx="7" fill="${C.bracket}" stroke="${C.shellEdge}" stroke-width="1.75" stroke-linejoin="round"/>`
      + `<rect x="-21" y="-14" width="14" height="20" rx="3" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + `<rect x="7" y="-14" width="14" height="20" rx="3" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + '</g>',
    toggleSwitch('aux3', 'emax-e8-top-aux3', -98, -12, 12, 6.5, 'M -100 -12 L -112 -28 C -114 -31, -108 -35, -105 -31 L -95 -14 Z'),
    toggleSwitch('aux4', 'emax-e8-top-aux4', 98, -12, 12, 6.5, 'M 100 -12 L 112 -28 C 114 -31, 108 -35, 105 -31 L 95 -14 Z'),
    '<g id="emax-e8-top-lgimbal-tip" pointer-events="none">'
      + `<ellipse cx="-72" cy="44" rx="22" ry="6" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + `<rect x="-75" y="44" width="6" height="20" rx="2" fill="${C.toggle}" stroke="${C.toggleEdge}" stroke-width="1"/>`
      + `<rect x="-80" y="60" width="16" height="12" rx="3" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.5"/>`
      + '</g>',
    '<g id="emax-e8-top-rgimbal-tip" pointer-events="none">'
      + `<ellipse cx="72" cy="44" rx="22" ry="6" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + `<rect x="69" y="44" width="6" height="20" rx="2" fill="${C.toggle}" stroke="${C.toggleEdge}" stroke-width="1"/>`
      + `<rect x="64" y="60" width="16" height="12" rx="3" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.5"/>`
      + '</g>',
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
          if (!does && (c.name || multi)) return [];
          return wrap([sign, does || '–'].filter(Boolean).join(' '), FITS).map((text) => ({ text, p, none: !does }));
        });
        const rows = lines.length ? lines : [{ text: '–', p: has[0][0], none: true }];
        const named = c.name ? 1 : 0;
        const height = (rows.length + named) * LINE;
        const y0 = Math.max(free, c.y - LINE / 2);
        free = y0 + height + 10;
        from = Math.min(from, y0);
        to = Math.max(to, y0 + height);
        const y = y0 + LINE / 2, x = side * LABEL_X, anchor = side > 0 ? 'start' : 'end';
        const bend = c.via ?? c.at[0] + side * 24;
        const on = has.some(([p]) => lit(p) || picked(p));
        svg += `<g${click(of(has[0][0])[0].id)}>`
          + `<polyline points="${c.at.join(',')} ${bend},${y} ${side * (LABEL_X - 5)},${y}" fill="none" stroke="${C.line}" stroke-width="1.25" stroke-dasharray="3 3"/>`
          + `<circle cx="${c.at[0]}" cy="${c.at[1]}" r="3" fill="${C.lit}"/>`
          + (named ? `<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="central" font-size="${FONT}" font-weight="700" fill="${on ? C.lit : C.mark}">${esc(c.name)}</text>` : '')
          + '</g>'
          + rows.map((r, i) => `<text${click(of(r.p)[0].id)} x="${x}" y="${y + (i + named) * LINE}" text-anchor="${anchor}" dominant-baseline="central" font-size="${fitted(r.text)}" fill="${lit(r.p) || picked(r.p) ? C.lit : r.none ? C.dim : C.text}">${esc(r.text)}</text>`).join('');
      }
    }
    return { svg, from, to };
  }

  const grad = (id: string, stops: [number, string][], attrs = 'x1="0%" y1="0%" x2="0%" y2="100%"') =>
    `<linearGradient id="${id}" ${attrs}>`
    + stops.map(([off, colour]) => `<stop offset="${off}%" stop-color="${colour}"/>`).join('')
    + '</linearGradient>';
  const defs = '<defs>'
    + grad('e8-body', [[0, '#3b495e'], [45, '#243044'], [100, '#131c2b']])
    + grad('e8-bevel', [[0, '#475569'], [100, '#1e293b']])
    + grad('e8-well', [[0, '#0b1120'], [100, '#1e293b']])
    + grad('e8-toggle', [[0, '#e2e8f0'], [50, '#94a3b8'], [100, '#475569']], 'x1="0%" y1="0%" x2="100%" y2="100%"')
    + grad('e8-part', [[0, '#475569'], [100, '#1e293b']])
    + '<radialGradient id="e8-power-glow" cx="50%" cy="50%" r="50%">'
    + '<stop offset="0%" stop-color="#4ade80" stop-opacity="0.45"/>'
    + '<stop offset="70%" stop-color="#4ade80" stop-opacity="0.15"/>'
    + '<stop offset="100%" stop-color="#4ade80" stop-opacity="0"/>'
    + '</radialGradient>'
    + '<filter id="e8-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
    + '</defs>';

  if (opts.labels === false) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-142 -140 284 252" role="img" style="display:block;width:100%;height:100%">${defs}<g id="view-emax-e8-front">${front}</g></svg>`;
  }

  const f = callouts(FRONT_CALLOUTS);
  const t = callouts(TOP_CALLOUTS);
  const start = Math.min(f.from, -138) - 14;
  const second = Math.max(f.to, 110) + 22 - Math.min(t.from, -54);
  let end = second + Math.max(t.to, 76) + 12;
  const rest = inputs.filter((i) => !parts.has(i.id));
  const others = rest.map((i) => {
    end += LINE;
    return `<text${click(i.id)} x="0" y="${end - LINE}" text-anchor="middle" dominant-baseline="central" font-size="${FONT}" fill="${opts.highlight?.has(i.id) || i.id === opts.selected ? C.lit : C.text}">${esc([i.label, actionsOf(i)].filter(Boolean).join(': '))}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-HALF_WIDTH} ${start} ${2 * HALF_WIDTH} ${end - start}" role="img" style="width:100%;height:auto;${opts.panel === false ? '' : `background:${C.panel};border-radius:12px;`}font-family:system-ui,sans-serif">`
    + defs
    + `<g id="view-emax-e8-front">${front}${f.svg}</g>`
    + `<g id="view-emax-e8-top" transform="translate(0 ${second})">${top}${t.svg}</g>`
    + others
    + '</svg>';
}
