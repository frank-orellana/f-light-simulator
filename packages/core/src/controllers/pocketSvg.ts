// A RadioMaster Pocket as an SVG string, for the controller manager and the game's controller
// setup, after the reference drawing (gemini-svg_radiomaster_pocket_controllers.svg): front view
// stacked above the top view (switches SA-SE, S1 pot, DSC trainer jack and USB-C data port).
// Matches switchProSvg.ts / gamepadSvg.ts layout conventions: each part is labelled with its
// input's actions, clickable (data-input), lit while hovered, picked or moved; gimbals translate
// with live input. Which input is which part: core pocketParts.ts.
import type { KnownInput } from './db.ts';
import type { LiveValue } from './drawing.ts';
import type { PocketPart } from './pocketParts.ts';
import { esc, wrap } from './svgText.ts';

const C = {
  panel: '#1e293b',
  shell: 'url(#pocket-body)',
  shellEdge: '#64748b',
  grip: 'url(#pocket-grip)',
  gripEdge: '#475569',
  detail: '#0f172a',
  detailEdge: '#475569',
  lcd: 'url(#pocket-lcd)',
  lcdEdge: '#38bdf8',
  antenna: '#1e293b',
  antennaEdge: '#94a3b8',
  ledRing: '#4ade80',
  part: 'url(#pocket-part)',
  switchFill: 'url(#pocket-switch)',
  partEdge: '#64748b',
  switchEdge: '#94a3b8',
  mark: '#f1f5f9',
  dot: '#94a3b8',
  wheelMark: '#cbd5e1',
  lit: '#38bdf8',
  litEdge: '#bae6fd',
  text: '#cbd5e1',
  dim: '#94a3b8',
  line: '#64748b',
};

/** What the drawing needs of an input. */
type PocketInput = Pick<KnownInput, 'id' | 'label'>;

/** A label beside a view: its parts (each a line, with its sign), and the line to it: from the
 *  part, by way of via's x, to the label at the height nearest y that is free. */
interface Callout {
  name: string;
  parts: [PocketPart, string][];
  side: -1 | 1;
  at: [number, number];
  via?: number;
  y: number;
}

const FRONT_CALLOUTS: Callout[] = [
  { name: '', parts: [['left-x', '↔'], ['left-y', '↕']], side: -1, at: [-108, -14], y: -24 },
  { name: '', parts: [['right-x', '↔'], ['right-y', '↕']], side: 1, at: [108, -14], y: -24 },
];

const TOP_CALLOUTS: Callout[] = [
  { name: 'SE', parts: [['se', '']], side: -1, at: [-99, -32], via: -120, y: -58 },
  { name: 'SA', parts: [['sa', '']], side: -1, at: [-116, 6], y: 6 },
  { name: 'SB', parts: [['sb', '']], side: -1, at: [-67, 20], via: -67, y: 62 },
  { name: 'S1', parts: [['s1', '']], side: 1, at: [100, -32], via: 120, y: -58 },
  { name: 'SD', parts: [['sd', '']], side: 1, at: [116, 6], y: 6 },
  { name: 'SC', parts: [['sc', '']], side: 1, at: [67, 20], via: 67, y: 62 },
];

const LABEL_X = 148, HALF_WIDTH = 300, FONT = 15, LINE = 18, FITS = 18;

/**
 * parts: each input's part (pocketParts). actionsOf: what an input does, in words, '' for
 * nothing. highlight: inputs lit; selected: the one picked; live: where each gimbal axis is (-1..1).
 * Inputs that are no part of a RadioMaster Pocket are listed under the drawing.
 * labels: false draws its front face alone. lit: the colour of what is lit.
 * panel: false leaves out the background.
 */
export function pocketSvg<T extends PocketInput>(
  inputs: readonly T[],
  parts: ReadonlyMap<string, PocketPart>,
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
  const byPart = new Map<PocketPart, T[]>();
  for (const i of inputs) {
    const p = parts.get(i.id);
    if (p) byPart.set(p, [...(byPart.get(p) ?? []), i]);
  }
  const litColour = opts.lit ?? C.lit;
  const of = (p: PocketPart) => byPart.get(p) ?? [];
  const lit = (p: PocketPart) => of(p).some((i) => opts.highlight?.has(i.id));
  const picked = (p: PocketPart) => of(p).some((i) => i.id === opts.selected);
  const click = (id: string | undefined) => (id ? ` data-input="${esc(id)}" style="cursor:pointer"` : '');
  const tip = (list: readonly T[]) => (list.length ? `<title>${esc(list.map((i) => i.label).join(', '))}</title>` : '');
  const ink = (p: PocketPart, colour: string = C.mark) => (lit(p) || picked(p) ? C.detail : colour);
  const value = (p: PocketPart) => {
    const v = of(p).map((i) => opts.live?.get(i.id)).find((x) => typeof x === 'number');
    return typeof v === 'number' ? Math.max(-1, Math.min(1, v)) : 0;
  };
  /** A part's shape with semantic id, clickable; faded when the controller has no input for it. */
  const part = (
    p: PocketPart,
    svgId: string,
    shape: string,
    fill: string = C.switchFill,
    stroke: string = C.switchEdge,
    strokeWidth = 1.75,
    also: PocketPart[] = [],
    extra = '',
  ) => {
    const all = [p, ...also];
    const list = all.flatMap(of);
    const on = all.some(lit), sel = all.some(picked);
    const styled = shape.replace(
      '/>',
      ` fill="${on || sel ? litColour : fill}" stroke="${sel ? '#fff' : on ? opts.lit ?? C.litEdge : stroke}" stroke-width="${sel ? 2.5 : strokeWidth}"${on ? ' filter="url(#pocket-glow)"' : ''}/>`,
    );
    return `<g id="${svgId}"${click(list[0]?.id)}${list.length ? '' : ' opacity=".4"'}>${tip(list)}${styled}${extra}</g>`;
  };
  const rect = (x: number, y: number, w: number, h: number, r: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
  const circle = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const navBtn = (x: number, y: number, w: number, h: number, text: string) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.5"/>`
    + `<text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="central" font-size="8.5" font-weight="800" fill="${C.mark}">${esc(text)}</text>`;
  const gimbal = (svgId: string, cx: number, cy: number, ringColour: string, h: PocketPart, v: PocketPart) => {
    const list = [...of(h), ...of(v)];
    const on = lit(h) || lit(v), sel = picked(h) || picked(v);
    const dx = (value(h) * 14).toFixed(1), dy = (value(v) * 14).toFixed(1);
    return `<g id="${svgId}"${click(list[0]?.id)}${list.length ? '' : ' opacity=".4"'}>${tip(list)}`
      + `<circle cx="${cx}" cy="${cy}" r="34" fill="${C.detail}" stroke="${sel ? '#fff' : on ? opts.lit ?? C.litEdge : C.detailEdge}" stroke-width="${sel ? 2.5 : 1.5}"/>`
      + `<circle cx="${cx}" cy="${cy}" r="24" fill="none" stroke="${ringColour}" stroke-width="1.25" stroke-dasharray="4 3" opacity="0.6" pointer-events="none"/>`
      + `<g transform="translate(${dx} ${dy})" pointer-events="none">`
      + `<circle cx="${cx}" cy="${cy}" r="12" fill="${on || sel ? litColour : C.part}" stroke="${sel ? '#fff' : on ? opts.lit ?? C.litEdge : C.partEdge}" stroke-width="${sel ? 2.5 : 1.5}"${on ? ' filter="url(#pocket-glow)"' : ''}/>`
      + `<circle cx="${cx}" cy="${cy}" r="4" fill="${on || sel ? C.detail : C.dot}"/>`
      + '</g></g>';
  };
  const swText = (p: PocketPart, x: number, y: number, text: string) =>
    `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="8.5" font-weight="800" fill="${ink(p)}" pointer-events="none">${esc(text)}</text>`;

  const front = [
    '<g id="rm-pocket-front-antenna" pointer-events="none">'
      + `<rect x="-6" y="-102" width="12" height="24" rx="3" fill="${C.antenna}" stroke="${C.antennaEdge}" stroke-width="1.75" stroke-linejoin="round"/>`
      + `<rect x="-48" y="-110" width="96" height="11" rx="5.5" fill="${C.antenna}" stroke="${C.antennaEdge}" stroke-width="1.75" stroke-linejoin="round"/>`
      + '</g>',
    `<g pointer-events="none">`
      + `<rect x="-112" y="-86" width="22" height="10" rx="3" fill="${C.switchFill}" stroke="${C.switchEdge}" stroke-width="1.75"/>`
      + `<rect x="-78" y="-88" width="16" height="12" rx="3" fill="${C.switchFill}" stroke="${C.switchEdge}" stroke-width="1.75"/>`
      + `<rect x="62" y="-88" width="16" height="12" rx="3" fill="${C.switchFill}" stroke="${C.switchEdge}" stroke-width="1.75"/>`
      + `<rect x="90" y="-86" width="22" height="10" rx="3" fill="${C.switchFill}" stroke="${C.switchEdge}" stroke-width="1.75"/>`
      + '</g>',
    `<rect x="-130" y="-78" width="260" height="168" rx="28" fill="${C.shell}" stroke="${C.shellEdge}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`,
    `<path d="M -130 -36 H -116 C -112 -36, -110 -32, -110 -28 V 52 C -110 56, -112 60, -116 60 H -130 Z" fill="${C.grip}" stroke="${C.gripEdge}" stroke-width="1.5" pointer-events="none"/>`,
    `<path d="M 130 -36 H 116 C 112 -36, 110 -32, 110 -28 V 52 C 110 56, 112 60, 116 60 H 130 Z" fill="${C.grip}" stroke="${C.gripEdge}" stroke-width="1.5" pointer-events="none"/>`,
    '<g id="rm-pocket-front-lcd" pointer-events="none">'
      + `<rect x="-36" y="-62" width="72" height="36" rx="5" fill="${C.lcd}" stroke="${C.lcdEdge}" stroke-width="1.5"/>`
      + '<line stroke="#38bdf8" stroke-width="1" opacity="0.55" x1="-28" y1="-50" x2="28" y2="-50"/>'
      + '<line stroke="#38bdf8" stroke-width="1" opacity="0.35" x1="-28" y1="-41" x2="14" y2="-41"/>'
      + '<line stroke="#38bdf8" stroke-width="1" opacity="0.35" x1="-28" y1="-34" x2="22" y2="-34"/>'
      + '</g>',
    '<g id="rm-pocket-front-power" pointer-events="none">'
      + `<circle cx="0" cy="-6" r="10.5" fill="none" stroke="${C.ledRing}" stroke-width="1.75" opacity="0.85"/>`
      + `<circle cx="0" cy="-6" r="8" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.5"/>`
      + `<path fill="none" stroke="${C.mark}" stroke-width="1.3" stroke-linecap="round" d="M -3 -8 A 4 4 0 1 0 3 -8 M 0 -10.5 V -6.5"/>`
      + '</g>',
    `<rect x="-8" y="14" width="16" height="8" rx="4" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5" pointer-events="none"/>`,
    gimbal('rm-pocket-front-lgimbal', -74, -14, C.lcdEdge, 'left-x', 'left-y'),
    gimbal('rm-pocket-front-rgimbal', 74, -14, C.ledRing, 'right-x', 'right-y'),
    '<g pointer-events="none">'
      + `<rect x="-34" y="-20" width="8" height="32" rx="3" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.25"/>`
      + `<rect x="-92" y="28" width="36" height="8" rx="3" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.25"/>`
      + `<rect x="26" y="-20" width="8" height="32" rx="3" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.25"/>`
      + `<rect x="56" y="28" width="36" height="8" rx="3" fill="${C.part}" stroke="${C.partEdge}" stroke-width="1.25"/>`
      + navBtn(-102, 46, 24, 14, 'SYS')
      + navBtn(-72, 46, 24, 14, 'RTN')
      + navBtn(-102, 66, 22, 14, '< PG')
      + navBtn(-76, 66, 22, 14, 'PG >')
      + navBtn(-48, 66, 26, 14, 'TELE')
      + navBtn(28, 54, 26, 16, 'MDL')
      + `<rect x="66" y="48" width="18" height="32" rx="6" fill="${C.switchFill}" stroke="${C.switchEdge}" stroke-width="1.5"/>`
      + `<line stroke="${C.wheelMark}" stroke-width="1.2" x1="70" y1="56" x2="80" y2="56"/>`
      + `<line stroke="${C.wheelMark}" stroke-width="1.2" x1="70" y1="64" x2="80" y2="64"/>`
      + `<line stroke="${C.wheelMark}" stroke-width="1.2" x1="70" y1="72" x2="80" y2="72"/>`
      + '</g>',
  ].join('');

  const top = [
    `<rect x="-130" y="-36" width="260" height="72" rx="22" fill="${C.shell}" stroke="${C.shellEdge}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`,
    '<g id="rm-pocket-top-antenna" pointer-events="none">'
      + `<rect x="-46" y="-52" width="92" height="12" rx="5" fill="${C.antenna}" stroke="${C.antennaEdge}" stroke-width="1.75" stroke-linejoin="round"/>`
      + `<rect x="-8" y="-42" width="16" height="10" rx="2" fill="${C.antenna}" stroke="${C.antennaEdge}" stroke-width="1.75" stroke-linejoin="round"/>`
      + '</g>',
    '<g id="rm-pocket-top-usbc" pointer-events="none">'
      + `<rect x="-12" y="-14" width="24" height="10" rx="4" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + `<line stroke="${C.lcdEdge}" stroke-width="1.5" stroke-linecap="round" x1="-7" y1="-9" x2="7" y2="-9"/>`
      + '</g>',
    '<g id="rm-pocket-top-dsc" pointer-events="none">'
      + `<circle cx="-34" cy="-9" r="6" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`
      + `<circle cx="-34" cy="-9" r="2.5" fill="${C.partEdge}"/>`
      + '</g>',
    `<circle cx="-104" cy="6" r="12" fill="none" stroke="${C.ledRing}" stroke-width="1.75" opacity="0.85" pointer-events="none"/>`,
    part('sa', 'rm-pocket-top-sa', circle(-104, 6, 9.5), C.switchFill, C.switchEdge, 1.75, [], swText('sa', -104, 6, 'SA')),
    `<rect x="-78" y="-12" width="22" height="32" rx="6" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5" pointer-events="none"/>`,
    part('sb', 'rm-pocket-top-sb', rect(-74, -4, 14, 16, 4), C.switchFill, C.switchEdge, 1.75, [], swText('sb', -67, 4, 'SB')),
    part('se', 'rm-pocket-top-se', rect(-112, -32, 26, 14, 5), C.switchFill, C.switchEdge, 1.75, [], swText('se', -99, -25, 'SE')),
    `<rect x="56" y="-12" width="22" height="32" rx="6" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5" pointer-events="none"/>`,
    part('sc', 'rm-pocket-top-sc', rect(60, -4, 14, 16, 4), C.switchFill, C.switchEdge, 1.75, [], swText('sc', 67, 4, 'SC')),
    `<circle cx="104" cy="6" r="12" fill="none" stroke="${C.ledRing}" stroke-width="1.75" opacity="0.85" pointer-events="none"/>`,
    part('sd', 'rm-pocket-top-sd', circle(104, 6, 9.5), C.switchFill, C.switchEdge, 1.75, [], swText('sd', 104, 6, 'SD')),
    part(
      's1', 'rm-pocket-top-s1', rect(86, -32, 28, 14, 6), C.switchFill, C.switchEdge, 1.75, [],
      `<line stroke="${ink('s1')}" stroke-width="1.2" x1="94" y1="-31" x2="94" y2="-19" pointer-events="none"/>`
      + `<line stroke="${ink('s1')}" stroke-width="1.2" x1="100" y1="-31" x2="100" y2="-19" pointer-events="none"/>`
      + `<line stroke="${ink('s1')}" stroke-width="1.2" x1="106" y1="-31" x2="106" y2="-19" pointer-events="none"/>`,
    ),
    `<ellipse cx="-74" cy="40" rx="14" ry="5" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5" pointer-events="none"/>`,
    `<ellipse cx="74" cy="40" rx="14" ry="5" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5" pointer-events="none"/>`,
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

  const grad = (id: string, stops: [number, string][]) =>
    `<linearGradient id="${id}" x1="0%" y1="0%" x2="0%" y2="100%">`
    + stops.map(([off, colour]) => `<stop offset="${off}%" stop-color="${colour}"/>`).join('')
    + '</linearGradient>';
  const defs = '<defs>'
    + grad('pocket-body', [[0, '#334155'], [55, '#1e293b'], [100, '#0f172a']])
    + grad('pocket-grip', [[0, '#1e293b'], [100, '#090d16']])
    + grad('pocket-lcd', [[0, '#0c4a6e'], [100, '#082f49']])
    + grad('pocket-part', [[0, '#475569'], [100, '#1e293b']])
    + grad('pocket-switch', [[0, '#64748b'], [100, '#334155']])
    + '<filter id="pocket-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
    + '</defs>';

  if (opts.labels === false) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-138 -116 276 212" role="img" style="display:block;width:100%;height:100%">${defs}<g id="view-rm-pocket-front">${front}</g></svg>`;
  }

  const f = callouts(FRONT_CALLOUTS);
  const t = callouts(TOP_CALLOUTS);
  const start = Math.min(f.from, -114) - 14;
  const second = Math.max(f.to, 94) + 22 - Math.min(t.from, -56);
  let end = second + Math.max(t.to, 48) + 12;
  const rest = inputs.filter((i) => !parts.has(i.id));
  const others = rest.map((i) => {
    end += LINE;
    return `<text${click(i.id)} x="0" y="${end - LINE}" text-anchor="middle" dominant-baseline="central" font-size="${FONT}" fill="${opts.highlight?.has(i.id) || i.id === opts.selected ? C.lit : C.text}">${esc([i.label, actionsOf(i)].filter(Boolean).join(': '))}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-HALF_WIDTH} ${start} ${2 * HALF_WIDTH} ${end - start}" role="img" style="width:100%;height:auto;${opts.panel === false ? '' : `background:${C.panel};border-radius:12px;`}font-family:system-ui,sans-serif">`
    + defs
    + `<g id="view-rm-pocket-front">${front}${f.svg}</g>`
    + `<g id="view-rm-pocket-top" transform="translate(0 ${second})">${top}${t.svg}</g>`
    + others
    + '</svg>';
}
