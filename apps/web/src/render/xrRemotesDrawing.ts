// The Quest's hand remotes drawn as the player knows them (after Frank's reference drawing,
// 2026-12-21): each seen from above (stick, face buttons, Menu, thumb rest) and from its inner
// side (trigger, grip). The lesson card in VR (xrPanels.ts) lights what a step asks for, with
// an arrow moving the way to push; the controller manager (apps/tools/game-controllers) draws the
// same shapes with what each input does. One set of shapes for both (docs/TRAINING.md,
// "Your controller").
import type { VrRemoteCue } from './xrPanels';

/** A part of a remote: low and high are the face buttons (X and Y on the left, A and B on the right). */
export type RemotePart = 'stick' | 'low' | 'high' | 'system' | 'thumbrest' | 'trigger' | 'grip';
export type RemoteHand = 'left' | 'right';
export type RemoteView = 'top' | 'side';

interface Circle { cx: number; cy: number; r: number }
interface Oval { cx: number; cy: number; rx: number; ry: number; /** degrees */ rot: number }
/** A label beside the drawing: a line from the part out to x = side * CALLOUT_X, at height y. */
export interface RemoteCallout { part: RemotePart; at: [number, number]; side: -1 | 1; y: number }

/**
 * The left remote, units of about a millimetre with the middle of the drawing at 0, y down;
 * the right remote is the same mirrored (x to -x). SVG path data, for a canvas's Path2D or an
 * <svg>.
 */
export const REMOTE_SHAPES = {
  top: {
    box: { x: -80, y: -100, w: 160, h: 275 },
    strap: 'M -25 135 C -45 165, 10 175, 15 145',
    shell: 'M -62 -25 C -75 30, -55 110, -25 140 C -5 155, 25 145, 35 120 C 50 85, 58 25, 65 -20 Z',
    face: { cx: 0, cy: -35, rx: 76, ry: 62, rot: -8 } as Oval,
    stick: { cx: -28, cy: -42, r: 24 } as Circle,
    high: { cx: 26, cy: -58, r: 14 } as Circle,
    low: { cx: 38, cy: -22, r: 14 } as Circle,
    system: { cx: -18, cy: 2, r: 10 } as Circle,
    thumbrest: { cx: 12, cy: 8, rx: 14, ry: 10, rot: -15 } as Oval,
    callouts: [
      { part: 'stick', at: [-52, -42], side: -1, y: -85 },
      { part: 'system', at: [-28, 2], side: -1, y: 25 },
      { part: 'high', at: [40, -58], side: 1, y: -85 },
      { part: 'low', at: [52, -22], side: 1, y: -22 },
      { part: 'thumbrest', at: [22, 14], side: 1, y: 45 },
    ] as RemoteCallout[],
  },
  side: {
    box: { x: -90, y: -118, w: 180, h: 290 },
    stickStem: { x: -22, y: -108, w: 14, h: 16 },
    stickCap: { cx: -15, cy: -108, rx: 18, ry: 5, rot: 0 } as Oval,
    trigger: 'M 48 -60 C 78 -50, 82 -20, 62 -4 C 50 5, 36 -6, 32 -22 Z',
    shell: 'M -52 -78 C -45 -45, -52 10, -78 115 C -84 138, -62 152, -42 142 C -18 128, 12 65, 32 10 C 46 -28, 56 -55, 50 -78 Z',
    face: 'M -58 -78 L 54 -78 C 60 -88, 42 -95, -2 -95 C -46 -95, -62 -88, -58 -78 Z',
    grip: 'M 18 -6 C 32 -4, 38 12, 32 32 C 26 48, 14 54, 6 48 C 2 38, 8 8, 18 -6 Z',
    strap: 'M -62 142 C -78 165, -40 172, -32 145',
    callouts: [
      { part: 'stick', at: [-15, -114], side: -1, y: -114 },
      { part: 'trigger', at: [72, -32], side: 1, y: -32 },
      { part: 'grip', at: [32, 24], side: 1, y: 24 },
    ] as RemoteCallout[],
  },
};
/** Where the callouts' labels start, from the middle of the drawing. */
export const CALLOUT_X = 150;
/** The letters on the face buttons, as printed on the remotes. */
export const FACE_LETTERS: Record<RemoteHand, { low: string; high: string }> = {
  left: { low: 'X', high: 'Y' }, right: { low: 'A', high: 'B' },
};
/** The part a remote's input is drawn as, from its database id ("…-left/thumbstick-x"); null: not drawn. */
export function remotePartOf(inputId: string): RemotePart | null {
  const name = inputId.slice(inputId.lastIndexOf('/') + 1);
  if (name.startsWith('thumbstick')) return 'stick';
  const parts: Record<string, RemotePart> = {
    trigger: 'trigger', grip: 'grip', x: 'low', a: 'low', y: 'high', b: 'high', menu: 'system', thumbrest: 'thumbrest',
  };
  return parts[name] ?? null;
}

/** -1 for the right remote: its x mirrors the left's. */
export const mirrorOf = (hand: RemoteHand) => (hand === 'left' ? 1 : -1);

export const REMOTE_COLOURS = {
  shell: '#dfe6ee', shellEdge: '#94a3b8', face: '#1c1c20', faceEdge: '#3f3f46',
  part: '#303036', partEdge: '#5b5b66', text: '#e4e4e7', strap: '#64748b', grip: '#334155',
  lit: '#38bdf8', litEdge: '#bae6fd',
};
/** A remote with nothing to do in a step: faded towards the card, solid (see-through would show its own parts behind). */
const DIM_COLOURS: typeof REMOTE_COLOURS = {
  ...REMOTE_COLOURS, shell: '#6f7781', shellEdge: '#5d6672', face: '#2b2d33', faceEdge: '#3a3d45',
  part: '#36383e', partEdge: '#4a4c54', text: '#8a8f97', strap: '#4f5864', grip: '#3b4350',
};
let C = REMOTE_COLOURS;

const paths = new Map<string, Path2D>();
const path = (d: string) => paths.get(d) ?? (paths.set(d, new Path2D(d)), paths.get(d)!);

function oval(ctx: CanvasRenderingContext2D, o: Oval) {
  ctx.beginPath();
  ctx.ellipse(o.cx, o.cy, o.rx, o.ry, (o.rot * Math.PI) / 180, 0, Math.PI * 2);
}
function circle(ctx: CanvasRenderingContext2D, c: Circle, grow = 0) {
  ctx.beginPath();
  ctx.arc(c.cx, c.cy, c.r + grow, 0, Math.PI * 2);
}
/** A part's fill and edge, glowing when lit. */
function paint(ctx: CanvasRenderingContext2D, lit: boolean, fill = C.part, shape?: Path2D) {
  ctx.save();
  if (lit) {
    ctx.shadowColor = C.lit;
    ctx.shadowBlur = 18;
  }
  ctx.fillStyle = lit ? C.lit : fill;
  ctx.strokeStyle = lit ? C.litEdge : C.partEdge;
  ctx.lineWidth = 2;
  if (shape) {
    ctx.fill(shape);
    ctx.stroke(shape);
  } else {
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * One remote, its middle at (x, y), scale px a unit; lit: the parts to light. Drawn in its own
 * units (y down), the right remote mirrored; letters are never mirrored.
 */
export function drawRemote(
  ctx: CanvasRenderingContext2D, hand: RemoteHand, view: RemoteView, x: number, y: number, scale: number,
  lit: ReadonlySet<RemotePart>, dim = false,
) {
  C = dim ? DIM_COLOURS : REMOTE_COLOURS;
  const m = mirrorOf(hand);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale * m, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (view === 'top') {
    const s = REMOTE_SHAPES.top;
    ctx.strokeStyle = C.strap;
    ctx.lineWidth = 5;
    ctx.stroke(path(s.strap));
    ctx.fillStyle = C.shell;
    ctx.strokeStyle = C.shellEdge;
    ctx.lineWidth = 2;
    ctx.fill(path(s.shell));
    ctx.stroke(path(s.shell));
    oval(ctx, s.face);
    ctx.fillStyle = C.face;
    ctx.strokeStyle = C.faceEdge;
    ctx.fill();
    ctx.stroke();
    circle(ctx, s.stick);
    paint(ctx, lit.has('stick'));
    ctx.strokeStyle = lit.has('stick') ? C.face : C.partEdge;
    ctx.lineWidth = 1.5;
    circle(ctx, s.stick, -7);
    ctx.stroke();
    for (const part of ['high', 'low', 'system'] as const) {
      circle(ctx, s[part]);
      paint(ctx, lit.has(part));
    }
    oval(ctx, s.thumbrest);
    ctx.setLineDash([2, 2]);
    paint(ctx, lit.has('thumbrest'), C.face);
    ctx.setLineDash([]);
    // The Menu's three lines (left), the Meta button's ring (right).
    const sys = s.system;
    ctx.strokeStyle = lit.has('system') ? C.face : C.text;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (hand === 'left') for (const dy of [-3, 0, 3]) { ctx.moveTo(sys.cx - 5, sys.cy + dy); ctx.lineTo(sys.cx + 5, sys.cy + dy); }
    else ctx.arc(sys.cx, sys.cy, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // The letters, unmirrored.
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const part of ['low', 'high'] as const) {
      ctx.fillStyle = lit.has(part) ? C.face : C.text;
      ctx.fillText(FACE_LETTERS[hand][part], s[part].cx * m, s[part].cy + 1);
    }
  } else {
    const s = REMOTE_SHAPES.side;
    ctx.beginPath();
    ctx.roundRect(s.stickStem.x, s.stickStem.y, s.stickStem.w, s.stickStem.h, 3);
    paint(ctx, lit.has('stick'));
    oval(ctx, s.stickCap);
    paint(ctx, lit.has('stick'));
    paint(ctx, lit.has('trigger'), C.part, path(s.trigger));
    ctx.fillStyle = C.shell;
    ctx.strokeStyle = C.shellEdge;
    ctx.lineWidth = 2;
    ctx.fill(path(s.shell));
    ctx.stroke(path(s.shell));
    ctx.fillStyle = C.face;
    ctx.strokeStyle = C.faceEdge;
    ctx.fill(path(s.face));
    ctx.stroke(path(s.face));
    paint(ctx, lit.has('grip'), C.grip, path(s.grip));
    ctx.strokeStyle = C.strap;
    ctx.lineWidth = 5;
    ctx.stroke(path(s.strap));
  }
  ctx.restore();
  C = REMOTE_COLOURS;
}

/**
 * The lesson's remotes in the box (x, y, w, h) of ctx, left and right, each from above, and
 * from its side too when its trigger is asked for. cues: what to move; phase: 0..1, how far
 * the arrows have glided (they restart at 0). A remote with nothing to move is dimmed.
 */
export function drawRemotes(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number,
  cues: readonly VrRemoteCue[], phase: number, labels: { left: string; right: string },
) {
  const each = w / 2;
  const top = REMOTE_SHAPES.top.box, side = REMOTE_SHAPES.side.box;
  const labelRoom = 46;
  const anySide = cues.some((c) => c.input === 'trigger');
  // One scale for every remote drawn, so the two match.
  const wide = anySide ? top.w + side.w + 20 : top.w;
  const scale = Math.min((h - labelRoom) / side.h, (each - 16) / wide, 1.6);
  for (const hand of ['left', 'right'] as const) {
    const m = mirrorOf(hand);
    const mine = cues.filter((c) => c.hand === hand);
    const lit = new Set<RemotePart>();
    for (const c of mine) lit.add(c.input === 'x' || c.input === 'y' ? 'stick' : c.input === 'menu' ? 'system' : 'trigger');
    const withSide = lit.has('trigger');
    // The top view towards the middle of the card, the side view outside it.
    const slot = x + each * (hand === 'left' ? 0.5 : 1.5);
    const topX = withSide ? slot + m * (side.w + 20) * scale / 2 : slot;
    const midY = y + (h - labelRoom) / 2;
    const dim = cues.length > 0 && !mine.length;
    drawRemote(ctx, hand, 'top', topX - (top.x + top.w / 2) * scale * m, midY - (top.y + top.h / 2) * scale, scale, lit, dim);
    const sideX = topX - m * (top.w + side.w + 40) * scale / 2;
    if (withSide) drawRemote(ctx, hand, 'side', sideX - (side.x + side.w / 2) * scale * m, midY - (side.y + side.h / 2) * scale, scale, lit);
    const ox = topX - (top.x + top.w / 2) * scale * m, oy = midY - (top.y + top.h / 2) * scale;
    const stick = REMOTE_SHAPES.top.stick;
    for (const c of mine) {
      if (c.input === 'x' || c.input === 'y') stickArrows(ctx, ox + stick.cx * m * scale, oy + stick.cy * scale, stick.r * scale, c, phase);
      if (c.input === 'menu') pulse(ctx, ox + REMOTE_SHAPES.top.system.cx * m * scale, oy + REMOTE_SHAPES.top.system.cy * scale, REMOTE_SHAPES.top.system.r * scale, phase);
      if (c.input === 'trigger') {
        // Pulled: from in front of the trigger back towards the grip.
        const sx = sideX - (side.x + side.w / 2) * scale * m, sy = midY - (side.y + side.h / 2) * scale;
        const glide = 30 * phase;
        arrow(ctx, sx + (112 - glide) * m * scale, sy - 32 * scale, -m, 0, 34 * scale, 1 - phase * 0.5);
      }
    }
    ctx.fillStyle = cues.length && !mine.length ? 'rgba(188, 204, 221, 0.5)' : '#bcd';
    ctx.font = `600 ${Math.round(Math.min(34, 20 * scale))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(hand === 'left' ? labels.left : labels.right, slot, y + h - 10);
    ctx.textAlign = 'left';
  }
}

/**
 * A gamepad's or a radio's two sticks in the box, in place of the remotes, when the player flies
 * with one: the stick to move lit, its arrows as on the remotes. Takes what drawRemotes does.
 */
export function drawSticks(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number,
  cues: readonly VrRemoteCue[], phase: number, labels: { left: string; right: string },
) {
  const labelRoom = 46, r = Math.min((h - labelRoom) * 0.36, w * 0.16);
  for (const hand of ['left', 'right'] as const) {
    const mine = cues.filter((c) => c.hand === hand);
    const cx = x + w * (hand === 'left' ? 0.25 : 0.75), cy = y + (h - labelRoom) / 2;
    ctx.save();
    ctx.globalAlpha = cues.length && !mine.length ? 0.45 : 1;
    ctx.fillStyle = '#16191e';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = mine.length ? C.lit : '#c9ced6';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#bcd';
    ctx.font = '600 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(labels[hand], cx, y + h - 10);
    ctx.restore();
    for (const c of mine) if (c.input === 'x' || c.input === 'y') stickArrows(ctx, cx, cy, r * 0.42, c, phase);
  }
}

/** The way to move the stick: out from it, gliding; both ways when either will do. */
function stickArrows(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, cue: VrRemoteCue, phase: number) {
  // Pulled back (y +) is down in the drawing, towards the player; x + is right.
  const dirs = cue.way === 0 ? [1, -1] : [cue.way];
  for (const d of dirs) {
    const [dx, dy] = cue.input === 'x' ? [d, 0] : [0, d];
    const from = r * (1.1 + 0.6 * phase);
    arrow(ctx, cx + dx * from, cy + dy * from, dx, dy, r * 1.4, 1 - phase * 0.5);
  }
}

/** text on lines of at most width. */
function wrapWords(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const next = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && ctx.measureText(next).width <= width) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  return lines;
}

/** A ring growing out of a button, to press it. */
function pulse(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, phase: number) {
  ctx.save();
  ctx.strokeStyle = C.lit;
  ctx.lineWidth = 4;
  ctx.globalAlpha = 1 - phase;
  ctx.beginPath();
  ctx.arc(cx, cy, r * (1.3 + 1.6 * phase), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, size: number, alpha: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.fillStyle = C.lit;
  ctx.strokeStyle = 'rgba(8, 14, 22, 0.9)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(size * 0.35, -size * 0.45);
  ctx.lineTo(size * 0.35, -size * 0.16);
  ctx.lineTo(0, -size * 0.16);
  ctx.lineTo(0, size * 0.16);
  ctx.lineTo(size * 0.35, size * 0.16);
  ctx.lineTo(size * 0.35, size * 0.45);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

/**
 * The four views (each remote from above and from its side) in a grid over (w, h) of ctx, each
 * part's label beside it, lit parts glowing: the controller manager's board in VR, with what
 * each input does. labels: per hand and part, the words; titles: each panel's heading.
 * words: their size, 1 the usual; larger words take room from the drawings.
 */
export function drawRemotesSheet(
  ctx: CanvasRenderingContext2D, w: number, h: number,
  labels: Record<RemoteHand, Partial<Record<RemotePart, string>>>, lit: Record<RemoteHand, ReadonlySet<RemotePart>>,
  titles: Record<RemoteHand, Record<RemoteView, string>>, words = 1,
) {
  const cw = w / 2, ch = h / 2;
  for (const [row, view] of (['top', 'side'] as const).entries()) {
    for (const [col, hand] of (['left', 'right'] as const).entries()) {
      const px = col * cw, py = row * ch;
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(px + 8, py + 8, cw - 16, ch - 16, 16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(titles[hand][view], px + 28, py + 44);
      const s = REMOTE_SHAPES[view];
      // Room for the heading above, and for the labels each side (about 110 units of words).
      const scale = Math.min((ch - 110) / s.box.h, (cw - 40) / (2 * CALLOUT_X + 220 * words));
      const ox = px + cw / 2, oy = py + 80 + (ch - 96) / 2 - (s.box.y + s.box.h / 2) * scale;
      drawRemote(ctx, hand, view, ox, oy, scale, lit[hand]);
      const m = mirrorOf(hand);
      ctx.font = `600 ${Math.round(16 * words * Math.max(1, scale * 0.9))}px system-ui, sans-serif`;
      // Down each side, a label starts under the one before it.
      const below = { left: -Infinity, right: -Infinity };
      for (const c of [...s.callouts].sort((p, q) => p.y - q.y)) {
        const label = labels[hand][c.part];
        if (!label) continue;
        const side = c.side * m;
        const ax = ox + c.at[0] * m * scale, ay = oy + c.at[1] * scale;
        // Up to the panel's edge: each use on a line of its own when they do not fit on one.
        const lx = ox + side * CALLOUT_X * scale;
        const room = side > 0 ? px + cw - 20 - lx : lx - px - 20;
        const lines = ctx.measureText(label).width <= room ? [label] : label.split(' · ').flatMap((use) => wrapWords(ctx, use, room));
        const step = 20 * words * Math.max(1, scale * 0.9), half = lines.length * step / 2;
        const edge = side > 0 ? 'right' : 'left';
        const ly = Math.max(oy + c.y * scale, below[edge] + half);
        below[edge] = ly + half + step * 0.3;
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(ox + side * (CALLOUT_X - 35) * scale, ly);
        ctx.lineTo(ox + side * (CALLOUT_X - 5) * scale, ly);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = C.lit;
        ctx.beginPath();
        ctx.arc(ax, ay, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = lit[hand].has(c.part) ? C.lit : '#cbd5e1';
        ctx.textAlign = side > 0 ? 'left' : 'right';
        ctx.textBaseline = 'middle';
        lines.forEach((line, i) => ctx.fillText(line, lx, ly + (i - (lines.length - 1) / 2) * step, room));
        ctx.textBaseline = 'alphabetic';
      }
    }
  }
  ctx.textAlign = 'left';
}
