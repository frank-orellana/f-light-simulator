// An Xbox-style gamepad as an SVG string, for the controller app and the game's controller setup,
// after Frank's reference drawing (2026-12-22):
// its face, then its bumpers and triggers from the top. Each part is labelled with its input's
// actions, clickable like controllerSvg's drawing (data-input), lit while hovered, picked or
// moved; the sticks lean with the controller's. Which input is which part: core gamepadParts.ts.
import type { KnownInput } from './db.ts';
import type { LiveValue } from './drawing.ts';
import type { GamepadPart } from './gamepadParts.ts';

const C = {
  panel: '#1e293b', shell: 'url(#pad-shell)', shellEdge: '#64748b', detail: '#0f172a', detailEdge: '#475569',
  part: 'url(#pad-part)', trigger: 'url(#pad-trigger)', partEdge: '#94a3b8', mark: '#e2e8f0', cap: '#1e293b',
  lit: '#38bdf8', litEdge: '#bae6fd', text: '#cbd5e1', dim: '#94a3b8', line: '#64748b',
};
/** What the drawing needs of an input. */
type PadInput = Pick<KnownInput, 'id' | 'label'>;
const FACE = 'M -52 -66 C -22 -72, 22 -72, 52 -66 C 85 -60, 108 -36, 118 4 C 128 44, 132 78, 112 92 C 94 104, 72 86, 56 62 C 44 46, 30 42, 0 42 C -30 42, -44 46, -56 62 C -72 86, -94 104, -112 92 C -132 78, -128 44, -118 4 C -108 -36, -85 -60, -52 -66 Z';
const TOP = 'M -116 4 C -118 -20, -98 -34, -60 -34 L 60 -34 C 98 -34, 118 -20, 116 4 C 114 34, 96 52, 68 52 C 42 52, 28 38, 0 38 C -28 38, -42 52, -68 52 C -96 52, -114 34, -116 4 Z';
const TRIGGER = 'M -94 -26 C -94 -52, -78 -72, -56 -72 C -46 -72, -40 -58, -42 -26 Z';
const BUMPER = 'M -112 -6 C -110 -24, -90 -36, -42 -36 L -34 -20 C -72 -20, -94 -12, -106 4 Z';
const LETTERS = [['a', 70, -2, 'A', '#4ade80'], ['b', 90, -22, 'B', '#f87171'], ['x', 50, -22, 'X', '#60a5fa'], ['y', 70, -42, 'Y', '#facc15']] as const;
const ARMS = [['up', 'M -41 18 V 8 H -31 V 18 Z'], ['down', 'M -41 30 V 40 H -31 V 30 Z'], ['left', 'M -41 19 H -52 V 29 H -41 Z'], ['right', 'M -31 19 H -20 V 29 H -31 Z']] as const;

/** A label beside the drawing: its parts (each a line, with its sign), and the line to it: from
 *  the part, by way of via's x, to the label at the height nearest y that is free. */
interface Callout { name: string; parts: [GamepadPart, string][]; side: -1 | 1; at: [number, number]; via?: number; y: number }
const FRONT_CALLOUTS: Callout[] = [
  { name: 'LS', parts: [['left-x', '↔'], ['left-y', '↕'], ['ls', '⊙']], side: -1, at: [-88, -20], y: -40 },
  { name: 'D-pad', parts: [['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→']], side: -1, at: [-55, 24], y: 30 },
  { name: 'View', parts: [['view', '']], side: -1, at: [-22, -8], via: -10, y: 104 },
  { name: 'X', parts: [['x', '']], side: 1, at: [50, -32], via: 82, y: -92 },
  { name: 'Y', parts: [['y', '']], side: 1, at: [80, -42], via: 130, y: -58 },
  { name: 'B', parts: [['b', '']], side: 1, at: [100, -22], y: -22 },
  { name: 'A', parts: [['a', '']], side: 1, at: [80, -2], via: 130, y: 14 },
  { name: 'RS', parts: [['right-x', '↔'], ['right-y', '↕'], ['rs', '⊙']], side: 1, at: [58, 24], via: 128, y: 58 },
  { name: 'Menu', parts: [['menu', '']], side: 1, at: [22, -8], via: 10, y: 104 },
];
const TOP_CALLOUTS: Callout[] = [
  { name: 'LT', parts: [['lt', '']], side: -1, at: [-68, -64], via: -128, y: -80 },
  { name: 'LB', parts: [['lb', '']], side: -1, at: [-104, -14], y: -14 },
  { name: 'RT', parts: [['rt', '']], side: 1, at: [68, -64], via: 128, y: -80 },
  { name: 'RB', parts: [['rb', '']], side: 1, at: [104, -14], y: -14 },
];
/** Where labels start from the middle, the drawing's half width, the text's size and line, and
 *  how many characters fit a line. */
const LABEL_X = 148, HALF_WIDTH = 300, FONT = 15, LINE = 18, FITS = 18;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Words in lines of at most FITS characters. */
function wrap(text: string): string[] {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= FITS) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}

/**
 * parts: each input's part (gamepadParts). actionsOf: what an input does, in words, '' for
 * nothing. highlight: inputs lit; selected: the one picked; live: where each stick is (-1..1).
 * Inputs that are no part of an Xbox-style pad are listed under the drawing. labels: false draws
 * its face alone. lit: the colour of what is lit. dpad: the d-pad's name. panel: false leaves out
 * the background.
 */
export function gamepadSvg<T extends PadInput>(
  inputs: readonly T[], parts: ReadonlyMap<string, GamepadPart>, actionsOf: (i: T) => string,
  opts: {
    highlight?: ReadonlySet<string>; selected?: string; live?: ReadonlyMap<string, LiveValue>;
    labels?: boolean; lit?: string; dpad?: string; panel?: boolean;
  } = {},
): string {
  const byPart = new Map<GamepadPart, T[]>();
  for (const i of inputs) {
    const p = parts.get(i.id);
    if (p) byPart.set(p, [...(byPart.get(p) ?? []), i]);
  }
  const litColour = opts.lit ?? C.lit;
  const of = (p: GamepadPart) => byPart.get(p) ?? [];
  const lit = (p: GamepadPart) => of(p).some((i) => opts.highlight?.has(i.id));
  const picked = (p: GamepadPart) => of(p).some((i) => i.id === opts.selected);
  const click = (id: string | undefined) => (id ? ` data-input="${esc(id)}" style="cursor:pointer"` : '');
  const tip = (list: readonly T[]) => (list.length ? `<title>${esc(list.map((i) => i.label).join(', '))}</title>` : '');
  /** A part's shape with its fill, clickable; faded when the controller has no input for it. */
  const part = (p: GamepadPart, shape: string, fill: string = C.part, also: GamepadPart[] = []) => {
    const all = [p, ...also];
    const list = all.flatMap(of);
    const on = all.some(lit), sel = all.some(picked);
    return `<g${click(list[0]?.id)}${list.length ? '' : ' opacity=".4"'}>${tip(list)}`
      + shape.replace('/>', ` fill="${on || sel ? litColour : fill}" stroke="${sel ? '#fff' : on ? opts.lit ?? C.litEdge : C.partEdge}" stroke-width="${sel ? 2.5 : 1.5}"${on ? ' filter="url(#pad-glow)"' : ''}/>`) + '</g>';
  };
  const circle = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const value = (p: GamepadPart) => {
    const v = of(p).map((i) => opts.live?.get(i.id)).find((x) => typeof x === 'number');
    return typeof v === 'number' ? Math.max(-1, Math.min(1, v)) : 0;
  };
  const stick = (x: number, y: number, h: GamepadPart, v: GamepadPart, press: GamepadPart) =>
    part(h, circle(x, y, 20), C.part, [v])
    + `<g transform="translate(${(value(h) * 8).toFixed(1)} ${(value(v) * 8).toFixed(1)})"><circle cx="${x}" cy="${y}" r="14" fill="none" stroke="${C.partEdge}" stroke-width="1.25" pointer-events="none"/>`
    + part(press, circle(x, y, 8), C.cap) + '</g>';
  const mark = (d: string) => `<path d="${d}" fill="none" stroke="${C.mark}" stroke-width="1.25" stroke-linecap="round" pointer-events="none"/>`;

  const front = [
    `<path d="${FACE}" fill="${C.shell}" stroke="${C.shellEdge}" stroke-width="2"/>`,
    part('guide', circle(0, -46, 13)), mark('M -6 -52 L 6 -40 M 6 -52 L -6 -40'),
    part('view', circle(-22, -16, 7.5)), mark('M -25.5 -19 h 4.5 v 4 h -4.5 z M -23 -17 h 4.5 v 4 h -4.5 z'),
    part('menu', circle(22, -16, 7.5)), mark('M 18.5 -18.5 H 25.5 M 18.5 -16 H 25.5 M 18.5 -13.5 H 25.5'),
    stick(-68, -20, 'left-x', 'left-y', 'ls'), stick(38, 24, 'right-x', 'right-y', 'rs'),
    `<circle cx="-36" cy="24" r="19" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`,
    ...ARMS.map(([p, d]) => part(p, `<path d="${d}"/>`)),
    ...LETTERS.map(([p, x, y, letter, colour]) => part(p, circle(x, y, 10.5))
      + `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="800" fill="${lit(p) || picked(p) ? C.detail : colour}" pointer-events="none">${letter}</text>`),
  ].join('');
  const mirrored = (shape: string) => `<g transform="scale(-1 1)">${shape}</g>`;
  const path = (d: string) => `<path d="${d}"/>`;
  const top = [
    part('lt', path(TRIGGER), C.trigger), mirrored(part('rt', path(TRIGGER), C.trigger)),
    `<path d="${TOP}" fill="${C.shell}" stroke="${C.shellEdge}" stroke-width="2"/>`,
    `<rect x="-11" y="-34" width="22" height="8" rx="3" fill="${C.detail}" stroke="${C.detailEdge}" stroke-width="1.5"/>`,
    part('lb', path(BUMPER)), mirrored(part('rb', path(BUMPER))),
  ].join('');

  /** The labels of one view and how far they reach down and up; each side from the top, clear of
   *  the one above. */
  function callouts(list: Callout[]) {
    let svg = '', from = Infinity, to = -Infinity;
    for (const side of [-1, 1] as const) {
      let free = -Infinity;
      for (const c of list) {
        if (c.side !== side) continue;
        const has = c.parts.filter(([p]) => of(p).length);
        if (!has.length) continue;
        const lines = has.flatMap(([p, sign]) => {
          const does = [...new Set(of(p).map(actionsOf).filter(Boolean))].join(', ');
          if (!does && c.parts.length > 1) return [];
          return wrap([sign, does || '–'].filter(Boolean).join(' ')).map((text) => ({ text, p, none: !does }));
        });
        const title = lines.length ? [] : [{ text: '–', p: has[0][0], none: true }];
        const rows = [...lines, ...title];
        const height = (rows.length + 1) * LINE;
        const y0 = Math.max(free, c.y - LINE / 2);
        free = y0 + height + 14;
        from = Math.min(from, y0); to = Math.max(to, y0 + height);
        const y = y0 + LINE / 2, x = side * LABEL_X;
        const bend = c.via ?? c.at[0] + side * 24;
        svg += `<g${click(of(has[0][0])[0].id)}><polyline points="${c.at.join(',')} ${bend},${y} ${side * (LABEL_X - 5)},${y}" fill="none" stroke="${C.line}" stroke-width="1.25" stroke-dasharray="3 3"/>`
          + `<circle cx="${c.at[0]}" cy="${c.at[1]}" r="3" fill="${C.lit}"/>`
          + `<text x="${x}" y="${y}" text-anchor="${side > 0 ? 'start' : 'end'}" dominant-baseline="central" font-size="${FONT}" font-weight="700" fill="${has.some(([p]) => lit(p) || picked(p)) ? C.lit : C.mark}">${esc(c.name === 'D-pad' ? opts.dpad ?? c.name : c.name)}</text></g>`
          + rows.map((r, i) => `<text${click(of(r.p)[0].id)} x="${x}" y="${y + (i + 1) * LINE}" text-anchor="${side > 0 ? 'start' : 'end'}" dominant-baseline="central" font-size="${FONT}" fill="${lit(r.p) || picked(r.p) ? C.lit : r.none ? C.dim : C.text}">${esc(r.text)}</text>`).join('');
      }
    }
    return { svg, from, to };
  }
  const gradient = (id: string, stops: string[]) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map((s, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${s}"/>`).join('')}</linearGradient>`;
  const defs = `<defs>${gradient('pad-shell', ['#334155', '#1e293b', '#0f172a'])}${gradient('pad-part', ['#475569', '#1e293b'])}${gradient('pad-trigger', ['#64748b', '#334155'])}`
    + '<filter id="pad-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>';
  if (opts.labels === false) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-130 -76 260 178" role="img" style="display:block;width:100%;height:100%">${defs}${front}</svg>`;
  const f = callouts(FRONT_CALLOUTS), t = callouts(TOP_CALLOUTS);
  const start = Math.min(f.from, -72) - 14;
  const second = Math.max(f.to, 104) + 22 - Math.min(t.from, -74);
  let end = second + Math.max(t.to, 56) + 12;
  // What an Xbox-style pad does not have (a share button, a paddle).
  const rest = inputs.filter((i) => !parts.has(i.id));
  const others = rest.map((i) => {
    end += LINE;
    return `<text${click(i.id)} x="0" y="${end - LINE}" text-anchor="middle" dominant-baseline="central" font-size="${FONT}" fill="${opts.highlight?.has(i.id) || i.id === opts.selected ? C.lit : C.text}">${esc([i.label, actionsOf(i)].filter(Boolean).join(': '))}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-HALF_WIDTH} ${start} ${2 * HALF_WIDTH} ${end - start}" role="img" style="width:100%;height:auto;${opts.panel === false ? '' : `background:${C.panel};border-radius:12px;`}font-family:system-ui,sans-serif">`
    + defs
    + `<g>${front}${f.svg}</g><g transform="translate(0 ${second})">${top}${t.svg}</g>${others}</svg>`;
}
