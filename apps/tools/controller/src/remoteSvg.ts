// A VR hand remote on a controller's page: the shapes the game's lessons draw
// (@web/render/xrRemotesDrawing.ts, after Frank's reference drawing), from above and from its
// inner side, each part labelled with its input's actions, clickable like controllerSvg's
// drawing (data-input), lit while hovered, picked or moved.
import type { KnownInput } from '@f-light/core/controllers/db';
import {
  CALLOUT_X, FACE_LETTERS, REMOTE_COLOURS as C, REMOTE_SHAPES, mirrorOf, remotePartOf,
  type RemoteHand, type RemotePart, type RemoteView,
} from '@web/render/xrRemotesDrawing';

/** The hand, when every input of a model is a part of a hand remote (stick, trigger, grip, buttons). */
export function remoteHandOf(modelId: string, inputs: readonly KnownInput[]): RemoteHand | null {
  if (!inputs.length || !inputs.every((i) => remotePartOf(i.id)) || !inputs.some((i) => remotePartOf(i.id) === 'grip')) return null;
  return /left/.test(modelId) ? 'left' : /right/.test(modelId) ? 'right' : null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Rows apart: the top view's middle, then the side view's. */
const ROW = 320;
/** The labels' size, and the room beside the drawing for them (units). */
const FONT = 15, HALF_WIDTH = 300;

/**
 * labelOf: an input's words (its label and actions); highlight: inputs lit; selected: the one
 * picked, outlined.
 */
export function remoteSvg(
  hand: RemoteHand, inputs: readonly KnownInput[], labelOf: (i: KnownInput) => string,
  opts: { highlight?: ReadonlySet<string>; selected?: string } = {},
): string {
  const m = mirrorOf(hand);
  const byPart = new Map<RemotePart, KnownInput[]>();
  for (const i of inputs) {
    const p = remotePartOf(i.id);
    if (p) byPart.set(p, [...(byPart.get(p) ?? []), i]);
  }
  const ids = (p: RemotePart) => (byPart.get(p) ?? []).map((i) => i.id);
  const lit = (p: RemotePart) => ids(p).some((id) => opts.highlight?.has(id));
  const picked = (p: RemotePart) => ids(p).includes(opts.selected ?? '');
  /** A part's fill and edge, its input to pick on click. */
  const part = (p: RemotePart, shape: string, fill = C.part, dashed = false) => {
    const id = ids(p)[0];
    const on = lit(p) || picked(p);
    return `<g${id ? ` data-input="${esc(id)}" style="cursor:pointer"` : ''}>${shape.replace('/>', ` fill="${on ? C.lit : fill}" stroke="${picked(p) ? '#fff' : on ? C.litEdge : C.partEdge}" stroke-width="${picked(p) ? 3 : 1.5}"${dashed ? ' stroke-dasharray="2 2"' : ''}${on ? ' filter="url(#remote-glow)"' : ''}/>`)}</g>`;
  };
  const oval = (o: { cx: number; cy: number; rx: number; ry: number; rot: number }) =>
    `<ellipse cx="${o.cx}" cy="${o.cy}" rx="${o.rx}" ry="${o.ry}" transform="rotate(${o.rot} ${o.cx} ${o.cy})"/>`;
  const circle = (c: { cx: number; cy: number; r: number }) => `<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}"/>`;

  const t = REMOTE_SHAPES.top, s = REMOTE_SHAPES.side;
  const shell = `fill="${C.shell}" stroke="${C.shellEdge}" stroke-width="2"`;
  const strap = `fill="none" stroke="${C.strap}" stroke-width="5" stroke-linecap="round"`;
  const top = [
    `<path d="${t.strap}" ${strap}/>`,
    `<path d="${t.shell}" ${shell}/>`,
    oval(t.face).replace('/>', ` fill="${C.face}" stroke="${C.faceEdge}" stroke-width="2"/>`),
    part('stick', circle(t.stick)),
    `<circle cx="${t.stick.cx}" cy="${t.stick.cy}" r="${t.stick.r - 7}" fill="none" stroke="${C.partEdge}" stroke-width="1.5" pointer-events="none"/>`,
    part('high', circle(t.high)), part('low', circle(t.low)), part('system', circle(t.system)),
    part('thumbrest', oval(t.thumbrest), C.face, true),
  ].join('');
  const side = [
    part('stick', `<rect x="${s.stickStem.x}" y="${s.stickStem.y}" width="${s.stickStem.w}" height="${s.stickStem.h}" rx="3"/>`),
    part('stick', oval(s.stickCap)),
    part('trigger', `<path d="${s.trigger}"/>`),
    `<path d="${s.shell}" ${shell}/>`,
    `<path d="${s.face}" fill="${C.face}" stroke="${C.faceEdge}" stroke-width="2"/>`,
    part('grip', `<path d="${s.grip}"/>`, C.grip),
    `<path d="${s.strap}" ${strap}/>`,
  ].join('');
  // Letters and callouts in the page's own x (never mirrored).
  const letters = (['low', 'high'] as const).map((p) => `<text x="${t[p].cx * m}" y="${t[p].cy + 1}" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="700" fill="${lit(p) ? C.face : C.text}" pointer-events="none">${FACE_LETTERS[hand][p]}</text>`).join('');
  const callouts = (view: RemoteView) => REMOTE_SHAPES[view].callouts.map((c) => {
    const list = byPart.get(c.part);
    if (!list?.length) return '';
    const sd = c.side * m;
    const ax = c.at[0] * m;
    const words = [...new Set(list.map(labelOf))];
    const lines = words.map((w, i) => `<tspan x="${sd * CALLOUT_X}" dy="${i ? FONT + 2 : -(words.length - 1) * (FONT + 2) / 2}">${esc(w)}</tspan>`).join('');
    return `<g data-input="${esc(list[0].id)}" style="cursor:pointer">`
      + `<polyline points="${ax},${c.at[1]} ${sd * (CALLOUT_X - 35)},${c.y} ${sd * (CALLOUT_X - 5)},${c.y}" fill="none" stroke="#64748b" stroke-width="1.25" stroke-dasharray="3 3"/>`
      + `<circle cx="${ax}" cy="${c.at[1]}" r="3" fill="${C.lit}"/>`
      + `<text y="${c.y}" text-anchor="${sd > 0 ? 'start' : 'end'}" dominant-baseline="central" font-size="${FONT}" font-weight="600" fill="${lit(c.part) || picked(c.part) ? C.lit : '#cbd5e1'}">${lines}</text></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-HALF_WIDTH} -125 ${2 * HALF_WIDTH} ${ROW + 305}" role="img" style="width:100%;height:auto;background:#1e293b;border-radius:12px;font-family:system-ui,sans-serif">`
    + '<defs><filter id="remote-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>'
    + `<g transform="scale(${m} 1)">${top}</g>${letters}${callouts('top')}`
    + `<g transform="translate(0 ${ROW})"><g transform="scale(${m} 1)">${side}</g>${callouts('side')}</g>`
    + '</svg>';
}
