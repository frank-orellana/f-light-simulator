// A Thrustmaster T.Flight HOTAS One as an SVG string, for the controller app and the game's
// controller setup, after Frank's reference drawing (tflight-hotas-one-v3, 2026-12-24): four
// views, the throttle from its thumb side and its front, the stick from behind and from its left.
// Like gamepadSvg.ts, each part is labelled with its input's actions, clickable (data-input), lit
// while hovered, picked or moved; the stick leans, the throttle lever moves, the hat points and
// the rocker tips with the controller's. Which input is which part: core hotasParts.ts.
import type { KnownInput } from './db.ts';
import type { LiveValue } from './drawing.ts';
import type { HotasPart } from './hotasParts.ts';

const C = {
  panel: '#1e293b', panelEdge: '#334155', shell: 'url(#hotas-shell)', shellEdge: '#64748b', base: 'url(#hotas-base)',
  baseEdge: '#475569', detail: '#0f172a', detailEdge: '#475569', part: 'url(#hotas-part)', trigger: 'url(#hotas-trigger)',
  partEdge: '#94a3b8', mark: '#e2e8f0', lit: '#38bdf8', litEdge: '#bae6fd', text: '#cbd5e1', dim: '#94a3b8', line: '#64748b',
  guide: '#38bdf8', title: '#f8fafc',
};
/** What the drawing needs of an input. */
type PadInput = Pick<KnownInput, 'id' | 'label'>;
export type HotasView = 'throttleThumb' | 'stickRear' | 'throttleFront' | 'stickSide';

/** A label beside a view: its parts (each a line, with its sign), and the line to it: from the
 *  part, by way of via's x, to the label at the height nearest y that is free. A label with no
 *  name is its lines alone. */
interface Callout { name: string; parts: [HotasPart, string][]; side: -1 | 1; at: [number, number]; via?: number; y: number }
const CALLOUTS: Record<HotasView, Callout[]> = {
  throttleThumb: [
    { name: '', parts: [['throttle', '↕']], side: -1, at: [-8, -85], via: -8, y: -112 },
    { name: 'Y (8)', parts: [['y', '']], side: -1, at: [-28, 14], y: 14 },
    { name: 'Prev (13)', parts: [['prev', '']], side: -1, at: [-67, 112], via: -67, y: 146 },
    { name: 'X (5)', parts: [['x', '']], side: 1, at: [42, -48], via: 122, y: -58 },
    { name: 'A (6)', parts: [['a', '']], side: 1, at: [56, -22], y: -22 },
    { name: 'B (7)', parts: [['b', '']], side: 1, at: [52, 6], via: 122, y: 14 },
    { name: 'B5 (15)', parts: [['b5', '']], side: 1, at: [-30, 76], via: 122, y: 76 },
    { name: 'Next (14)', parts: [['next', '']], side: 1, at: [-11, 112], via: -11, y: 146 },
  ],
  stickRear: [
    { name: 'POV', parts: [['hat', '']], side: -1, at: [-51, -74], y: -74 },
    { name: 'View (11)', parts: [['view', '']], side: -1, at: [-53, 99], y: 99 },
    { name: '', parts: [['roll', '↔']], side: 1, at: [28, -122], y: -122 },
    { name: 'F2 (2)', parts: [['f2', '']], side: 1, at: [11, -84], via: 114, y: -84 },
    { name: 'B2 (4)', parts: [['b2', '']], side: 1, at: [42, -66], via: 114, y: -48 },
    { name: '', parts: [['twist', '↻']], side: 1, at: [48, 54], via: 114, y: 34 },
    { name: 'Menu (12)', parts: [['menu', '']], side: 1, at: [53, 99], y: 99 },
    { name: 'Xbox', parts: [['guide', '']], side: 1, at: [0, 113], via: 0, y: 150 },
  ],
  throttleFront: [
    { name: 'B3 (9)', parts: [['b3', '']], side: -1, at: [-74, -45], y: -45 },
    { name: 'B4 (10)', parts: [['b4', '']], side: -1, at: [-74, -15], y: -15 },
    { name: '', parts: [['rocker', '↔']], side: 1, at: [80, -40], y: -40 },
  ],
  stickSide: [
    { name: 'B1 (3)', parts: [['b1', '']], side: -1, at: [-52, -68], y: -68 },
    { name: 'F1 (1)', parts: [['trigger', '']], side: -1, at: [-68, -28], y: -28 },
    { name: '', parts: [['pitch', '↕']], side: 1, at: [42, -124], y: -124 },
  ],
};
/** The views in the order they are drawn: by row, the throttle on the left and the stick on the
 *  right; or one under the other, the throttle's first. */
const VIEWS: Record<1 | 2, HotasView[]> = {
  1: ['throttleThumb', 'throttleFront', 'stickRear', 'stickSide'], 2: ['throttleThumb', 'stickRear', 'throttleFront', 'stickSide'],
};
/** The text's size and line, and how many characters fit a line: two views to a row are drawn
 *  small, so their text is larger in them. */
const TEXT = { 1: { font: 20, line: 24, fits: 13 }, 2: { font: 30, line: 33, fits: 11 } } as const;
/** Where labels start from a view's middle, a view's width with labels and without, the gap
 *  between views, and what a view's shapes reach up and down to. */
const LABEL_X = 158, WIDTH = 680, BARE_WIDTH = 304, GAP = 16, TOP = -130, BOTTOM = 132;
const LETTERS = { x: '#60a5fa', a: '#4ade80', b: '#f87171', y: '#facc15' } as const;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Words in lines of at most `fits` characters. */
function wrap(text: string, fits: number): string[] {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= fits) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}

/**
 * parts: each input's part (hotasParts). actionsOf: what an input does, in words, '' for nothing.
 * highlight: inputs lit; selected: the one picked; live: where each control is, as drawing.ts
 * reads it (a stick -1..1, the throttle 0..1, the hat its x and y, y down). Inputs that are no
 * part of it are listed under the drawing. columns: views to a row, 2 unless it is drawn narrow.
 * bare: these views alone, side by side, with no labels. lit: the colour of what is lit.
 * titles: each view's name. panel: false leaves out the views' backgrounds.
 */
export function hotasSvg<T extends PadInput>(
  inputs: readonly T[], parts: ReadonlyMap<string, HotasPart>, actionsOf: (i: T) => string,
  opts: {
    highlight?: ReadonlySet<string>; selected?: string; live?: ReadonlyMap<string, LiveValue>;
    columns?: 1 | 2; bare?: readonly HotasView[]; lit?: string; titles?: Partial<Record<HotasView, string>>; panel?: boolean;
  } = {},
): string {
  const columns = opts.columns ?? 2;
  const { font: FONT, line: LINE, fits } = TEXT[columns];
  const byPart = new Map<HotasPart, T[]>();
  for (const i of inputs) {
    const p = parts.get(i.id);
    if (p) byPart.set(p, [...(byPart.get(p) ?? []), i]);
  }
  const litColour = opts.lit ?? C.lit;
  const of = (p: HotasPart) => byPart.get(p) ?? [];
  const lit = (p: HotasPart) => of(p).some((i) => opts.highlight?.has(i.id));
  const picked = (p: HotasPart) => of(p).some((i) => i.id === opts.selected);
  const click = (id: string | undefined) => (id ? ` data-input="${esc(id)}" style="cursor:pointer"` : '');
  const tip = (list: readonly T[]) => (list.length ? `<title>${esc(list.map((i) => i.label).join(', '))}</title>` : '');
  const liveOf = (p: HotasPart) => of(p).map((i) => opts.live?.get(i.id)).find((x) => x !== undefined);
  const value = (p: HotasPart, rest = 0) => {
    const v = liveOf(p);
    return typeof v === 'number' ? Math.max(-1, Math.min(1, v)) : rest;
  };
  const hat = liveOf('hat');
  const hatAt = typeof hat === 'object' ? hat : { x: 0, y: 0 };
  const hatPushed = !!(hatAt.x || hatAt.y);
  /**
   * A part's shape, clickable; faded when the controller has no input for it. on: one way of
   * a part (a hat's arm, a rocker's side), lit by itself, not with the rest of the part. frame: a big part (the lever, the stick) keeps its
   * fill when lit, and only its edge glows.
   */
  const part = (p: HotasPart, shape: string, fill: string = C.part, how: { on?: boolean; frame?: boolean } = {}) => {
    const list = of(p);
    const on = how.on ?? lit(p), sel = picked(p);
    const filled = (on || sel) && !how.frame ? litColour : fill;
    const edge = sel ? '#fff' : on ? opts.lit ?? C.litEdge : how.frame ? C.shellEdge : C.partEdge;
    return `<g${click(list[0]?.id)}${list.length ? '' : ' opacity=".4"'}>${tip(list)}`
      + shape.replace('/>', ` fill="${filled}" stroke="${edge}" stroke-width="${sel ? 2.5 : how.frame ? 2 : 1.5}"${on ? ' filter="url(#hotas-glow)"' : ''}/>`) + '</g>';
  };
  const path = (d: string) => `<path d="${d}"/>`;
  const circle = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const rect = (x: number, y: number, w: number, h: number, r: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
  const plain = (shape: string, fill: string, edge: string, width = 1.5) =>
    shape.replace('/>', ` fill="${fill}" stroke="${edge}" stroke-width="${width}" pointer-events="none"/>`);
  const detail = (shape: string) => plain(shape, C.detail, C.detailEdge);
  const base = (d: string) => plain(path(d), C.base, C.baseEdge, 2);
  const shell = (d: string) => plain(path(d), C.shell, C.shellEdge, 2);
  /** Words on a part; dark when the part is lit. */
  const word = (p: HotasPart, x: number, y: number, text: string, colour: string = C.mark, size = 10.5, on = lit(p)) =>
    `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="${size}" font-weight="800" fill="${on || picked(p) ? C.detail : colour}" pointer-events="none">${esc(text)}</text>`;
  /** The arc of an axis with its two arrowheads: bright while that axis is lit. */
  const guide = (p: HotasPart, d: string, heads: string[]) => {
    const colour = lit(p) || picked(p) ? litColour : C.guide;
    return `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${lit(p) ? 3 : 2}" stroke-dasharray="5 3" opacity=".85" pointer-events="none"/>`
      + heads.map((h) => `<polygon points="${h}" fill="${colour}" opacity=".9" pointer-events="none"/>`).join('');
  };
  const button = (p: HotasPart, x: number, y: number, r: number, text: string, colour?: string) =>
    part(p, circle(x, y, r)) + word(p, x, y, text, colour);
  const mark = (d: string, width = 1.3) => `<path d="${d}" fill="none" stroke="${C.mark}" stroke-width="${width}" stroke-linecap="round" pointer-events="none"/>`;
  /** What leans with a control: turned by deg about (x, y). */
  const turned = (deg: number, x: number, y: number, inner: string) => `<g transform="rotate(${deg.toFixed(1)} ${x} ${y})">${inner}</g>`;
  const hatArms = (cx: number, cy: number) => {
    const arm = (way: boolean, d: string) => part('hat', path(d), C.part, { on: way });
    return detail(circle(cx, cy, 17))
      + arm(hatAt.y < 0, `M ${cx - 5} ${cy - 5} L ${cx} ${cy - 15} L ${cx + 5} ${cy - 5} Z`)
      + arm(hatAt.y > 0, `M ${cx - 5} ${cy + 5} L ${cx} ${cy + 15} L ${cx + 5} ${cy + 5} Z`)
      + arm(hatAt.x < 0, `M ${cx - 5} ${cy - 5} L ${cx - 15} ${cy} L ${cx - 5} ${cy + 5} Z`)
      + arm(hatAt.x > 0, `M ${cx + 5} ${cy - 5} L ${cx + 15} ${cy} L ${cx + 5} ${cy + 5} Z`)
      + part('hat', circle(cx, cy, 6), C.part, { on: lit('hat') && !hatPushed });
  };
  /** Pushed to a side, only that side is lit; in the middle (its row pointed at), both. */
  const rocker = value('rocker'), rocked = Math.abs(rocker) > 0.25;

  const views: Record<HotasView, string> = {
    throttleThumb: [
      base('M -126 68 L 116 68 C 128 68, 134 78, 134 92 L 134 114 C 134 124, 126 130, 114 130 L -126 130 C -138 130, -144 122, -144 110 L -144 86 C -144 74, -136 68, -126 68 Z'),
      guide('throttle', 'M -92 -68 A 145 145 0 0 1 78 -68', ['-99,-63 -85,-72 -88,-59', '85,-63 71,-72 74,-59']),
      turned((value('throttle', 0.5) - 0.5) * 24, -11, 72, [
        detail(path('M -38 72 L -20 -6 L 26 -6 L 16 72 Z')),
        part('throttle', path('M -78 -30 C -82 -58, -56 -82, -8 -82 L 42 -82 C 74 -82, 86 -64, 80 -36 L 68 8 C 62 28, 44 36, 18 36 L -48 36 C -68 36, -74 22, -78 -30 Z'), C.shell, { frame: true }),
        mark('M -52 -60 L 52 -60', 1.5),
        button('x', 30, -48, 11.5, 'X', LETTERS.x), button('a', 44, -22, 11.5, 'A', LETTERS.a),
        button('b', 40, 6, 11.5, 'B', LETTERS.b), button('y', -16, 14, 11.5, 'Y', LETTERS.y),
      ].join('')),
      part('prev', rect(-86, 92, 38, 20, 6)) + word('prev', -67, 102, 'PREV', C.mark, 9.5),
      part('next', rect(-30, 92, 38, 20, 6)) + word('next', -11, 102, 'NEXT', C.mark, 9.5),
      button('b5', -39, 76, 9.5, 'B5'),
    ].join(''),
    stickRear: [
      base('M -124 68 L 124 68 C 136 68, 144 78, 144 92 L 144 114 C 144 124, 136 130, 124 130 L -124 130 C -136 130, -144 124, -144 114 L -144 92 C -144 78, -136 68, -124 68 Z'),
      guide('roll', 'M -68 -108 A 96 76 0 0 1 68 -108', ['-75,-103 -61,-113 -64,-99', '75,-103 61,-113 64,-99']),
      detail('<ellipse cx="0" cy="68" rx="46" ry="12"/>'),
      guide('twist', 'M -56 52 A 60 18 0 0 0 56 52', ['-61,48 -50,58 -52,46', '61,48 50,58 52,46']),
      turned(value('roll') * 10, 0, 66, [
        part('b1', '<rect x="46" y="-68" width="16" height="22" rx="6" stroke-dasharray="3 2"/>') + word('b1', 54, -57, 'B1', C.mark, 9),
        part('roll', path('M -32 66 C -34 32, -38 -6, -54 -44 C -62 -74, -44 -102, 0 -102 C 44 -102, 62 -74, 54 -44 C 38 -6, 34 32, 32 66 Z'), C.shell, { frame: true, on: lit('roll') || lit('twist') }), // twisting turns all of it
        detail(path('M -42 -16 C -58 -6, -58 18, -36 26 L -34 -14 Z')),
        hatArms(-34, -74),
        part('f2', rect(-11, -92, 22, 34, 7)) + word('f2', 0, -75, 'F2'),
        part('b2', path('M 24 -88 L 40 -76 C 44 -72, 42 -64, 34 -52 L 20 -58 C 18 -68, 20 -80, 24 -88 Z')) + word('b2', 31, -70, 'B2'),
      ].join('')),
      part('view', circle(-42, 99, 11)), mark('M -47 94.5 h 5.5 v 5 h -5.5 z M -43.5 97.5 h 5.5 v 5 h -5.5 z', 1.2),
      part('guide', circle(0, 99, 14)), mark('M -6 93 L 6 105 M 6 93 L -6 105', 1.8),
      part('menu', circle(42, 99, 11)), mark('M 37.5 95.5 H 46.5 M 37.5 99 H 46.5 M 37.5 102.5 H 46.5', 1.4),
    ].join(''),
    throttleFront: [
      base('M -118 68 L 118 68 C 130 68, 136 78, 136 92 L 136 114 C 136 124, 128 130, 116 130 L -116 130 C -128 130, -136 124, -136 114 L -136 92 C -136 78, -130 68, -118 68 Z'),
      detail(rect(-34, 24, 68, 46, 6)),
      shell('M -94 -54 C -94 -78, -68 -90, 0 -90 C 68 -90, 94 -78, 94 -54 L 84 18 C 80 38, 62 46, 0 46 C -62 46, -80 38, -84 18 Z'),
      detail(rect(-28, -56, 112, 32, 10)),
      // Seen from the front, the rocker's right side is on the left.
      part('rocker', path('M -24 -52 H 26 V -28 H -24 Z'), C.part, { on: rocked ? rocker > 0 : lit('rocker') }) + word('rocker', 1, -40, 'R ›', C.mark, 10.5, rocked ? rocker > 0 : lit('rocker')),
      part('rocker', path('M 30 -52 H 80 V -28 H 30 Z'), C.part, { on: rocked ? rocker < 0 : lit('rocker') }) + word('rocker', 55, -40, '‹ L', C.mark, 10.5, rocked ? rocker < 0 : lit('rocker')),
      part('b3', rect(-74, -56, 36, 22, 7)) + word('b3', -56, -45, 'B3'),
      part('b4', rect(-74, -26, 36, 22, 7)) + word('b4', -56, -15, 'B4'),
    ].join(''),
    stickSide: [
      base('M -120 68 L 120 68 C 132 68, 138 78, 138 92 L 138 114 C 138 124, 130 130, 118 130 L -118 130 C -130 130, -138 124, -138 114 L -138 92 C -138 78, -132 68, -120 68 Z'),
      guide('pitch', 'M -72 -110 A 118 96 0 0 1 72 -110', ['-79,-105 -65,-115 -68,-101', '79,-105 65,-115 68,-101']),
      detail(path('M -42 68 C -40 50, -32 46, 0 46 C 32 46, 40 50, 42 68 Z')),
      // Back (a browser's +1) leans it towards the palm rest, on the right.
      turned(value('pitch') * 10, 0, 52, [
        part('trigger', path('M -38 -56 C -68 -50, -76 -24, -62 -4 C -54 6, -38 -2, -32 -16 Z'), C.trigger),
        part('b1', rect(-52, -76, 18, 16, 5)) + word('b1', -43, -68, 'B1', C.mark, 9),
        part('pitch', path('M 26 52 C 26 16, 24 -18, 36 -56 C 42 -78, 28 -96, -4 -96 C -34 -96, -48 -78, -44 -54 C -38 -24, -34 12, -32 52 Z'), C.shell, { frame: true }),
        detail(path('M 26 24 L 52 38 C 56 44, 50 52, 38 52 L 26 52 Z')),
        part('hat', rect(-8, -108, 16, 12, 3), C.part, { on: hatPushed || lit('hat') }),
        part('hat', '<ellipse cx="0" cy="-108" rx="17" ry="4.5"/>', C.part, { on: hatPushed || lit('hat') }),
        button('b2', 20, -68, 10, 'B2'),
      ].join('')),
    ].join(''),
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
        const rows = has.flatMap(([p, sign]) => {
          const does = [...new Set(of(p).map(actionsOf).filter(Boolean))].join(', ');
          if (!does && c.name) return []; // said beside its name
          return wrap([sign, does || '–'].filter(Boolean).join(' '), fits).map((text) => ({ text, p, none: !does }));
        });
        const named = c.name ? 1 : 0;
        const height = (rows.length + named) * LINE;
        const y0 = Math.max(free, c.y - LINE / 2);
        free = y0 + height + 8;
        from = Math.min(from, y0); to = Math.max(to, y0 + height);
        const y = y0 + LINE / 2, x = side * LABEL_X, anchor = side > 0 ? 'start' : 'end';
        const bend = c.via ?? c.at[0] + side * 24;
        const on = has.some(([p]) => lit(p) || picked(p));
        svg += `<g${click(of(has[0][0])[0].id)}><polyline points="${c.at.join(',')} ${bend},${y} ${side * (LABEL_X - 5)},${y}" fill="none" stroke="${C.line}" stroke-width="1.25" stroke-dasharray="3 3"/>`
          + `<circle cx="${c.at[0]}" cy="${c.at[1]}" r="3" fill="${C.lit}"/>`
          + (named ? `<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="central" font-size="${FONT}" font-weight="700" fill="${on ? C.lit : C.mark}">${esc(c.name)}${rows.length ? '' : `<tspan font-weight="400" fill="${C.dim}"> –</tspan>`}</text>` : '')
          + '</g>'
          + rows.map((r, i) => `<text${click(of(r.p)[0].id)} x="${x}" y="${y + (i + named) * LINE}" text-anchor="${anchor}" dominant-baseline="central" font-size="${fitted(r.text)}" fill="${lit(r.p) || picked(r.p) ? C.lit : r.none ? C.dim : C.text}">${esc(r.text)}</text>`).join('');
      }
    }
    return { svg, from, to };
  }

  const gradient = (id: string, stops: string[]) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map((s, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${s}"/>`).join('')}</linearGradient>`;
  const defs = `<defs>${gradient('hotas-shell', ['#334155', '#1e293b', '#0f172a'])}${gradient('hotas-base', ['#1e293b', '#0b1120'])}`
    + `${gradient('hotas-part', ['#475569', '#1e293b'])}${gradient('hotas-trigger', ['#64748b', '#334155'])}`
    + '<filter id="hotas-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>';

  const labels = !opts.bare;
  const shown = opts.bare ?? VIEWS[columns], perRow = opts.bare?.length ?? columns, viewWidth = labels ? WIDTH : BARE_WIDTH;
  const titled = !!opts.titles && Object.values(opts.titles).some(Boolean);
  const titleHeight = titled ? FONT + 14 : 0;
  let body = '', y = 0;
  for (let first = 0; first < shown.length; first += perRow) {
    const row = shown.slice(first, first + perRow);
    const cells = row.map((v) => {
      const c = labels ? callouts(CALLOUTS[v]) : { svg: '', from: Infinity, to: -Infinity };
      const top = Math.min(TOP, c.from) - 16 - titleHeight, bottom = Math.max(BOTTOM, c.to) + 16;
      return { v, c, top, bottom };
    });
    const height = Math.max(...cells.map((c) => c.bottom - c.top));
    cells.forEach(({ v, c, top }, col) => {
      const x = viewWidth / 2 + col * (viewWidth + GAP);
      const title = opts.titles?.[v];
      body += `<g transform="translate(${x} ${y - top})">`
        + (labels ? `<rect x="${-WIDTH / 2}" y="${top}" width="${WIDTH}" height="${height}" rx="16" fill="${opts.panel === false ? 'none' : C.panel}" stroke="${C.panelEdge}" stroke-width="1.5"/>` : '')
        + (title ? `<text x="${-viewWidth / 2 + 20}" y="${top + FONT + 10}" font-size="${FONT}" font-weight="700" fill="${C.title}">${esc(title)}</text>` : '')
        + views[v] + c.svg + '</g>';
    });
    y += height + GAP;
  }
  const width = perRow * (viewWidth + GAP) - GAP;
  let end = y - GAP;
  // What a HOTAS One does not have, or the drawing does not know.
  const rest = labels ? inputs.filter((i) => !parts.has(i.id)) : [];
  const others = rest.map((i) => {
    end += LINE;
    return `<text${click(i.id)} x="${width / 2}" y="${end - LINE / 2 + 6}" text-anchor="middle" dominant-baseline="central" font-size="${FONT}" fill="${opts.highlight?.has(i.id) || i.id === opts.selected ? C.lit : C.text}">${esc([i.label, actionsOf(i)].filter(Boolean).join(': '))}</text>`;
  }).join('');
  if (rest.length) end += 12;
  const size = labels ? 'width:100%;height:auto;' : 'display:block;width:100%;height:100%;';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${end}" role="img" style="${size}font-family:system-ui,sans-serif">`
    + defs + body + others + '</svg>';
}
