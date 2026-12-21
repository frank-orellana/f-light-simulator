// A drawing of the two hand remotes, seen from above, for the boards in VR (xrPanels.ts): the
// stick or trigger a lesson asks for lit, with an arrow gliding the way to move it. Drawn where
// the player reads, not on the real remotes (docs/TRAINING.md, "Your controller").
import type { VrRemoteCue } from './xrPanels';

const BODY = '#3a4654', EDGE = '#8aa0b4', LIT = '#7ef09a', TEXT = '#bcd';

/**
 * The remotes in the box (x, y, w, h) of ctx, left and right; cues: what to move; phase: 0..1,
 * how far the arrows have glided (they restart at 0).
 */
export function drawRemotes(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number,
  cues: readonly VrRemoteCue[], phase: number, labels: { left: string; right: string },
) {
  const each = w / 2;
  for (const hand of ['left', 'right'] as const) {
    const cx = x + each * (hand === 'left' ? 0.5 : 1.5);
    const r = Math.min(each * 0.42, h * 0.3);
    const cy = y + h * 0.5;
    const mine = cues.filter((c) => c.hand === hand);
    // The trigger, at the front (the top of the drawing).
    const trigger = mine.some((c) => c.input === 'trigger');
    ctx.fillStyle = trigger ? LIT : BODY;
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(cx - r * 0.45, cy - r * 1.55, r * 0.9, r * 0.5, 10);
    ctx.fill();
    ctx.stroke();
    // The body round the stick.
    ctx.fillStyle = BODY;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // The stick.
    const stick = mine.find((c) => c.input === 'x' || c.input === 'y');
    ctx.fillStyle = stick ? LIT : '#5b6b7c';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
    if (stick) arrows(ctx, cx, cy, r, stick, phase);
    if (trigger) pullArrow(ctx, cx, cy - r * 1.3, r, phase);
    // The Menu button, below and left of the stick (the left remote's ≡), pulsing when asked for.
    const menu = mine.some((c) => c.input === 'menu');
    if (hand === 'left') {
      ctx.fillStyle = menu ? LIT : '#5b6b7c';
      ctx.beginPath();
      ctx.arc(cx - r * 0.55, cy + r * 0.55, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
      if (menu) {
        ctx.strokeStyle = LIT;
        ctx.globalAlpha = 1 - phase;
        ctx.beginPath();
        ctx.arc(cx - r * 0.55, cy + r * 0.55, r * (0.18 + 0.25 * phase), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    ctx.fillStyle = TEXT;
    ctx.font = `600 ${Math.round(r * 0.36)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(hand === 'left' ? labels.left : labels.right, cx, cy + r * 1.45);
    ctx.textAlign = 'left';
  }
}

/** The way to move the stick: out from it, gliding; both ways when either will do. */
function arrows(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, cue: VrRemoteCue, phase: number) {
  // Pulled back (y +) is down in the drawing, towards the player; x + is right.
  const dirs = cue.way === 0 ? [1, -1] : [cue.way];
  for (const d of dirs) {
    const [dx, dy] = cue.input === 'x' ? [d, 0] : [0, d];
    const from = r * (0.36 + 0.3 * phase);
    arrow(ctx, cx + dx * from, cy + dy * from, dx, dy, r * 0.6, 1 - phase * 0.5);
  }
}

/** The trigger pulled: an arrow towards the body. */
function pullArrow(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, phase: number) {
  arrow(ctx, cx, cy - r * 0.75 + r * 0.3 * phase, 0, 1, r * 0.55, 1 - phase * 0.5);
}

function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, size: number, alpha: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.fillStyle = LIT;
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
